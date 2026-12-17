# QuizWorld

QuizWorld is a multiplayer quiz platform. Hosts launch quizzes and control live rounds; players join from phones with a six-digit PIN. The product also includes authoring, AI-assisted imports, timed Solo Play, Study, interactive presentations, classrooms, groups and public profiles.

**Production:** https://www.quizworld.xyz

## Start here

A new developer should read these sources in order:

1. **This README** — setup, verification, repository map and contribution workflow.
2. [`CONTEXT.md`](CONTEXT.md) — product language, runtime ownership and live-game invariants.
3. [`docs/adr/`](docs/adr/) — decisions that should not be reversed casually.
4. [`docs/product-design.md`](docs/product-design.md) — audience, interface language and journey contracts.
5. [`docs/development.md`](docs/development.md) — presentation ownership, regression tests and isolated multiplayer acceptance.
6. [`docs/release.md`](docs/release.md) — independent review, backend-first rollout and external readback gates.
7. [`services/quizworld_realtime/README.md`](services/quizworld_realtime/README.md) and [`docs/engine/README.md`](docs/engine/README.md) — Phoenix setup, reliability boundaries and engine verification.

Those are the authoritative documents. [`docs/routes.md`](docs/routes.md) lists every page and API handler. Git history preserves old handoffs, audits and release notes; do not recreate them as active documents. Files under `.hermes/plans/` and `.hermes/audits/` are **historical records of shipped work, not a backlog** — each starts with a status banner.

**Operational state (VPS agents):** current production SHAs, deployment IDs, rollback targets and real-game test evidence are kept outside the repo in `/root/quizworld-evidence/CURRENT.md`, with the cross-project index at `/root/projects/PROJECT_STATE.md`. Do not copy volatile SHAs into these docs.

## System map

```text
Browser
  ├─ Vercel / Next.js       website, auth UI, authoring, Solo Play, Study and social features
  ├─ Render / Phoenix       live-game state, timers, scoring and WebSockets
  └─ Supabase               Postgres, authentication, storage and durable results

Phoenix ── Redis             recovery checkpoints (not browser-accessible)
Phoenix ── Supabase          verified quiz reads and durable result writes
```

Runtime ownership is strict:

- **Next.js** requests commands and renders state; it does not own multiplayer rules.
- **Phoenix** is authoritative for active games, credentials, timing, scoring and phase transitions.
- **Redis** stores Phoenix recovery checkpoints (they can lag in-memory state).
- **Supabase** owns durable product data and authentication.
- **The browser** owns timed Solo Play (`app/solo/[id]`) timing and scoring; it has no Phoenix room and no durable result.

## Requirements

- Node.js 22.19.0+
- npm
- Elixir 1.17 and Erlang/OTP 27 (the CI toolchain) — needed for `npm run check`, not only Phoenix work
- `redis-server` on `PATH` — the Phoenix test suite starts its own isolated Redis instances (never production Redis)
- Playwright Chromium (`npx playwright install --with-deps chromium`) — the unit suite runs real React fixtures in it

## Local setup

### Frontend

```bash
cp .env.example .env.local
${EDITOR:-vi} .env.local   # replace the placeholder values
npm ci
npm run dev
```

`.env.example` holds placeholders. Before `dev` or `build`, set `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` for the project you intend to use and `NEXT_PUBLIC_GAME_SERVICE_URL` for Phoenix (local default `http://localhost:4100`). `NEXT_PUBLIC_*` values are **baked in at build time**. Optional `NEXT_PUBLIC_SITE_URL` sets the origin used in generated join links and QR codes (it defaults to the production alias).

Some server routes also need the server-only `SUPABASE_SERVICE_ROLE_KEY` (not in `.env.example`): host reports (`/api/reports/[pin]`), the admin overview, PDF/deck import and the AI quota check all fail closed without it. Never prefix it with `NEXT_PUBLIC_`, and never use production credentials for local fixture runs. Browsing, auth, solo play and joining games work without it.

### Realtime backend

