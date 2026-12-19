# QuizWorld pages (verified 2026-12-20 against app/**/page.tsx and app/**/route.ts*)

When you add or remove a page, update this file.

| Route | Who can use it | Purpose |
| --- | --- | --- |
| `/` | Public | Home: enter a game PIN, try the example round, browse topics, or start hosting. |
| `/achievements` | Public; personal progress is signed-in | Browse achievements and XP rewards. |
| `/admin` | Admin | View aggregate counts, health, and lists capped at 500 users, 500 quizzes, and 50 games. |
| `/ai` | Public | Connect Your AI & MCP hub: zero-key BYO-AI guide, copyable MCP config JSON, tool reference, FAQ, and agent discovery links (`/.well-known/mcp.json`, `/.well-known/agent-card.json`, `/llms.txt`). |
| `/aws-practice-test` | Public | Find AWS practice quizzes and study resources. |
| `/classrooms` | Signed-in | List classrooms, set one up as a teacher, or join by code as a student. |
| `/classrooms/[id]` | Signed-in classroom members | View assignments, members and progress, with management tools for teachers. |
| `/create` | Public builder; signed-in for AI, saved drafts and publishing | Build a quiz or study set manually or from source material. |
| `/create/activity` | Public | Choose an output (Quiz, Presentation or Study Set) and a source to open the right authoring flow. |
| `/dashboard` | Signed-in | Manage My Library: quizzes, drafts, version history and game reports. |
| `/explore` | Public | Search and filter the public quiz library, with exact counts and keyset pagination. |
| `/explore/[category]` | Public | Browse a search-engine landing page with up to 48 quizzes; this is separate from `/explore?category=…`. |
| `/friends` | Signed-in | Find people by username and manage friends and requests. |
| `/game/[pin]` | Public for players and viewers; host controls are host-only | Enter the Phoenix game lobby and follow questions, reveals and results. |
| `/groups` | Public discovery; signed-in to create or join | Discover trivia groups, manage memberships, or join by code. |
| `/groups/[id]` | Public for public groups; signed-in members for private groups | View group members, pinned quizzes and leaderboard. |
| `/host` | Signed-in to host | Choose a quiz, mode and host role, then open a lobby. |
| `/join` | Public | Enter a PIN or follow a PIN link, resume a saved player session, or choose a guest nickname and avatar. |
| `/kahoot-alternative` | Public | Read the Kahoot comparison and find QuizWorld entry points. |
| `/leaderboard` | Public | View global and weekly XP standings. |
| `/login` | Public | Sign in or sign up by email, use Google OAuth, or start password recovery. |
| `/present` | Public entry; signed-in to create or manage decks | Open the presentation library, create a blank deck, import one, or generate an AI draft. |
| `/present/[code]/edit` | Signed-in deck owner | Edit, preview, autosave and launch slides. |
| `/present/[code]/live` | Public for audience members with a valid join session; presenter controls are host-only | Run or join a live Phoenix presentation. |
| `/present/join` | Public | Join a presentation as an audience member using a code and name. |
| `/privacy` | Public | Read the privacy policy and analytics disclosure. |
| `/profile` | Signed-in | Manage personal settings or request account deletion. |
| `/quiz` | Public | Browse curated quiz entry points. |
| `/quiz/[id]` | Public preview; signed-in to host or convert | Preview a public quiz by slug, choose Host, Solo or Study, or convert it to a deck. |
| `/report/[pin]` | Host-only | Review a finished game's player and question breakdown and export a CSV. |
| `/reset-password` | Signed-in, including a recovery session | Set a new password after the recovery callback. |
| `/solo/[id]` | Public for public quizzes | Play timed single-player practice with browser-side scoring. |
| `/study` | Public catalog; signed-in for assignments and progress | Find study sets, see assignments or continue prior work in Study Hall. |
| `/study/[id]` | Public for public sets; sign-in required for private access and saved progress | Practice with Flashcards or QuickFire; assigned learners can access private sets they are allowed to use. |
| `/terms` | Public | Read the terms of service. |
| `/u/[username]` | Public | View a creator or player profile; an unknown username returns a 404. |

The compact navigation menu includes Friends, Classrooms, Groups and Achievements. Account actions depend on role. Present links to `/present`, not `/present/join`.

## Next.js non-page handlers

| Method | Route | Who can use it | Purpose |
| --- | --- | --- | --- |
| GET/POST/DELETE | `/api/account/tokens` | Signed-in | List, create, and revoke scoped Personal Access Tokens (`qw_pat_...`) for the Remote MCP server. |
| GET | `/api/admin/overview` | Admin | Return aggregate counts for the admin dashboard. |
| POST | `/api/ai-enrich` | Signed-in | Suggest explanations and difficulty ratings for quiz questions. |
| POST | `/api/ai-game-insights` | Signed-in | Generate AI insights from game report input. |
| POST | `/api/ai-presentation-draft` | Signed-in | Generate a draft slide deck from source material. |
| POST | `/api/ai-source-draft` | Signed-in | Generate draft quiz questions from source material. |
| POST | `/api/import-url` | Signed-in | Extract readable text from a URL. |
| POST | `/api/mcp` | Scoped Bearer PAT (`qw_pat_...`) | Remote MCP JSON-RPC 2.0 server for external AI agents (quiz draft import, host launch links, PII-free weak-spot aggregates). |
| GET | `/api/og` | Public | Generate Open Graph social preview images for quiz and study pages. |
| POST | `/api/present/import-deck` | Signed-in | Convert an uploaded PPTX/PPT deck to PDF via LibreOffice, or return an uploaded PDF directly, as `application/pdf`. |
| POST | `/api/present/import-pdf` | Signed-in | Upload a PDF to storage and return metadata for client-side slide rendering. |
| POST | `/api/quizzes/[id]/convert-presentation` | Signed-in (public quizzes or own quizzes) | Convert a quiz into a presentation draft. |
| GET | `/api/reports/[pin]` | Host-only | Return the host's own report; `401` without sign-in and `403` if the report belongs to a different host. |
| GET | `/auth/callback` | Public entry; valid auth code for session exchange | Finish OAuth or password recovery and redirect to the next page. |
| GET | `/sitemap.xml` | Public | Serve the XML sitemap. |

## Runtime ownership

- **Phoenix:** Live games (`/game/[pin]`) use Phoenix for room state, timing and scoring. Live presentations (`/present/[code]/live`) use Phoenix for run state, slide changes and audience activity. `/live/game/:pin` is a Phoenix LiveView route, not a Next.js page.
- **Browser:** Solo gameplay, timer and scoring run client-side without Phoenix. The quiz is loaded from Supabase, and the play counter update is best-effort.
- **Supabase RPC:** Signed-in study completion uses `complete_study_session_atomic` to save the attempt and award server-calculated XP. Study does not use Phoenix.
