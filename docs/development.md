# Frontend development and verification

Read the [domain context](../CONTEXT.md) before changing behavior and [product contracts](product-design.md) before changing presentation. Engine-specific architecture and its known limitations live in [engine/README.md](engine/README.md).

## Presentation ownership

- `app/globals.css`: foundation tokens (including the four `--play-*` answer colors), reset, existing cross-product utilities and global navigation/account controls.
- `styles/primitives.css`: named small shared typography/form/navigation primitives.
- `app/layout.tsx` imports the shared and feature stylesheets globally, including `styles/home.css` for Home, `styles/explore.css` for Explore and quiz detail, `styles/game.css` for live games, and `styles/solo.css` for timed Solo Play.
- `components/shared/subject-icon.tsx`: shared subject icons for discovery and quiz detail, with tones defined in `styles/explore.css`. `components/shared/topic-print.tsx` selects local artwork from `public/prints/` and falls back to the icon. Home links six illustrated topics.
- `components/game/AnswerShape.tsx`: shared answer cues for live and solo. `components/game/CountdownRing.tsx` is shared by live and solo. The home sample is untimed.
- `components/game/PlayerIdentityForm.tsx`: controlled, accessible identity form. It owns no auth or join request.
- `components/game/PlayerAnswerGrid.tsx`: selected/sending/acknowledged state and accessible answer targets. The live route supplies authoritative own-answer evidence and drives reveal feedback (right/wrong glow and header `+points`); selection alone is not acknowledgement.
- `components/game/RoundPreview.tsx`: a local picture question with answer feedback and replay, completely separate from multiplayer state.
- `components/game/WaitingLobbyPanel.tsx` and `components/game/GameFinishedPanel.tsx`: render the lobby, result banner and centered podium from supplied state. They do not create players, allocate teams, persist scores or mutate engine state.
- `app/game/[pin]/page.tsx`: Phoenix-only route orchestration; unsupported legacy-engine configuration still refuses explicitly. Shared transport/error/storage seams do not move game rules or scoring into React. `app/solo/[id]/page.tsx` owns the separate Solo Play timer and scoring; shared presentation components own neither set of rules.

Do not add another skin override stylesheet. Change the owner, run its regressions, then remove superseded selectors/imports. The former warm skin was removed; duplicated Explore globals moved to its owner. Other historical global utilities remain and must be removed only after their callers are verified. `SectionCard` remains available for unrelated routes; discovery deliberately uses semantic flat regions instead of nesting it around every grid/control.

## Deterministic gates

```sh
npm run quality
npm run typecheck
npm run test:unit
npm run build
npm run check:phoenix
```