```bash
cp .env.phoenix.example .env.phoenix
${EDITOR:-vi} .env.phoenix
set -a
source .env.phoenix
set +a
cd services/quizworld_realtime
mix deps.get
mix phx.server
```

The example files are the configuration reference; Phoenix reads the exported process environment and does not load `.env.phoenix` itself. Never commit credentials. Production values live in Vercel, Render and Supabase credential stores.

## Day-one verification

Prerequisites (same as CI, `.github/workflows/ci.yml`): `npm ci`, `cd services/quizworld_realtime && mix deps.get`, `redis-server` on `PATH`, and `npx playwright install --with-deps chromium`. Then run the complete deterministic gate:

```bash
npm run check
```

It runs:

1. the repository quality guard
2. TypeScript checking
3. TypeScript unit tests
4. the Next.js production build
5. Phoenix formatting, warnings-as-errors compilation and ExUnit tests

The unit suite includes real React/browser fixtures with synthetic, network-isolated transport, so Chromium must be installed first.

Playwright has two projects. **Always pick one explicitly** — plain `npm run test:e2e` runs both, which hits production *and* tries to reach a loopback fixture server.

- **`local-fixtures`** (what PRs run) — needs a build made with the fake public values CI uses; Playwright then starts it on loopback:

  ```bash
  NEXT_PUBLIC_GAME_SERVICE_URL=https://quizworld-ux-test.invalid \
  NEXT_PUBLIC_SUPABASE_URL=https://quizworld-local-fixture.invalid \
  NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_local_fixture_not_a_real_key \
  npm run build
  npx playwright test --config=playwright.local.config.ts --project=local-fixtures
  ```

  Against a real-data build these specs fail by design. Locally Playwright reuses a server already listening on the fixture port, so stop any other server there first.

- **`chromium`** (runs after a push to `main`) — defaults to `https://www.quizworld.xyz`; set `BASE_URL` deliberately for a candidate:

  ```bash
  BASE_URL=http://localhost:3000 npx playwright test --project=chromium
  ```

  `BASE_URL` only changes where the browser navigates, not the candidate's API/WebSocket targets (those are baked in at build time).

Some E2E tests depend on deployed services and authenticated fixtures. Do not treat a skipped full-flow test as proof that the journey works. `playwright.local.config.ts` and `.github/workflows/ci.yml` are the selection contracts; do not run local fixtures against production.

## Development workflow

1. Start from clean, current `main`.
2. Create a focused branch: `fix/...`, `feat/...`, `refactor/...` or `docs/...`.
3. Add behavioural tests at the module interface before changing behaviour.
4. Run targeted tests while working and `npm run check` before commit.
5. Request an independent review for multi-file changes.
6. Open a pull request. Merge to `main` only when production deployment is intended.

Vercel's Git integration deploys `main` automatically. Render deploys the Phoenix root declared in `render.yaml`. GitHub Actions verifies code; it is not a second Vercel deployment path.

## Live-game modules

The live-game browser interface is intentionally split by responsibility:

- `lib/game-engine/client.ts` — bounded Phoenix HTTP reads/commands; uncertain mutations are never automatically replayed
- `lib/game/command-errors.ts` — stable server reasons and legacy-message normalization, separate from UI copy
- `lib/game/session-storage.ts` — verified browser credential persistence; host/player identity and expiry policy stay in their role modules
- `lib/game-engine/phoenix-socket.ts` — low-level channel connection and reconnect policy
- `lib/game/use-phoenix-game-channel.ts` — subscription state and disconnected fallback polling
- `lib/game/session-normalizers.ts` — snapshot normalization and revision checks
- `lib/game/game-analytics.ts` — derived leaderboard and achievement calculations
- `lib/shared.ts` — category colour and emoji mappings (legacy cards); `components/shared/subject-icon.tsx` owns the SVG subject icons used by Explore, Study and quiz detail
- `components/game/` — controlled presentation (identity, lobby, answer shapes, countdown ring, reveal feedback and results/podium); some pieces are shared with Solo Play, see `docs/development.md`
- `app/game/[pin]/page.tsx` — live route orchestration; `app/solo/[id]/page.tsx` — separate browser-scored Solo Play

