> **Shipped in PR #26 (`c980885`) — rationale record.**

# Navigation content-fit correction

The original review found that seven inline destinations overflowed the signed-in header at tablet widths.

- Show primary navigation inline at **960px and above**. Below 960px, use the native navigation dialog rather than compressing labels or targets. Host remains beside Join inline and second in the compact menu.
- Display the inline account icons at **640px and above**. Below 640px, a generic `a[href]` rule had forced duplicate account links into the header, causing overlap at 320px. The compact dialog keeps account actions available according to role: Profile, Dashboard, Admin (for admins), and Sign Out.
- Keep Notifications visible on phones for signed-in users: the dialog does not duplicate it. The correction did not change auth, routing, sign-out or game logic.

## Regression evidence

`e2e/navigation-boundaries.spec.ts` bundles the real Navigation and NotificationBell components with local auth, data, router and link substitutes. It uses compiled candidate CSS and fonts and blocks external browser origins. These are **local role fixtures**, not authenticated sessions or proof that account actions complete.

The fixtures check guest, member and admin at 320/390, 639/640/641, 767/768, 959/960/961 and 1440px. Assertions cover control bounds, hit targets, logo text clearance, expected destinations, keyboard traversal, native dialog dismissal and focus return, and early Host placement. Original failing receipts captured tablet overflow, missing phone Notifications and logo text overlap.

Original evidence lives outside Git at `/root/quizworld-ux-polish-evidence/navigation-fix/`. The fixture run did not push or deploy, use production sessions, or mutate games. It used an intentionally invalid game-service origin, so earlier live QA did not establish acceptance of that candidate.