These are the stages of `npm run check`. Follow the [README prerequisites and fixture recipe](../README.md#day-one-verification), including Chromium, `redis-server` and Mix dependencies (the TypeScript suite includes a cross-runtime report test). Public settings are embedded at build time; starting a server with different values cannot replace those in browser bundles. `ERL_FLAGS='+S 2:2'` can constrain Erlang schedulers without changing product behavior. On constrained hosts run heavy browser/build/Phoenix stages serially. A system-Chrome adapter is a local override, not a repository dependency or physical-device acceptance.

## Focused candidate browser checks

In `.env.local`, set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` for the intended test project. Set `NEXT_PUBLIC_GAME_SERVICE_URL=http://localhost:4100` and `NEXT_PUBLIC_SITE_URL=http://localhost:3000` before building. Use that exact frontend origin in Phoenix's runtime `ALLOWED_ORIGINS` (both HTTP CORS and socket admission). `localhost` and `127.0.0.1` are different origins. Start the intended local Phoenix first if the checks need it. Inspect selected specs for direct service URLs and explicit test-data requirements before running them; `BASE_URL` changes browser navigation, not the candidate's API or WebSocket targets.

```sh
npm run build
npm run start -- --hostname localhost --port 3000
```

From a second shell, once the candidate is listening:

```sh
BASE_URL=http://localhost:3000 npx playwright test --project=chromium \
  e2e/play-studio.spec.ts e2e/warm-ui.spec.ts \
  e2e/warm-lobby-layout.spec.ts e2e/join-input.spec.ts e2e/host-layout.spec.ts
```

The older `warm-*` test names retain useful PIN/search/QR regressions; they no longer load the deleted skin. `warm-lobby-layout` renders the real component via a separate `node --import tsx` process because Playwright's JSX transform is not React SSR. It is a layout check, **not multiplayer proof**.

Regressions cover native identity submission/name/avatar labeling, selected/sending/unconfirmed answer status, honest catalog counts/search behavior, mobile navigation, no duplicate shelves, early real library content, and analytics consent behavior. Red tests must fail for the missing behavior before implementation; do not accept a broken import as the only behavioral evidence.

Host-specific troubleshooting: if an external CommonJS evidence script cannot resolve `playwright`, use `NODE_PATH="$PWD/node_modules" node /absolute/path/to/evidence.cjs` from the repo root. On the constrained audit host, `NODE_OPTIONS=--max-old-space-size=2048 npm run build` is a build-only option, not a default for the deployed runtime.

## Credential and identity regressions

- `lib/game-route-contract.test.ts` exercises bounded HTTP requests, structured reasons and no automatic mutation replay. Malformed confirmations are uncertain outcomes, not successful acknowledgments.
- `lib/game-session-storage.test.ts` exercises denied storage getters, fallback writes, readback verification and stale-value shadowing. Role-specific expiry and identity rules remain in host/player modules.
- `lib/social-identity.test.ts` bundles actual classroom/group routes, stubbing only auth, data and navigation boundaries. It checks immediate display isolation on sign-out/room/account change and late failed-load navigation fencing. These are synthetic browser acceptance checks—not real account/RLS or production multiplayer proof.

## Real isolated multiplayer acceptance

Never point loopback tests at production games or relax production CORS/CSP to make them pass.

1. Use fresh password authentication for an explicitly authorized dedicated test identity; validate exact Supabase project/user and read existing **owned private** quiz fixtures. Do not replay historical room credentials.
2. Start candidate Phoenix with a harness outside the repository using `MIX_ENV=test mix run --no-start`. Before startup configure loopback-only Endpoint, exact local origins, `TestGameStore`, `redis_url: nil`, real `Auth`/`QuizLoader`, and a local result-sync adapter whose `persist_finished_game/1` explicitly returns `{:error, :local_acceptance_persistence_disabled}`. Never return fabricated persistence success.
3. Build and run Next as above with the real local `NEXT_PUBLIC_GAME_SERVICE_URL`. Production CSP can block insecure loopback transports. Only the isolated Playwright context for this local acceptance may use `bypassCSP: true`; record that boundary. It proves the local protocol/application flow, not production policy connectivity.
4. Fresh host login → actual launch response → issued PIN/host credential → separate guest contexts → Ready/start/answer/reveal/finish. Run host-only and host-playing separately, polls plus scored questions, nonvoters and mode minimums. Store newly issued credentials only in private mode-0600 files outside Git/evidence.
5. Observe real WebSocket frames without replacement. For active questions, verify no early correctness and no per-option counts in non-host snapshots. On reveal, verify the authoritative class distribution separately from personal counts, and keep polls neutral. On finish and reload, compare authoritative `updated_at` for the same finished state. Verify host and host-playing credentials get full `question_history` and `correct_counts`; a player gets only their own `current_answers` and `correct_counts`, with no `question_history`; a public viewer gets none of those three fields. Check answer fields at the phases that carry answers, not by requiring nonempty data on every finished view. Navigation away is not a roster-removal API.
6. Check invalid credentials, local expiry, same-identity new tabs, offline/reconnect, and full Survival/Team UI outcomes. Block AI/provider endpoints and assert **zero attempts**. AI eligibility may be tested; a provider call is not needed.
7. Set `NEXT_PUBLIC_SITE_URL` at build time for local generated links; if unset it defaults to the production alias. Wait for QR image decode before screenshot; decode the actual screenshot and compare its exact expected URL and PIN. **Do not follow a local room's link into production.**

This setup uses real Supabase auth/quiz reads; it is not an offline database emulator. Disabled persistence means it does **not** verify production durable reports/CSV, Redis restart recovery or production service health. Keep those as separately named release gates.

## Visual, accessibility and performance receipts

Capture and inspect actual home/library/detail/host/join/lobby/question/locked/reveal/results screens, including the solo stage when affected. Enumerate viewport results in a machine-readable file, assert expected count, and inspect screenshots—not only `scrollWidth`. Test 320/360/390/768/1440 CSS px, keyboard and 200% CSS zoom plus narrow reflow. Label CSS zoom honestly rather than claiming a physical-device/browser-menu test. Exercise all three analytics actions: reject, explicit adult opt-in and close. `e2e/analytics-consent.spec.ts` checks button fit, storage, keyboard focus and stubbed requests at 320px and at 640px with 200% CSS zoom. Closing the initial prompt denies analytics; closing preferences later preserves the existing choice.

Use reduced motion to confirm zero running decorative animations, and a normal-motion capture before/after the interactive phase change. Run automated contrast/name checks plus manual focus/contrast checks on the **actual dark question stage**; a token-pair table alone is not a WCAG certification.

For a candidate budget check, pin the pre-change release-branch commit as baseline (or document a separately approved baseline). Record its exact SHA and the path to the raw measurements in the external release evidence, not in Git. Measure `/`, `/explore`, `/quiz/[id]`, `/host`, `/join`, `/game/[pin]`, and `/solo/[id]` with the same fixture IDs, roles and phases where applicable. Compare production builds with the same flags and public settings. For each route use the same browser, viewport and fresh context (cold cache), and stop at the same UI-ready state. Use browser Resource Timing to sum `decodedBodySize` once per requested JS asset URL; report decoded CSS and transfer size separately. Record LCP and CLS separately. Local unthrottled samples are not field Core Web Vitals.

Manual candidate budgets: CLS ≤0.1, no route-level decoded JS increase >5% against the measured baseline, and no new decorative raster/video payload on entry. Without comparable baseline measurements the JS delta is unverified. CI's loopback `e2e/catalog-budget.spec.ts` checks that the first library card starts before 700px at 390px width. The public `play-studio` spec also samples home CLS; neither replaces full visual/CLS measurements or enforces a route-level JS delta. Keep measurements and failures, not invented percentile labels.