# ADR 0002: Phoenix owns live multiplayer games

- Status: Accepted
- Date: 2026-08-13

## Context

QuizWorld previously supported live-game state through Supabase. When this decision was made, production already used Phoenix on Render, but the frontend still had a legacy Supabase adapter and repeated engine branches.

Phoenix took ownership of live-game timing, phase transitions, answer locking, scoring, WebSocket publication and Redis recovery checkpoints.

## Decision

Phoenix is the authoritative runtime for hosted multiplayer games.

New live-game behaviour must be implemented in Phoenix first. The browser requests commands and renders snapshots; it does not decide game rules.

The Supabase live-game adapter has been removed. Host, join and game routes explicitly refuse the legacy engine setting. Roll back to a known-good Phoenix-compatible release, not to Supabase live games. Supabase still provides auth, catalog data and durable result storage.

## Consequences

- One game actor owns each accepted transition and its logical publication. Command and timer paths can publish role-specific snapshots; this does not promise distributed exactly-once delivery.
- Event delivery, Redis checkpointing and durable result sync to Supabase are separate. Restart recovery uses the last valid persisted checkpoint; a transition acknowledgment alone proves neither recovery nor durable report success. See the [engine contract](../engine/README.md).
- Browser polling is a reconnection fallback, not the normal update path.
- Timed Solo Play runs in the browser; Study practice also runs in the browser, but durable Study completion is owned by Supabase. Neither uses Phoenix for live-game rules.
