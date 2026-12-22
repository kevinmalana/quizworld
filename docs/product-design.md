# Product and interface contracts

QuizWorld is for people bringing a group together around a quiz: friends, classes and teams. The current application language is English. User-authored content may use other scripts; display text must wrap, and system font fallbacks remain available. This is not a claim of complete localization.

## Visual language: World Stage

Cool paper for choosing and reading, ink navy for the home hero and shared game, lime for consequential actions and acknowledged selections. Locally hosted Bricolage Grotesque provides display hierarchy; DM Sans carries controls and reading text. Their OFL notices are in `public/fonts/`. No third-party font request is required. Both faces are preloaded; `font-display: optional` keeps a slow first visit on readable system fallbacks rather than shifting the PIN/hero after paint.

The design borrows **interaction priorities**, not content or assets, from documented [Mentimeter joining](https://www.mentimeter.com/features/live-polling), [Wayground participation](https://wayground.com/), and [Kahoot hosting](https://kahoot.com/): make entry obvious, distinguish presenter/player authority, and give the actual question more space than the surrounding chrome. The homepage uses a playable, local picture question. Illustrations in `public/prints/` are topic covers, not photographs or live activity.

- One readable primary task per region; do not rebuild overlapping shelves or nested cards to make a page look populated.
- Body and question text must grow rather than be clipped to a fixed-height tile.
- Shapes, text and color reinforce answer choices; color never carries correctness alone.
- The picture round never autoplays. Feedback is explicit, replay preserves PIN input and reduced motion suppresses the brief correct-answer animation. There is no game, result or counter write.
- The home demo has a static no-JavaScript explanation. Real live play requires JavaScript and a connection to Phoenix.

## Journey contracts

See the [route inventory](routes.md) for the full list.

| Surface | Visitor's job | Must remain true |
| --- | --- | --- |
| Home | Join a known game, or find a quiz | The headline and short copy come first; the prominent, pasteable PIN is above the demo even on a phone. Host and Create sit directly below it. On a phone the playable round follows them and fits one screen. Submitting it opens `/join?pin=…`. Guest play does not require an account. Presentation entry is separate at `/present/join`. |
| Library | Find relevant real content | Search matches **titles/categories**, not unsupported keywords. One result grid with an exact count for the filters and cursor pagination within the selected sort. The unfiltered first page (24 items and its count) can be cached, with a 120-second revalidation interval. The default order is called `Featured`. It still sorts by the stored play counter, which includes seeded and anonymous values, so the counter is never shown on public pages and never described as popularity. Each card offers Host and Play solo directly. Topic families expand on demand. |
| Detail | Decide how to use a quiz | Use the same topic print or fallback subject icon as the library, and show the real question preview. Put Host, Solo and Study before author metadata; protected actions retain the selected quiz across login. |
| Host setup | Configure a lobby | Classic, Survival and Team are actual engine options. Host-only and host-and-play remain explicit. The UI disables launch for a known empty quiz; Phoenix rejects **starting** a questionless game, not creating its lobby. Launch sends only the quiz ID, mode and optional host-player identity. Phoenix loads the quiz. Creation waits up to one minute for the PIN during a cold start, without automatic replay. A missing confirmation does not mean the server cancelled the lobby. Only successful launches enter account-scoped recent history. Opening a lobby does not start a question. |
| Join | Enter a PIN, then choose identity | Home, QR and shared game links use `/join?pin=…`. A stored player session goes straight to the game for rejoin; otherwise a complete linked PIN makes one automatic lookup, not a join. A waiting room opens nickname/avatar selection; joining requires explicit submission. Announce lookup errors without clearing the editable PIN. |
| Waiting room | See who is here and get ready | Real issued PIN and decodable QR, joined/ready state, long names, mode minimums. Host controls are separate from player Ready. A host who plays retains both capabilities. |
| Question | Read and submit one answer | Give the live question a full-height stage and a readable countdown ring on timed questions. Use triangle, diamond, circle and square cues for the first four options alongside text and color. A choice submits immediately. Optimistic selection says Sending; only authoritative own-answer evidence says Locked. Late/disconnected/uncertain states never claim a confirmed answer. |
| Reveal | Understand what happened | For scored questions, show player right/wrong feedback from their authoritative answer only on reveal, including the header-anchored `+points` pop when points are awarded. Keep polls unscored and neutral. Use supplied explanations, never invented AI content. |
| Results | Understand outcome and choose next step | Keep the personal result banner readable and free of dangling separators. Center the first-place slot with room for empty side places for one or two finishers, including teams. Show real rankings and mode-specific winners. Private counts/history stay role-scoped. Reports and AI insights retain their existing auth/completeness gates. |

Phoenix issues six-digit game PINs. Manual six-letter codes on `/join` can open `/present/join`; explicit game links remain game links, including legacy mixed or all-letter PINs. `/join` has six labelled fields. Pasting a complete code into any field replaces all six; spaces and hyphens are accepted. Change PIN retains the unsubmitted name and avatar. Use a labelled nickname with Enter submission and named avatar controls with selected state.

Timed Solo Play has its own full-height ready, question/reveal and results screens. It shares the answer shapes and countdown ring with live games, but the browser owns the timer and score. Number keys choose available answers; after reveal, focus moves to Next or Results. The best-effort play-counter increment does not save a verified result. Study is flashcard or QuickFire practice with authenticated durable completion, not timed Solo Play. Study Hall keeps search mounted while fetching results. Retry reloads only the failed sections (catalog, assignments, or progress) and rechecks classroom access before restoring private sets.

Study, presentation authoring/audience, profile, classroom, group, ranking and creation routes share typography and controls; that does not make them part of the home, discovery or quiz-stage design work.

## Accessibility and resilience

Native navigation dialog: focus containment, Escape and focus return. Skip link, visible focus, and a 44px minimum target for primary interactions, including the sample answers and replay. Search clear returns focus to the searchbox. No hover-only essential action. Phone PIN input must display all six characters without internal scrolling at 320px; checking document overflow alone is insufficient.

Test 320/360/390px phones, tablet and desktop, plus 200% zoom/reflow. Include long names/answers, loading, no results, query failure with retry, waiting/active/reveal/finished, uncertain submission, reconnect and expired credentials. Screen-reader acceptance announcements must not become a countdown announcement every second. Automated checks supplement—not replace—keyboard and visual inspection.

## Explicit non-goals

No invented room continuity, fake activity/popularity, new account requirement for guests, production CORS/CSP relaxation, or browser-authoritative multiplayer scores. Routine visual work does not need new media subscriptions or paid provider calls in tests. Presentation-only releases do not change schema without separate review; never reset production data. Do not add unsupported pause/kick/settings controls merely to match a reference screenshot.