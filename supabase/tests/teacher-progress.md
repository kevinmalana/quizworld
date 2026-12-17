# Teacher assigned Study progress

> Status (verified 2026-12-17): applied in production as hosted version `20260915192123` (source `20260915210000_teacher_assigned_study_progress.sql`). The owner-only baseline and rollout gates below are historical. Do not re-run the migration or fixture SQL; inspect live policy definitions before any new change. See the [applied change index](../../docs/permission-repairs.md#applied-database-changes) and VPS-only `/root/quizworld-repair-evidence/COMPLETED-RELEASE.md`.

## September 2026: root cause and scope

Before the repair, read-only production catalog inspection found RLS enabled, owner-only permissive SELECT/ALL policies, and SELECT-only grants for anon/authenticated. Student 100% mastery had been saved in a real production QA run, but the teacher saw only their own row (VPS-only `/root/quizworld-repair-evidence/final-live/REPORT.md`).

The migration adds one authenticated SELECT policy, without changing table shape, grants, functions, client queries, or existing own-progress policies. No generated types exist here and no types/signatures change. No completion/XP implementation is touched. The current `study_progress` query in [`app/classrooms/[id]/page.tsx`](../../app/classrooms/%5Bid%5D/page.tsx#L211-L214) filters by member user and assigned quiz IDs; the [mastery grid](../../app/classrooms/%5Bid%5D/page.tsx#L242-L252) includes only students and uses the six selected per-quiz fields.

## Authorization contract

- Teacher must have a **current teacher membership** in the same classroom as both the assignment and a **current student membership** for the progress owner.
- Assignment must target the exact progress quiz. Active public quizzes are eligible; private quizzes require creator-authorized sharing (`assigned_by = creator_id`) in **that same classroom**. Existing parent-table RLS also applies.
- Unassigned quiz history, peer/nonmember/co-teacher history, guessed private assignments, and unrelated-class combinations remain inaccessible. Ordinary unfiltered table enumeration is also restricted, not merely the UI filters.
- Quiz archive denies teacher access to student progress even if that teacher owns the quiz. Restoring an active eligible quiz restores visibility. This intentionally differs from the owner's ability to manage archived quiz content.
- Assignment deletion, student leave/kick/promotion, teacher leave/demotion, private-sharing withdrawal, and public-to-private without creator sharing revoke access on the next statement snapshot. Already-returned data cannot be recalled; in-flight concurrent statement cancellation is not claimed. Another independently qualifying classroom assignment can still authorize the same user/quiz pair.
- Existing own-progress access remains unchanged, including archived/unassigned history. This is **current cumulative per-quiz progress**, not assignment-local attempt history; earlier attempts on the same assigned quiz are included by the existing model. No unrelated quizzes, session ledger, global XP totals, or new metrics are exposed by this migration.

## Reproduction and verification

Run from the repository root. The SQL harness requires Python 3, PostgreSQL 16 binaries under `/usr/lib/postgresql/16/bin`, `psql`, writable `/dev/shm`, and the ability to run as the local `postgres` user via `runuser`. The HTTP check also requires Node.js, installed Supabase JS dependencies (`NODE_PATH` if shared), and a local PostgREST executable (`POSTGREST_BIN`). Both use disposable local fixtures.

```sh
# Deliberate RED: saved 100% student row is invisible before the migration.
TEACHER_PROGRESS_BASELINE=1 python3 supabase/tests/test_teacher_progress.py TeacherProgress.test_teacher_reads_saved_student_mastery
# GREEN: real disposable local PostgreSQL, exact migration bytes.
python3 supabase/tests/test_teacher_progress.py
# Real Supabase JS executes the expression extracted from the unchanged page.
POSTGREST_BIN=/path/to/postgrest NODE_PATH=/path/to/shared/node_modules \
  python3 supabase/tests/run_teacher_progress_query.py
```

September local receipt: **20 SQL tests passed**. Setup also verifies transactional rollback, unchanged grants and function definitions. HTTP integration first requires 200/empty rows, applies the exact migration locally, then requires saved 100%/2 correct/2 studied plus timestamp, and verifies co-teacher access, own history, unrelated-history/broad-enumeration denial, anonymous/outsider/other-class denial, archive/restore and student-leave revocation.

Fixtures reproduce relevant inspected RLS and prior already-applied assignment access policy, not a full production schema clone. Prior policy bytes are fixture context only, not another deployable migration. Local signed fixture identities never leave loopback; the query and transport are real, but this does not exercise hosted Auth, a full Next build, classroom DOM rendering or deployed completion.

The separate September focused production receipt at `/root/quizworld-repair-evidence/teacher-progress/live/REPORT.md` records **24 passed, 0 failed, 1 untested** using ordinary hosted accounts. It includes teacher mastery in the actual classroom DOM after reload, completion and idempotent replay, and revocation after the student left. Assignment-only revocation was **not** isolated in production; the local coverage is not a substitute for that check.

## Historical rollout and safe disable

The original review and apply gates preceded the recorded release above. The deployed policy depends on the already-applied assigned quiz access policies. If explicitly authorized, withdraw only `"Teachers read current assigned student progress"` on `public.study_progress`; local tests verify this returns reads to owner-only visibility without altering progress or the other guards. Inspect the exact policy before and after any such change.
