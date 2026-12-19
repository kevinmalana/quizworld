-- Additive migration: Scoped Personal Access Tokens & durable per-token rate limiting
-- for the QuizWorld Remote MCP Server (POST /api/mcp).
-- Safe to apply before frontend deployment; does not alter existing tables or policies.

create table if not exists public.api_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  token_prefix text not null check (char_length(token_prefix) between 8 and 24),
  token_hash text not null unique check (char_length(token_hash) = 64),
  scopes text[] not null default array['quizzes:read', 'quizzes:write', 'rooms:host', 'reports:read:aggregate']::text[],
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_api_tokens_user_active
  on public.api_tokens (user_id, created_at desc)
  where revoked_at is null;

alter table public.api_tokens enable row level security;

-- Users can inspect metadata for their own tokens (never select token_hash in client code)
drop policy if exists "api_tokens_select_own" on public.api_tokens;
create policy "api_tokens_select_own"
  on public.api_tokens
  for select
  to authenticated
  using (auth.uid() = user_id);

-- Users can revoke their own tokens directly if needed; creation goes through /api/account/tokens
drop policy if exists "api_tokens_update_own_revoke" on public.api_tokens;
create policy "api_tokens_update_own_revoke"
  on public.api_tokens
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and revoked_at is not null);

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
set search_path = public
as $$
declare
  v_window timestamptz := date_trunc('minute', now());
  v_count integer;
  v_retry_after integer;
begin
  if p_token_id is null or p_limit is null or p_limit < 1 then
    return jsonb_build_object('allowed', false, 'retry_after_seconds', 60);
  end if;

  insert into public.mcp_rate_limit_windows (token_id, window_start, request_count)
  values (p_token_id, v_window, 1)
  on conflict (token_id, window_start)
  do update set request_count = public.mcp_rate_limit_windows.request_count + 1
  returning request_count into v_count;

  -- Clean up expired windows older than 10 minutes opportunistically
  delete from public.mcp_rate_limit_windows
  where token_id = p_token_id and window_start < (v_window - interval '10 minutes');

  if v_count > p_limit then
    v_retry_after := greatest(1, ceil(extract(epoch from (v_window + interval '1 minute' - now())))::integer);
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
revoke all on function public.consume_mcp_request_quota(uuid, integer) from public, anon, authenticated;
grant execute on function public.consume_mcp_request_quota(uuid, integer) to service_role;
