-- Additive migration: Scoped Personal Access Tokens & durable per-token rate limiting
-- for the QuizWorld Remote MCP Server (POST /api/mcp).
-- Safe to apply before frontend deployment; does not alter existing tables or policies.

create table if not exists public.api_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  token_prefix text not null check (char_length(token_prefix) between 8 and 24),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  scopes text[] not null default array['quizzes:read', 'quizzes:write', 'rooms:host', 'reports:read:aggregate']::text[]
    check (
      cardinality(scopes) >= 1
      and scopes <@ array['quizzes:read', 'quizzes:write', 'rooms:host', 'reports:read:aggregate']::text[]
    ),
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_api_tokens_user_active
  on public.api_tokens (user_id, created_at desc)
  where revoked_at is null;

alter table public.api_tokens enable row level security;

-- All browser token management flows through /api/account/tokens using service_role.
-- Revoking direct table privileges prevents any PostgREST client from reading token_hash
-- or mutating scopes/metadata directly.
drop policy if exists "api_tokens_select_own" on public.api_tokens;
drop policy if exists "api_tokens_update_own_revoke" on public.api_tokens;
revoke all on table public.api_tokens from public, anon, authenticated;
grant all on table public.api_tokens to service_role;

-- Atomic per-user token creation enforcing MAX_ACTIVE_TOKENS without TOCTOU races.
create or replace function public.create_api_token_atomic(
  p_user_id uuid,
  p_name text,
  p_token_prefix text,
  p_token_hash text,
  p_scopes text[],
  p_max_active integer default 10,
  p_expires_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_active_count integer;
  v_row public.api_tokens%rowtype;
begin
  if p_user_id is null or p_max_active is null or p_max_active < 1 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_input');
  end if;

  perform pg_advisory_xact_lock(hashtext('api_tokens:' || p_user_id::text));

  select count(*)::integer into v_active_count
  from public.api_tokens
  where user_id = p_user_id
    and revoked_at is null
    and (expires_at is null or expires_at > clock_timestamp());

  if v_active_count >= p_max_active then
    return jsonb_build_object('ok', false, 'reason', 'limit_reached');
  end if;

  insert into public.api_tokens (user_id, name, token_prefix, token_hash, scopes, expires_at)
  values (p_user_id, p_name, p_token_prefix, p_token_hash, p_scopes, p_expires_at)
  returning * into v_row;

  return jsonb_build_object(
    'ok', true,
    'record', jsonb_build_object(
      'id', v_row.id,
      'name', v_row.name,
      'token_prefix', v_row.token_prefix,
      'scopes', to_jsonb(v_row.scopes),
      'expires_at', v_row.expires_at,
      'created_at', v_row.created_at
    )
  );
end;
$$;

revoke all on function public.create_api_token_atomic(uuid, text, text, text, text[], integer, timestamptz)
  from public, anon, authenticated;
grant execute on function public.create_api_token_atomic(uuid, text, text, text, text[], integer, timestamptz)
  to service_role;

-- Durable per-token rate limiting for /api/mcp (service_role only)
create table if not exists public.mcp_rate_limit_windows (
  token_id uuid not null references public.api_tokens(id) on delete cascade,
  window_start timestamptz not null,
  request_count integer not null default 0,
  primary key (token_id, window_start)
);

alter table public.mcp_rate_limit_windows enable row level security;

create or replace function public.consume_mcp_request_quota(
  p_token_id uuid,
  p_limit integer default 30
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_window timestamptz := date_trunc('minute', v_now);
  v_count integer;
  v_retry_after integer;
begin
  if p_token_id is null or p_limit is null or p_limit < 1 then
    return jsonb_build_object('allowed', false, 'retry_after_seconds', 60);
  end if;

  -- Check existing window count first to avoid write/WAL amplification once throttled.
  select request_count into v_count
  from public.mcp_rate_limit_windows
  where token_id = p_token_id and window_start = v_window
  for update;

  if v_count is not null and v_count >= p_limit then
    v_retry_after := greatest(1, ceil(extract(epoch from (v_window + interval '1 minute' - v_now)))::integer);
    return jsonb_build_object(
      'allowed', false,
      'remaining', 0,
      'retry_after_seconds', v_retry_after
    );
  end if;

  insert into public.mcp_rate_limit_windows (token_id, window_start, request_count)
  values (p_token_id, v_window, 1)
  on conflict (token_id, window_start)
  do update set request_count = public.mcp_rate_limit_windows.request_count + 1
  returning request_count into v_count;

  -- Clean up expired windows older than 10 minutes only on allowed requests.
  if v_count = 1 then
    delete from public.mcp_rate_limit_windows
    where token_id = p_token_id and window_start < (v_window - interval '10 minutes');
  end if;

  if v_count > p_limit then
    v_retry_after := greatest(1, ceil(extract(epoch from (v_window + interval '1 minute' - v_now)))::integer);
    return jsonb_build_object(
      'allowed', false,
      'remaining', 0,
      'retry_after_seconds', v_retry_after
    );
  end if;

  return jsonb_build_object(
    'allowed', true,
    'remaining', greatest(0, p_limit - v_count),
    'retry_after_seconds', 0
  );
end;
$$;

revoke all on table public.mcp_rate_limit_windows from public, anon, authenticated;
grant all on table public.mcp_rate_limit_windows to service_role;
revoke all on function public.consume_mcp_request_quota(uuid, integer) from public, anon, authenticated;
grant execute on function public.consume_mcp_request_quota(uuid, integer) to service_role;