The backend interface is:

- `Games` — public game operations, session creation and store-based restoration
- `GameServer` — the single game actor per room; owns accepted transitions and their publication
- `Game` — game rules and snapshots
- `GameStore` — recovery-store seam
- `StateStore` — Redis adapter used in production

Each accepted transition is owned and published by that one actor (creation, command and timer paths are separate code paths). This is not a distributed exactly-once guarantee. Do not add publication to controllers/channels, replay uncertain commands after a GenServer timeout, or resolve private answers in a separate unauthenticated follow-up read. See the engine context for the recovery and persistence boundaries.

## Authentication and user data

Frontend auth comes from `useAuth()` in `components/supabase-provider.tsx`. Always wait for its loading state before deciding whether a user is signed in.

Protected browser actions must preserve the intended return path when redirecting to login. Prefer a narrow RPC for sensitive or privileged anonymous reads. The public catalog is a deliberate exception: `lib/catalog-discovery.ts` reads selected columns of public, non-archived `quizzes` directly under RLS.

Phoenix validates Supabase bearer tokens for host creation. Host and player credentials are server-issued. Never trust an identity, score, response time or ownership claim only because a browser supplied it.

Before changing SQL or RLS:

1. inspect the actual production schema
2. verify table and column names
3. create a uniquely versioned migration
4. regenerate database types when available
5. test anonymous and authenticated access explicitly

**Historical SQL — never run against production:** `supabase_setup.sql`, `supabase/APPLY_SUPABASE_COMPLETE_2026-05-07.sql`, `supabase/migrations/APPLY_THIS_IN_SQL_EDITOR.sql` (an early-2026 bootstrap bundle, despite its name) and `supabase/20260619_rls_fixes.sql`. `supabase/20260619_solo_play.sql` defines the `increment_quiz_plays` RPC but sits outside `supabase/migrations/`.

`supabase/migrations/` is not a clean replayable sequence (early files share date prefixes), so never apply the directory wholesale. Hosted migration versions can differ from repo filenames (for example `profile_guards_durable_ai_quota` is `20261026031040` hosted and `20261025120000` in the repo). Reconcile hosted history **by name**, then read back live definitions and grants before writing a new migration. As of 2026-12-17 every migration from `20260820140000` onward is applied in production.

### Account deletion requests

Profile → Account → Request account deletion opens a reviewable email draft to the existing support address, with a copyable fallback. It does not send a request or delete anything automatically. Support must verify ownership using the account email/re-authentication before any deletion, confirm receipt, and follow the privacy-policy processing commitment.

Automatic deletion is intentionally not exposed: migration history is not proof of live cascades. Before introducing a destructive API, verify deployed foreign keys, result JSON/nicknames, storage ownership and shared classroom/group content; test an isolated disposable account including session revocation and downstream erasure. Require authenticated server-derived ownership, recent re-authentication, same-origin/CSRF protection, explicit confirmation and auditable completion. Never treat a client-supplied account ID or an email draft as authorization or completion.

### Database recovery rollout (August 2026 — completed, historical)

