# Live-game vocabulary

This glossary covers live quizzes, not self-paced study or live presentations. See the [authority matrix](README.md#authority-across-game-and-practice-modes) for how these modes differ.

- **Quiz**: an ordered collection of questions used to create a game.
- **Game**: one running competition using a fixed quiz and game mode.
- **PIN**: the short code that locates a room; not an enduring game identity, a player credential, or authorization to read a saved report.
- **Game instance**: a particular occurrence of a game, distinct from other games that reuse its PIN.
- **Host account**: the signed-in account that creates the room and owns the saved report. The report checks this account independently of room credentials.
- **Room host token**: the live-room credential for start, reveal, advance and detailed snapshots. It does not confer player identity or saved-report access.
- **Player**: a participant with a nickname, answers and a score within one game. Players need no account; joining issues a player ID and token for that room.
- **Host-player**: one person acting as both host and player, with both credentials. Hosting alone does not create a player.
- **Spectator**: a viewer without host authority or a player identity.
- **Round**: the answering and reveal phases for one question.
- **Answer window**: the period during which an eligible player may lock an answer.
- **Locked answer**: the player's first accepted answer to a question; it cannot be replaced.
- **Reveal**: closing the answer window and settling the round's results. The host can request it; the engine also reveals at the deadline or when all eligible players have answered.
- **Advance**: the host or reveal timer asks the engine to move to the next round or finish the game.
- **Poll**: an unscored question collecting votes, without correct or incorrect responses.
- **Eligible player**: a player allowed to answer; survival excludes already-eliminated players.
- **Ready**: a player's lobby readiness signal, not a prerequisite imposed by the game rules for starting.
- **Finished game**: a game with no further rounds; finishing and durable availability of its report are distinct outcomes.
- **Reconnect**: using the saved player ID/token to return to the same player in the same room instance, not joining as an additional player. A PIN alone cannot recover a guest's identity.
- **Snapshot**: a view of a game's current state, scoped to the viewer's role.
- **Uncertain command outcome**: the caller did not receive a conclusive response; it does not mean the command was rejected or cancelled.
