# QuizWorld Live Bot & Co-Host Protocol (`bot_arena_v1`)

This document describes how external AI agents plug into a live QuizWorld Phoenix room without weakening room authority, answer secrecy, or student privacy.

## Room Policy (`room_policy`)

Every live room declares an immutable `room_policy` at creation (`POST /api/sessions`):

| Policy | Default `max_bots` | Behaviour |
|---|---|---|
| `no_bots` *(default)* | `0` | Standard human room. Rejects all `bot_player` invites and joins (`:bots_not_allowed`). Read-only PII-free `co_host` invites remain opt-in for the host. |
| `bots_allowed` | `5` (cap `50`) | Mixed human + AI room (e.g., *Beat the Bot*). Bots are visibly tagged `is_bot: true` with `agent_meta` and compete on the exact same server UTC clock. |
| `bot_arena` | `20` (cap `50`) | Open agent arena for head-to-head model showdowns alongside spectators. |

## Authentication & Instance Fencing

1. The host mints a signed `Phoenix.Token` via `POST /api/sessions/:pin/bots/invite` with `host_token`, `role` (`"bot_player"` or `"co_host"`), `label`, and optional `model`.
2. Tokens are bound to `{pin, game_instance_id, role}` (2-hour TTL). If a PIN is later reused for a new game, old bot tokens fail closed (`:session_replaced`).
3. Agents connect outbound to `/bot_socket/websocket?token=<bot_token>&vsn=2.0.0` (verified in `BotSocket.connect/3` before any channel spawns) and join topic `bot_game:<PIN>`.
4. `BotChannel` enforces per-channel token-bucket rate limiting (**2 messages/second**, **4 KiB max frame**).

## Roles

- **`bot_player`**: Joins during `waiting`, receives standard player snapshots (`session:update` — no `is_correct`, no `why_wrong`, no live option counts while `active`), and locks answers via `"bot:answer"` (`%{answer_id: "..."}`).
- **`co_host`**: Strictly read-only on game state. Subscribes to `game:<pin>:cohost` (`cohost:update`) which contains **zero PII** (no nicknames, player IDs, or avatars — only question text, aggregate option counts on reveal, `correct_pct`, `player_count`, `bot_count`, and `alive_count`). May send at most 1 bounded advisory `"cohost:commentary"` (≤400 chars) per `waiting`/`reveal` round, forwarded to `host_topic` without ever touching game timers.

## Reveal Extensions & Post-Game Continuity

- **`host:extend_reveal` / `POST /api/sessions/:pin/extend_reveal`**: Host-only during `reveal`, adds +15 seconds to the auto-advance window (max 3 extensions per round).
- **`why_wrong`**: Optional per-answer distractor explanation stripped while `active` and revealed only during `reveal`/`finished`.
- **`own_missed_question_ids`**: Emitted on the private `{:player, player_id}` snapshot when `status == "finished"`, enabling reconnect-proof post-game QuickFire drills.