This rollout finished in August 2026 (backend PR #5, frontend PR #4); both migrations are in hosted history. Keep its compatibility-first ordering as the pattern for future lockdowns. The recovery migrations were deliberately split so application releases never depend on a schema change that has not landed yet:

1. Apply `20260820140000_quizworld_recovery_compatibility.sql` through the reviewed migration workflow. It adds run-scoped presentation activity and compatible RPCs without deleting live data.
2. Deploy Phoenix so presentation activity uses immutable live-run IDs and service-role storage access.
3. Deploy the frontend so notifications, draft revision saves, and study completion use the new RPCs.
4. Apply `20260820150000_quizworld_recovery_lockdown.sql` to remove legacy direct XP/streak execution and remaining public presentation reads.

Do not combine such stages into a SQL Editor paste bundle. If a stage fails, stop the rollout and use a reviewed forward migration; do not delete historical activity or reset the database.

## AI source generation

Quiz generation uses `POST /api/ai-source-draft`. All four AI routes share `lib/ai-provider.ts`. Configure the API key, model and **full HTTPS `/chat/completions` URL** from `.env.example`; base URLs are rejected, nothing is appended, and no provider is selected by default. The routes also need `SUPABASE_SERVICE_ROLE_KEY` for the quota check (see Local setup).

Insights require cookie authentication and a same-origin request, enforce 10 requests/minute per account, a 32 KiB request limit, bounded summary fields, and an 800-token output ceiling. Participant nicknames, IDs, avatars and team names are not sent to the AI provider. Other AI output ceilings are 16,384 tokens for quiz generation and 8,192 for presentation/enrichment; all calls have a 60-second deadline, a 128 KiB serialized prompt limit, a 1 MiB response limit and no automatic retry.

The server reserves a **durable, atomic per-account quota** through `consume_ai_request_quota`, using the verified `auth.getUser()` identity. The database owns the route-specific per-minute limits and shared 50-attempt/24-hour AI allowance; imports have their own route limits and do not consume the AI allowance. `lib/rate-limit.ts` fails closed with 503 when quota storage, configuration or its decision is invalid—there is no process-local fallback. The reviewed migration is `20261025120000_profile_guards_durable_ai_quota.sql` (applied; hosted version `20261026031040`); inspect actual hosted state before any change rather than reapplying it. This account allowance is **not** a global provider billing cap. Verify provider output-token support and hard spending controls separately. No paid provider call is part of deterministic tests.

Supported generated question counts are **5, 10, 20, 30, 50 and 65**. Treat those values and the route's request/response shape as the module interface when changing clients or providers.

## Repository layout

```text
app/                         Next.js routes and server handlers (inventory: docs/routes.md)
components/                  reusable rendering modules
lib/                         domain, browser and infrastructure modules
e2e/                         Playwright behaviour and integration checks
styles/                      owned home/explore/game/solo presentation and shared primitives
public/fonts/                local OFL fonts and license notices
services/quizworld_realtime/ Phoenix application
supabase/migrations/         reviewed database changes (see the historical-SQL warning above)
scripts/                     CI checks (e2e-*.test.cjs) plus seed/import/repair scripts that WRITE
                             to a database; never run those against production by default
docs/adr/                    architecture decisions
docs/engine/                 backend contracts, historical reliability audit and local probe
docs/{product-design,development,release}.md  durable product/developer/release guides
docs/routes.md               every page and API handler, with who can use it
.hermes/plans, .hermes/audits  historical plans/audits of shipped work (not a backlog)
CONTEXT.md                   domain and ownership glossary
```

## Common traps

- The Supabase live-game adapter has been removed; the legacy `NEXT_PUBLIC_GAME_ENGINE=supabase` setting must keep failing closed. Roll back to a known-good Phoenix-compatible release instead.
- Do not deploy the frontend twice; Vercel Git integration owns it.
- Do not infer database state from historical SQL files.
- Do not use client clocks for multiplayer scoring.
- Do not clear player credentials on transient network failures.
- Do not add page-load tests that make no user-visible assertion.
- Do not treat an old plan in `.hermes/` as open work.
- Do not add handoff documents; update the authoritative source instead.

## Deployment and rollback

- **Frontend:** Vercel deploys GitHub `main` to `quizworld.xyz`.
- **Realtime:** Render deploys `services/quizworld_realtime` from `main`. A frontend-only change does not redeploy it. The free tier can take ~30 s to answer after idling.
- **Database:** Supabase migrations are reviewed and applied separately.
- **Database changes that need a lockdown:** additive compatibility migration first, then Phoenix, then frontend, and only then the lockdown migration (the pattern used in the completed August 2026 recovery).

For a failed application release, revert the production merge on `main`, then confirm the Vercel alias serves the intended SHA and that the (possibly unchanged) Phoenix build is still healthy and compatible. Database rollbacks require a reviewed forward migration; never run a destructive reset against production.
