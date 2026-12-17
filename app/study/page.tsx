"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { supabase } from "@/lib/supabase/client";
import { useAuth } from "@/components/supabase-provider";
import { AvailableStudyQuizCard, ContinueStudyQuizCard } from "@/components/study/study-quiz-card";
import { StudyStatsDashboard, type StudyProgressRow, type StudySessionRow } from "@/components/study/study-dashboard";
import { calcLevel } from "@/components/study/study-session-panels";
import { CATEGORY_COLORS } from "@/lib/shared";
import { buildLoginHref } from "@/lib/auth/redirects";
import { catalogSearchFilter, normalizeCatalogSearch, canonicalizeCategory, categoryVariants, formatCatalogCount, mergeCatalogPage } from "@/lib/catalog-discovery";

const STUDY_PAGE_SIZE = 24;
const STUDY_CATEGORIES = ["All", ...new Set(Object.keys(CATEGORY_COLORS).map(canonicalizeCategory))];

function XpGuideBox() {
  const [open, setOpen] = useState(false);
  return (
    <div className="study-xp-guide">
      <button type="button" className="study-xp-guide__header" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <span className="study-xp-guide__title">💡 How to earn XP &amp; level up</span>
        <span className="study-xp-guide__toggle">{open ? "Hide ▲" : "Show ▼"}</span>
      </button>
      {open && (
        <div className="study-xp-guide__body">
          <div className="study-xp-guide__rows">
            <div className="study-xp-guide__row"><span>🇦️ Flashcard — correct answer</span><span>+25 XP</span></div>
            <div className="study-xp-guide__row"><span>⚡ Quick Fire — correct answer</span><span>+45 XP</span></div>
            <div className="study-xp-guide__row"><span>✅ Complete any session</span><span>+50 XP</span></div>
            <div className="study-xp-guide__row"><span>🏆 Perfect score (100%)</span><span>+100 XP bonus</span></div>
            <div className="study-xp-guide__row"><span>🔥 Study daily to grow your streak</span><span>keeps streak</span></div>
          </div>
          <div className="study-xp-guide__levels">
            <strong>Level milestones:</strong> Curious Learner (1) → Quiz Starter (2) → Knowledge Seeker (3) → Trivia Enthusiast (4) → Quiz Apprentice (5) → Study Scout (6) → Brain Trainer (7) → Quiz Adept (8) →… Master Learner (15) → Quiz Legend (20) → Grand Scholar (25) → Trivia Grandmaster (30+)
          </div>
        </div>
      )}
    </div>
  );
}


type QuizRow = {
  id: string;
  title: string;
  emoji: string | null;
  color: string | null;
  category: string;
  created_at: string;
  questions?: { id: string }[];
};

export default function StudyListPage() {
  const { user, loading: authLoading } = useAuth();
  if (authLoading) return <p className="container study-status-panel" role="status">Loading study sets...</p>;
  // Remount before paint: previous account results, drafts and requests cannot cross identities.
  return <StudyLibrary key={user?.id ?? "guest"} userId={user?.id} />;
}

