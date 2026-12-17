> **Shipped in PR #26 (`c980885`) — rationale record.**

# UX polish: easier entry, clearer choices, complete results

## Scope and rationale

PR #26 was incremental work in the existing World Stage application, not a prototype or rebrand. It kept the interactive round illustration, canonical quiz routes, anonymous participation and backend authority. It added no assets, dependencies, auth contracts or game-engine rules.

Anonymous production captures of Home, Explore, Join and Host informed the first four changes. Separate multiplayer QA identified the report defect.

1. **Choose the main task faster.** Loaded Explore cards previously repeated Host, Play, Study, Share and View details. PR #26 kept Host and View details prominent and moved solo play, study and share under native, keyboard-accessible More options. Canonical destinations and the selected quiz ID did not change.
2. **Find hosting without hunting.** Host moved beside Join in both desktop and compact navigation. The native menu dialog retains keyboard dismissal and focus return.
3. **Understand the joining step and recover honestly.** Manual PIN entry explains where to find the PIN, what the nickname step does and how to join without an account. It also links to presentation entry. Since PR #44 (`3bea6c5`), `/join?pin=X` automatically looks up a validly formatted game PIN and moves to the nickname step if the room is found, unless a saved player session resumes directly. The structured `not_found` reason identifies a missing room; other lookup failures get different feedback. A failed lookup keeps the PIN editable and does not retry a join mutation automatically.
4. **Know what sign-in leads to.** Host entry confirms when quiz intent exists without claiming the quiz has been fetched or validated. It explains setup → invite → start, with primary actions before the instructional steps on narrow screens. `prepareHostLogin` carries the exact selected quiz in the login URL and session storage. Opening a lobby does not start a game.
5. **Show the sole winner in the report.** Production QA found Overview's Top Players blank with one participant. The report fix renders available podium positions without changing score sorting or ranking rules. This is the finished-game report podium, not the live-game podium in `GameFinishedPanel`.

## Verification boundaries

`e2e/ux-polish.spec.ts` requires a loopback base URL, installs a local catalog fixture and blocks game-session requests by default. It checks card disclosure and canonical destinations, join recovery, desktop/mobile Host navigation, and exact selected-quiz login intent. It does not complete login or create a live room. `playwright.local.config.ts` uses intentionally invalid game-service and Supabase origins; the fixture run does not test production connectivity.

`lib/report-podium-ui.test.ts` renders the actual `GameReport` with local fixtures for zero through four players. Cross-runtime report tests separately exercise Phoenix-produced report payloads.

Original evidence and gate results are recorded outside Git in `/root/quizworld-ux-polish-evidence/REPORT.md`. The original fixture run did not deploy or mutate production.

## Deliberately not claimed

The original verification did not establish competitor superiority, full accessibility, physical-device keyboard behavior, every signed-in layout, or full multiplayer re-acceptance. The separate live QA was evidence of the deployed product, not acceptance of the original local candidate.
