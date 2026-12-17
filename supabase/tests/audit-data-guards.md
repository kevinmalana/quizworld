# Profile guards and durable API quota

> Status (verified 2026-12-17): applied in production as hosted version `20261026031040` (source `20261025120000_profile_guards_durable_ai_quota.sql`). Pre-fix inventory and rollout steps are historical. Do not re-run the migration; inspect exact live definitions and ACLs before making changes. See the [applied change index](../../docs/permission-repairs.md#applied-database-changes).

## October 2026: pre-fix inventory and applied contract

Before the repair, read-only inventory of project `tqmygnkwkjtkteguemya` found broad anon/authenticated INSERT/UPDATE grants on `profiles`, no INSERT policy, and owner UPDATE RLS that allowed edits to sensitive columns. The durable quota table and RPC were not yet deployed at that point.

- Authenticated UPDATE is now restricted to `username`, `display_name`, `avatar`, `updated_at`, and `username_changed_at`. The migration revoked table **and individual column** INSERT/UPDATE, including PUBLIC, before granting the five columns; browser INSERT is not needed. Existing SELECT/DELETE RLS and service-role access stay unchanged.
- `auth.users` AFTER INSERT -> `handle_new_user()` is postgres-owned SECURITY DEFINER and inserts `(id, username)`. Profiles BEFORE INSERT -> `set_default_display_name()` populates name/avatar. Neither function/trigger was replaced. Narrow browser grants do not impede the definer.
- Atomic completion and its internal function are postgres-owned SECURITY DEFINER. Completion remains authenticated/service callable; internal is postgres-only. Legacy `increment_xp(uuid,integer)` / `update_study_streak(uuid)` were already service-only; the migration repeated client revocations without changing service grants.
- The October 28 hosted audit (`/root/quizworld-evidence/audit-20261028/REPORT.md`, VPS-only) observed the quota RPC live with no browser EXECUTE and sensitive profile updates denied. The repository still uses untyped Supabase clients, not a generated database type file.

## Durable semantics

All seven current guarded routes keep their existing per-minute limits. All four `/api/ai-*` routes share 50 accepted reservations per account in a 24-hour fixed window anchored by its first accepted AI reservation (not a calendar day or a sliding-window money budget). Import/conversion endpoints use durable minute windows without consuming or starting the AI allowance. One account row, bounded seven-entry JSON map, row-lock serialization, database clock, atomic admission+reservation. Rejected route/daily reservations do not increment counters. Auth deletion cascades the quota row.

Only service_role may execute the RPC; neither browser role can inspect or modify the table or invoke the RPC. Even service_role has no direct table DML grant: the pinned-search-path SECURITY DEFINER function is the write seam. The server first verifies identity with `auth.getUser()` and sends that ID, never request-supplied identity. No browser service key.

The identity stage uses `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`; the quota stage also needs the server-only `SUPABASE_SERVICE_ROLE_KEY`.

| Guard outcome | HTTP result |
|---|---|
| Identity cannot be resolved, including auth-client initialization or `auth.getUser()` failure | `401` |
| Identity verified, but the quota check fails (service configuration, missing RPC/migration, RPC error, five-second timeout, or malformed decision) | `503`, `Retry-After: 60` |
| Database returns a valid route/daily denial | `429` with `Retry-After`, `X-RateLimit-Limit`, `X-RateLimit-Remaining: 0`, and `X-RateLimit-Reset` |

None of these outcomes calls the provider. Existing callers await the async guard; provider output/token caps are unchanged.

Reservations are conservative: later input/provider failure, lost RPC responses, and retries can consume allowance; never refund a possibly spent request. A fresh migration starts empty (old in-memory counts cannot be recovered). This is an account quota, **not a global money cap**; provider/account hard spend limits remain an independent operational gate, especially for signup abuse.

## Local regression / receipts

Requires PostgreSQL 16 binaries in `/usr/lib/postgresql/16/bin`, psql, root/runuser access, postgres OS user, Python 3; harness starts fresh private Unix-socket clusters with networking disabled, never accepts a remote URL, and removes them afterward. Auth tables/trigger interfaces are synthetic local fixtures, not real Auth provisioning.

```sh
python3 supabase/tests/test_audit_data_guards.py
python3 supabase/tests/test_completion_guard.py
npx tsx --test lib/rate-limit.test.ts lib/ai-insights-repair.test.ts
npm run quality
npm run typecheck
```

The first suite tests transaction rollback before applying the migration locally, browser privilege denial, exact profile edit payload, signup trigger preservation, service-only quota isolation, parallel admission, cross-route daily cap, expiry, and auth-delete cleanup. The second exercises actual repository completion RPC scoring/replay after the new grants (175 XP once; streak 1; replay no duplicate). TypeScript tests use offline identity/RPC/provider fixtures and exercise the actual guard/service adapter/error handling; **no paid AI calls**.

For pre-fix RED reproduction only:
```sh
AUDIT_GUARDS_BASELINE=1 python3 supabase/tests/test_audit_data_guards.py AuditDataGuards.test_sensitive_owner_updates_and_inserts_denied
```
Expected failure: owner-sensitive updates succeed with reported pre-fix grants. Baseline inserts remain RLS-denied, so the baseline is not claimed to have an INSERT-policy exploit.

## October 2026: candidate verification

- Profile/quota PostgreSQL suite: **12 passed**. Concurrent route test admits exactly 10 of 30; cross-route daily race at count 49 admits exactly 1 of 20. All seven route limits and both expiry paths exercised.
- Completion/assignment PostgreSQL command: **31 passed**, including real completion/replay after narrowed profile privileges.
- A separate combined TypeScript run for guard/insights/recovery/RPC checks had **20 passed**; it is not the two-file guard/insights command above. Quality and project typecheck passed.
- Production Next build passed using offline dummy Supabase build configuration (`http://127.0.0.1:9`, no real keys). Existing Next middleware-deprecation/Edge Runtime webpack warnings remain.
- October full unit attempt: **211 passed, 1 failed** because `lib/report-followup.test.ts` invokes Phoenix compilation and the audit worktree initially lacked Hex dependencies. Reusing main's dependency source exposed lock-version mismatches (thousand_island/hpax/mint/plug/req/bandit/phoenix/phoenix_live_view). No lockfile/source was changed. Later main CI is green in `/root/quizworld-evidence/CURRENT.md`; the October failure is not an open release gate. Use dependencies matching the target `mix.lock` for future runs.
- The candidate worker made no paid AI call, production DDL/DML, push or deploy. The later hosted ACL evidence and main CI do not prove paid-provider acceptance or a provider billing cap.

## Historical rollout and readback

The reviewed file was applied transactionally before deploying the server limiter. That rollout is complete. Do not use generic `db push`, replay this file, or replay historical migrations. Before any separately authorized correction, verify the target project, live profile columns, signup/completion owners and security modes, and current grants and definitions. These are read-only catalog checks from the rollout:
```sql
SELECT grantee, privilege_type FROM information_schema.role_table_grants
WHERE table_schema='public' AND table_name IN ('profiles','ai_request_quotas')
ORDER BY table_name,grantee,privilege_type;
SELECT grantee,column_name,privilege_type FROM information_schema.column_privileges
WHERE table_schema='public' AND table_name='profiles'
  AND grantee IN ('PUBLIC','anon','authenticated') AND privilege_type IN ('INSERT','UPDATE')
ORDER BY grantee,column_name,privilege_type;
SELECT relrowsecurity FROM pg_class WHERE oid='public.ai_request_quotas'::regclass;
SELECT proname,pg_get_userbyid(proowner),prosecdef,proconfig,proacl
FROM pg_proc WHERE oid IN (
 'public.consume_ai_request_quota(uuid,text)'::regprocedure,
 'public.complete_study_session_atomic(uuid,uuid,text,jsonb,integer)'::regprocedure,
 'public.complete_study_session_atomic_internal(uuid,uuid,text,jsonb,integer)'::regprocedure);
SELECT rolname,
 has_function_privilege(rolname,'public.consume_ai_request_quota(uuid,text)','EXECUTE') AS quota_execute,
 has_table_privilege(rolname,'public.ai_request_quotas','SELECT') AS quota_read,
 has_column_privilege(rolname,'public.profiles','is_admin','UPDATE') AS admin_update,
 has_column_privilege(rolname,'public.profiles','total_xp','UPDATE') AS xp_update
FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role');
```
Expected browser INSERT/UPDATE table grants absent; authenticated column UPDATE exactly the five UI fields; no sensitive column update; quota table RLS true and no client policies/grants; only service_role (and owner) quota execute; completion ACLs/owner unchanged.
4. Deploy the server candidate with correct server-only key. Verify anonymous 401 and approved fixture owner profile save/admin-update denial. Do not call successful paid AI generation as a smoke test. Production ordinary-account/real-signup validation remains parent-owned, with disposable authorized accounts via Auth APIs, not direct auth.users writes.

## Safe rollback / disable

- Before commit: `ROLLBACK` (automatically exercised locally).
- After commit, do **not** restore broad profile grants or revert to the old process-local budget. Keep the schema/counters and tightened profile ACLs, even when rolling back unrelated application code.
- Emergency quota/AI disable, if explicitly authorized: `REVOKE EXECUTE ON FUNCTION public.consume_ai_request_quota(uuid,text) FROM service_role;` then verify `has_function_privilege` is false and guarded authenticated API requests return 503 without provider calls. Re-enable only after repair with `GRANT EXECUTE ... TO service_role` and exact ACL readback.
- Do not drop/reset the counter table to fix a problem: that grants everyone a new allowance. No destructive down migration is provided.