function StudyLibrary({ userId }: { userId?: string }) {
  const [catalog, setCatalog] = useState<QuizRow[]>([]);
  const [assigned, setAssigned] = useState<QuizRow[]>([]);
  const quizzes = useMemo(() => mergeCatalogPage(assigned, catalog), [assigned, catalog]);
  const generation = useRef(0);
  const [hasMore, setHasMore] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [personalReady, setPersonalReady] = useState(false);
  const [progressFailed, setProgressFailed] = useState(false);
  const [progressRetry, setProgressRetry] = useState(0);
  const [assignmentStatus, setAssignmentStatus] = useState<"loading" | "ready" | "failed">(userId ? "loading" : "ready");
  const [assignmentRetry, setAssignmentRetry] = useState(0);
  const catalogCursorRef = useRef<{ createdAt: string; id: string } | null>(null);
  const catalogLoadedRef = useRef(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const assignedQuizIds = useMemo(() => new Set(assigned.map(row => row.id)), [assigned]);
  const [progress, setProgress] = useState<StudyProgressRow[]>([]);
  const [sessions, setSessions] = useState<StudySessionRow[]>([]);
  const [profile, setProfile] = useState<{ total_xp: number; study_streak: number; longest_streak: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [quizError, setQuizError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const term = normalizeCatalogSearch(search);
  const [activeCategory, setActiveCategory] = useState("All");

  const loadCatalogPage = useCallback(async (append: boolean) => {
    const request = ++generation.current;
    setQuizError(null);
    setLoading(!append);
    setLoadingMore(append);
    try {
      const cursor = append ? catalogCursorRef.current : null;
      let query = supabase
        .from("quizzes")
        .select("id, title, emoji, color, category, created_at, questions(id)")
        .is("archived_at", null)
        .order("created_at", { ascending: false })
        .order("id", { ascending: true });
      let countQuery = supabase
        .from("quizzes")
        .select("id", { count: "exact", head: true })
        .is("archived_at", null);

      if (userId) {
        const scope = `is_public.eq.true,creator_id.eq.${userId}`;
        query = query.or(scope);
        countQuery = countQuery.or(scope);
      } else {
        query = query.eq("is_public", true);
        countQuery = countQuery.eq("is_public", true);
      }
      const filter = catalogSearchFilter(term);
      if (filter) {
        query = query.or(filter);
        countQuery = countQuery.or(filter);
      }
      if (activeCategory !== "All") {
        const variants = categoryVariants(activeCategory);
        query = query.in("category", variants);
        countQuery = countQuery.in("category", variants);
      }
      if (cursor) {
        const createdAt = `"${cursor.createdAt.replace(/"/g, '\\"')}"`;
        query = query.or(`created_at.lt.${createdAt},and(created_at.eq.${createdAt},id.gt.${cursor.id})`);
      }
      query = query.limit(STUDY_PAGE_SIZE);

      const [{ data, error }, { count, error: countError }] = await Promise.all([query, countQuery]);
      if (request !== generation.current) return;
      if (error || countError) throw error || countError;

      const rows = (data ?? []).map(row => ({ ...row, category: canonicalizeCategory(row.category) })) as QuizRow[];
      const exactTotal = count ?? rows.length;
      setCatalog(current => append ? mergeCatalogPage(current, rows) : rows);
      setTotalCount(exactTotal);
      const loaded = (append ? catalogLoadedRef.current : 0) + rows.length;
      catalogLoadedRef.current = loaded;
      setHasMore(rows.length > 0 && loaded < exactTotal);
      const last = rows[rows.length - 1];
      if (last) catalogCursorRef.current = { createdAt: last.created_at, id: last.id };
      else if (!append) catalogCursorRef.current = null;
    } catch {
      if (request === generation.current) setQuizError(append ? "Could not load more study sets." : "Could not load study sets.");
    } finally {
      if (request === generation.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [activeCategory, term, userId]);

  useEffect(() => {
    // Invalidate the previous page immediately, not when the debounce expires.
    setLoading(true);
    setLoadingMore(false);
    setQuizError(null);
    setCatalog([]);
    setHasMore(false);
    const timer = term ? setTimeout(() => void loadCatalogPage(false), 300) : null;
    if (!timer) void loadCatalogPage(false);
    return () => {
      if (timer) clearTimeout(timer);
      generation.current++;
    };
  }, [loadCatalogPage, term]);

  useEffect(() => {
    if (!userId) return;
    let ignore = false;
    async function fetchPersonalData(id: string) {
      const [progressResult, sessionResult, profileResult] = await Promise.all([
        supabase
          .from("study_progress")
          .select("quiz_id, questions_studied, correct, mastery, last_studied")
          .eq("user_id", id)
          .order("last_studied", { ascending: false }),
        supabase
          .from("study_sessions")
          .select("id, xp_earned, correct, total, study_mode, duration_secs, created_at")
          .eq("user_id", id)
          .order("created_at", { ascending: false }),
        supabase
          .from("profiles")
          .select("total_xp, study_streak, longest_streak")
          .eq("id", id)
          .maybeSingle(),
      ]);

      if (ignore) return;
      if (progressResult.error || sessionResult.error || profileResult.error) {
        throw new Error("Study progress unavailable");
      }
      setProgress(progressResult.data ?? []);
      setSessions(sessionResult.data ?? []);
      setProfile(profileResult.data);
      setPersonalReady(true);
    }
    void fetchPersonalData(userId).catch(() => {
      if (!ignore) setProgressFailed(true);
    });
    return () => { ignore = true; };
  }, [userId, progressRetry]);

  // A failed read is not an empty classroom. Recheck access on each retry.
  useEffect(() => {
    if (!userId) return;
    let ignore = false;
    async function fetchAssignments(id: string): Promise<QuizRow[]> {
      const memberships = await supabase.from("classroom_members").select("classroom_id").eq("user_id", id);
      if (memberships.error) throw memberships.error;
      const classroomIds = (memberships.data ?? []).map(row => row.classroom_id);
      if (ignore || !classroomIds.length) return [];

      const assignments = await supabase.from("classroom_assignments").select("quiz_id").in("classroom_id", classroomIds);
      if (assignments.error) throw assignments.error;
      const ids = [...new Set((assignments.data ?? []).map(row => row.quiz_id))];
      if (ignore || !ids.length) return [];

      const { data, error } = await supabase
        .from("quizzes")
        .select("id, title, emoji, color, category, created_at, questions(id)")
        .is("archived_at", null)
        .in("id", ids);
      if (error) throw error;
      return (data ?? []).map(row => ({ ...row, category: canonicalizeCategory(row.category) })) as QuizRow[];
    }
    void fetchAssignments(userId).then(rows => {
      if (ignore) return;
      setAssigned(rows);
      setAssignmentStatus("ready");
    }).catch(() => {
      if (!ignore) setAssignmentStatus("failed");
    });
    return () => { ignore = true; };
  }, [userId, assignmentRetry]);

  function retryFailedReads() {
    if (quizError) void loadCatalogPage(hasMore);
    if (progressFailed) {
      setProgressFailed(false);
      setProgressRetry(n => n + 1);
    }
    if (assignmentStatus === "failed") {
      setAssignmentStatus("loading");
      setAssignmentRetry(n => n + 1);
    }
  }

  const progressByQuizId = useMemo(
    () => new Map(progress.map((entry) => [entry.quiz_id, entry])),
    [progress]
  );

  const allCategories = STUDY_CATEGORIES;

  const filteredQuizzes = useMemo(() => {
    // Catalog rows already satisfy the database filter. Rechecking their normalized
    // display categories would hide matches on legacy aliases. Only filter extras.
    const extras = assigned.filter(quiz => {
      const matchesSearch = !term || normalizeCatalogSearch(quiz.title).includes(term)
        || categoryVariants(quiz.category).some(alias => normalizeCatalogSearch(alias).includes(term));
      return matchesSearch && (activeCategory === "All" || quiz.category === activeCategory);
    });
    return mergeCatalogPage(extras, catalog);
  }, [assigned, catalog, term, activeCategory]);

  const studiedQuizzes = filteredQuizzes.filter((quiz) => progressByQuizId.has(quiz.id));
  const assignedQuizzes = filteredQuizzes.filter((quiz) => assignedQuizIds.has(quiz.id) && !progressByQuizId.has(quiz.id));
  const preferredCategories = new Set(
    progress.flatMap(entry => {
      const quiz = quizzes.find(candidate => candidate.id === entry.quiz_id);
      return quiz ? [canonicalizeCategory(quiz.category)] : [];
    })
  );
  const recommendedQuizzes = filteredQuizzes
    .filter(quiz => !progressByQuizId.has(quiz.id) && !assignedQuizIds.has(quiz.id) && preferredCategories.has(canonicalizeCategory(quiz.category)))
    .slice(0, 6);
  const featuredIds = new Set([...assignedQuizzes, ...recommendedQuizzes].map(quiz => quiz.id));
  const availableQuizzes = filteredQuizzes.filter((quiz) => !progressByQuizId.has(quiz.id) && !featuredIds.has(quiz.id));

  const totalCorrect = progress.reduce((s, p) => s + (p.correct ?? 0), 0);
  const totalStudied = progress.reduce((s, p) => s + (p.questions_studied ?? 0), 0);
  const avgMastery = progress.length
    ? Math.round(progress.reduce((s, p) => s + (p.mastery ?? 0), 0) / progress.length)
    : 0;
  const accuracyRate = totalStudied > 0 ? Math.round((totalCorrect / totalStudied) * 100) : 0;
  const totalXp = profile?.total_xp ?? 0;
  const streak = profile?.study_streak ?? 0;
  const longestStreak = profile?.longest_streak ?? 0;
  const totalSessionXp = sessions.reduce((s, sess) => s + (sess.xp_earned ?? 0), 0);

  const isFiltering = search.trim().length > 0 || activeCategory !== "All";

  return (
    <div className="study-list-shell">
      <div className="container study-list-container">
        <div className="study-list-header">
          <div>
            <h1 className="font-display study-list-title">🧠 Study Hall</h1>
            <p className="study-list-subtitle">Master your knowledge with flashcards and quickfire practice.</p>
          </div>
          {userId && personalReady && (() => { const lv = calcLevel(totalXp); return (
            <div className="study-xp-badge">
              <span className="study-xp-badge-icon">⭐</span>
              <span className="study-xp-badge-value">Lv {lv.level} · {lv.title}</span>
            </div>
          ); })()}
        </div>

        {/* Search + filter — always at top so results appear immediately below */}
        <div className="study-filter-bar">
          <input
            className="study-search-input"
            type="search"
            aria-label="Search study sets"
            placeholder="Search study sets..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {allCategories.length > 2 && (
          <div className="study-category-chips">
            {allCategories.map((cat) => (
              <button
                key={cat}
                aria-pressed={activeCategory === cat}
                onClick={() => setActiveCategory(cat)}
                className={`study-category-chip${activeCategory === cat ? " is-active" : ""}`}
              >
                {cat}
              </button>
            ))}
          </div>
        )}

        {loading && <p className="study-filter-results" role="status">Loading study sets...</p>}
        {assignmentStatus === "loading" && <p className="study-filter-results" role="status">Loading assignments...</p>}
        {(quizError || progressFailed || assignmentStatus === "failed") && (
          <div className="study-error-card" role="alert">
            {quizError && <p>{quizError}</p>}
            {assignmentStatus === "failed" && <p>Could not load your classroom assignments.</p>}
            {progressFailed && <p>Could not load your study progress.</p>}
            <button type="button" className="btn btn-secondary" onClick={retryFailedReads}>Retry</button>
          </div>
        )}
        {!loading && !quizError && (
          <p className="study-filter-results" aria-live="polite">
            {assigned.length ? `Showing ${filteredQuizzes.length} study set${filteredQuizzes.length === 1 ? "" : "s"}` : formatCatalogCount(catalog.length, totalCount, "study set")}
          </p>
        )}

        {/* Stats collapsed when user is actively filtering */}
        {!isFiltering && !userId && (
          <div className="card study-login-hint">
            <span>Sign in to save study progress and earn XP across sessions.</span>
            <Link href={buildLoginHref("/study")} className="btn btn-primary btn-compact">Sign in</Link>
          </div>
        )}

        {!isFiltering && <XpGuideBox />}

        {!isFiltering && userId && personalReady && (
          <StudyStatsDashboard
            totalXp={totalXp}
            streak={streak}
            longestStreak={longestStreak}
            studiedCount={progress.length}
            avgMastery={avgMastery}
            accuracyRate={accuracyRate}
            totalSessionXp={totalSessionXp}
            progress={progress}
            sessions={sessions}
          />
        )}

        {studiedQuizzes.length > 0 && (
          <>
            <h2 className="study-section-title">Continue Studying</h2>
            <div className="study-card-grid">
              {studiedQuizzes.map((quiz) => (
                <ContinueStudyQuizCard
                  key={quiz.id}
                  quiz={quiz}
                  progress={progressByQuizId.get(quiz.id)}
                />
              ))}
            </div>
          </>
        )}

        {assignedQuizzes.length > 0 && (
          <>
            <h2 className="study-section-title">Assigned to You</h2>
            <div className="study-card-grid">
              {assignedQuizzes.map((quiz) => <AvailableStudyQuizCard key={quiz.id} quiz={quiz} />)}
            </div>
          </>
        )}

        {recommendedQuizzes.length > 0 && (
          <>
            <h2 className="study-section-title">Recommended for You</h2>
            <div className="study-card-grid">
              {recommendedQuizzes.map((quiz) => <AvailableStudyQuizCard key={quiz.id} quiz={quiz} />)}
            </div>
          </>
        )}

        {!loading && !quizError && assignmentStatus === "ready" && !hasMore && !filteredQuizzes.length && (
          <div className="card study-empty-card">
            <h2 className="font-display study-empty-title">{isFiltering ? "No matching study sets" : "No study sets available"}</h2>
            {isFiltering ? (
              <button type="button" className="btn btn-secondary" onClick={() => { setSearch(""); setActiveCategory("All"); }}>Clear filters</button>
            ) : (
              <div className="study-empty-actions">
                <Link href="/explore" className="btn btn-secondary">Browse Public Quizzes</Link>
                <Link href="/create" className="btn btn-primary">Create Quiz</Link>
              </div>
            )}
          </div>
        )}
        {availableQuizzes.length > 0 && <h2 className="study-section-title">Browse Study Sets</h2>}
        {availableQuizzes.length > 0 && (
          <div className="study-card-grid">
            {availableQuizzes.map((quiz) => (
              <AvailableStudyQuizCard key={quiz.id} quiz={quiz} />
            ))}
          </div>
        )}
        {hasMore && !quizError && !loading && (
          <div className="study-load-more">
            <button className="btn btn-secondary" type="button" disabled={loadingMore} onClick={() => void loadCatalogPage(true)}>
              {loadingMore ? "Loading..." : "Load more study sets"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}