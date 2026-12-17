# QuizWorld domain and system context

This file names the concepts and ownership rules that should remain stable across refactors.

## Product concepts

- **Quiz**: authored questions and answers stored in Supabase.
- **Live game**: a host-controlled multiplayer quiz. A reusable PIN routes players to a room; the immutable `game_instance_id` identifies a specific game.
- **Host**: authenticated user who creates and controls a live game.
- **Player**: anonymous or authenticated participant with a server-issued player ID and token.
- **Game phase**: `waiting`, `active`, `reveal`, or `finished`.
- **Game mode**: `classic`, `survival`, or `team`.
- **Presentation**: an interactive slide deck with presenter and audience roles. It is separate from a live game.
- **Solo Play**: timed single-player quiz practice. The browser owns the timer and scoring; a best-effort play-counter update is not a durable result.
- **Study session**: flashcard or QuickFire practice. The browser runs practice; authenticated Supabase completion owns durable progress and XP.

## Runtime ownership

- **Vercel / Next.js** owns the website, auth UI, authoring, Solo Play and Study interfaces, social pages and browser clients.
- **Render / Phoenix** is authoritative for live-game state, timing, answer locking, scoring and phase transitions.
- **Redis** stores Phoenix recovery checkpoints. A restart can restore the last valid persisted checkpoint; it may lag in-memory state. A running Redis process alone does not prove checkpointing or restart recovery.
- **Supabase** owns durable product data, authentication and completed results. Acknowledging a live transition proves neither a Redis checkpoint nor a durable report write.
- The browser may display and request live-game transitions, but it must not become the authority for game rules or durable completion.

## Live-game invariants

- One game actor owns each accepted transition and its logical publication, whether triggered by a command or a timer. Role-scoped delivery is not distributed exactly-once delivery.
- The server controls question start time and answer acceptance.
- Host and player credentials are server-issued and validated server-side.
- A reconnect reads the authoritative snapshot the server has now; after restart that may be recovered checkpoint state. An optimistic answer selection is not proof of acceptance.
- A timed-out command has an uncertain outcome: do not replay it automatically. Private result reads bind authorization and snapshot to the same game-process mailbox turn.
- Clients may ignore stale snapshots, but backend correctness must not depend on client-side deduplication.
- HTTP deadlines and socket timeouts mean an uncertain outcome, not server-side cancellation. Reconcile authoritative state; do not replay a mutation automatically.
- Browser credential writes count as persisted only after readback. A denied store must not crash recovery, silently lose access or leave stale preferred-store credentials shadowing the new role.
- Classroom/group state is keyed by room and account. Replaced scopes disappear synchronously; old async completions must not repopulate them or redirect the current account.
- Durable completion must remain idempotent across retries.

## Deployment ownership

- Vercel's Git integration deploys `main` to `quizworld.xyz`.
- GitHub Actions verifies code. It does not perform a second Vercel deployment.
- Render deploys the Phoenix service from `services/quizworld_realtime`.
- Supabase schema changes use reviewed SQL migrations and are applied separately from application deployment.
- Recovery changes deploy in compatibility order: additive Supabase migration → Phoenix → frontend → final Supabase lockdown. The lockdown must wait until both runtimes use the replacement RPCs.

## Durable data invariants

- A presentation live session is one immutable run. Re-launching a deck creates another run; participants, responses, Q&A, and upvotes retain their run reference and historical rows are never cleared as rollout cleanup.
- Browser clients can read only their own notifications. Classroom teachers send nudges and recipients mark them read through authenticated RPCs; direct notification inserts and updates are not a client contract.
- The authenticated Study completion RPC checks quiz access, validates that answers belong to the quiz questions and accepts at most one submission per question. It deduplicates by user and attempt ID, computes XP and assignment credit server-side, and records progress in one transaction.
- Phoenix writes durable multiplayer results via the service-role `record_game_result_v2` RPC, idempotent by `game_instance_id`. There is no browser write path. The host report uses the PIN to look up the caller's newest matching result, not as a unique database key.

## Current refactor direction

1. Keep transition authority and logical publication in the owning Phoenix actor.
2. Replace false-confidence E2E checks with deterministic behaviour tests.
3. Host, join and game routes use Phoenix only. The Supabase live-game adapter is gone; preserve the explicit refusal of the legacy engine setting.
4. Deepen the route-orchestration seam without moving server authority into React.
5. Preserve backend-owned, idempotent durable multiplayer results and transaction-owned study completion.
6. Keep shared presentation behind controlled modules; the interface contracts and stylesheet owners are documented in `docs/product-design.md` and `docs/development.md`.
