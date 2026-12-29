"use client";

import { AnswerShape } from "@/components/game/AnswerShape";
import Link from "next/link";
import { prepareHostLogin } from "@/lib/auth/redirects";
import { Suspense, useEffect, useLayoutEffect, useState, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { useAuth } from "@/components/supabase-provider";
import { HostIcon } from "@/components/shared/host-icon";
import { HostPlayOption } from "@/components/host/HostPlayOption";
import { HostBotPolicyOption, type HostRoomPolicy } from "@/components/host/HostBotPolicyOption";
import { HostSelectedQuiz } from "@/components/host/HostSelectedQuiz";
import { CATEGORY_EMOJIS } from "@/lib/shared";
import { fetchCatalogPage, normalizeCatalogSearch, mergeCatalogPage, CATALOG_QUIZ_SELECT, type CatalogCursor, type CatalogRow } from "@/lib/catalog-discovery";
import { launchHostedSession } from "@/lib/game-engine/host-launch";
import { hasGameErrorReason } from "@/lib/game/command-errors";
import {
  isPhoenixGameEngine,
  legacySupabaseGameEngine,
  liveGameEngineMisconfigured,
} from "@/lib/game-engine/config";

// ─── Game modes ──────────────────────────────────────────────────────────────

type GameMode = {
  id: string;
  label: string;
  icon: string;
  desc: string;
  available: boolean;
  badge?: string;
};

const GAME_MODES: GameMode[] = [
  {
    id: "classic",
    label: "Classic",
    icon: "🏆",
    desc: "Everyone answers at the same time. Points awarded for speed and accuracy. A winner is crowned at the end.",
    available: true,
  },
  {
    id: "survival",
    label: "Survival",
    icon: "💀",
    desc: "One wrong answer and you're out. Last player standing wins. High stakes, high drama.",
    available: true,
  },
  {
    id: "team",
    label: "Team Battle",
    icon: "👥",
    desc: "Players are auto-split into balanced teams. Teams compete collectively. Great for classrooms.",
    available: true,
  },
  // Unshipped modes stay out of the picker: a disabled "Coming Soon" card
  // reads as a broken button. Self-paced practice lives in Solo and Study.
];

// ─── Types ────────────────────────────────────────────────────────────────────

type QuizSummary = {
  id: string;
  title: string;
  emoji: string | null;
  color: string | null;
  category: string;
  question_count: number;
  plays: number;
  is_mine: boolean;
};

// ─── Quiz selection card ──────────────────────────────────────────────────────

function QuizCard({
  quiz,
  selected,
  onClick,
}: {
  quiz: QuizSummary;
  selected: boolean;
  onClick: () => void;
}) {
  const emoji = quiz.emoji || CATEGORY_EMOJIS[quiz.category] || "📝";
  return (
    <button
      onClick={onClick}
      className={`host-quiz-card${selected ? " host-quiz-card--selected" : ""}`}
    >
      <div className="host-quiz-card__emoji" style={{ background: `${quiz.color || "#7c3aed"}15` }}>
        {emoji}
      </div>
      <div className="host-quiz-card__info">
        <div className="host-quiz-card__title">{quiz.title}</div>
        <div className="host-quiz-card__meta">
          <span>{quiz.question_count} questions</span>
          {quiz.plays > 0 && <span>▶️ {quiz.plays} plays</span>}
          {quiz.is_mine && <span className="host-quiz-card__mine">✏️ Mine</span>}
        </div>
      </div>
      {selected && <span className="host-quiz-card__check">✓</span>}
    </button>
  );
}

// ─── Main content ─────────────────────────────────────────────────────────────

function HostPageContent() {
  const { user, loading } = useAuth();
  const searchParams = useSearchParams();
  const preSelectedId = searchParams.get("quiz");
  const requestedMode = searchParams.get("mode")?.toLowerCase() ?? null;
  const explicitMode = requestedMode === "classic" || requestedMode === "survival" || requestedMode === "team" ? requestedMode : null;
  if (loading) return <div className="container report-status">Loading...</div>;
  return <HostSetup key={`${user?.id ?? "guest"}:${preSelectedId ?? ""}`} user={user} preSelectedId={preSelectedId} requestedMode={explicitMode} />;
}

function HostSetup({ user, preSelectedId, requestedMode }: { user: ReturnType<typeof useAuth>["user"]; preSelectedId: string | null; requestedMode: "classic" | "survival" | "team" | null }) {
  const router = useRouter();
  const recentKey = `qw_recent_hosted:${user?.id}`;
  const [recentQuizIds] = useState<string[]>(() => {
    if (!user || typeof window === "undefined") return [];
    try {
      const recent = JSON.parse(localStorage.getItem(recentKey) || "[]");
      return Array.isArray(recent) ? recent.filter(id => typeof id === "string").slice(0, 5) : [];
    } catch { return []; }
  });
  const active = useRef(true);
  const launchingRef = useRef(false);
  const [selectedId, setSelectedId] = useState<string | null>(preSelectedId);
  const [search, setSearch] = useState("");
  const [launching, setLaunching] = useState(false);
  const [launchSeconds, setLaunchSeconds] = useState(0);

  // Tick a counter while launching so the splash can show progress messages
  useEffect(() => {
    if (!launching) { setLaunchSeconds(0); return; }
    const t = setInterval(() => setLaunchSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [launching]);
  const [error, setError] = useState("");
  const [section, setSection] = useState<"mine" | "recent" | "public">("mine");
  const [gameMode, setGameMode] = useState<string>(requestedMode ?? "classic");
  useEffect(() => {
    if (requestedMode) setGameMode(requestedMode);
  }, [requestedMode]);
  const [playAsHost, setPlayAsHost] = useState(false);
  const [hostPlayerName, setHostPlayerName] = useState("");
  const [hostPlayerAvatar, setHostPlayerAvatar] = useState("🎮");
  const [roomPolicy, setRoomPolicy] = useState<HostRoomPolicy>("no_bots");

  const [catalogRows, setCatalogRows] = useState<QuizSummary[]>([]);
  const [selectedSummary, setSelectedSummary] = useState<QuizSummary | null>(null);
  const [catalogError, setCatalogError] = useState("");
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [cursor, setCursor] = useState<CatalogCursor | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [retry, setRetry] = useState(0);
  const [page, setPage] = useState(0);
  const requestEpoch = useRef(0);
  const normalizedSearch = normalizeCatalogSearch(search);
  const summary = (q: CatalogRow): QuizSummary => ({ ...q, question_count: q.questions?.length ?? 0, is_mine: q.creator_id === user?.id });

  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  useEffect(() => {
    if (!user || !preSelectedId) return;
    let cancelled = false;
    void (async () => {
      try {
        const { data, error } = await supabase.from("quizzes").select(CATALOG_QUIZ_SELECT).eq("id", preSelectedId).is("archived_at", null).single();
        if (cancelled) return;
        if (error || !data) throw new Error("Could not load your selected quiz.");
        setSelectedSummary(current => current ?? summary(data as unknown as CatalogRow));
      } catch { if (!cancelled) setCatalogError("Could not load your selected quiz. Retry to try again."); }
    })();
    return () => { cancelled = true; };
  }, [user?.id, preSelectedId, retry]);

  useEffect(() => {
    if (!user) return;
    const epoch = ++requestEpoch.current;
    setCatalogLoading(true);
    setCatalogError("");
    void (async () => {
      try {
        if (section === "recent") {
          const { data, error } = recentQuizIds.length ? await supabase.from("quizzes").select(CATALOG_QUIZ_SELECT).in("id", recentQuizIds).is("archived_at", null) : { data: [], error: null };
          if (error) throw error;
          if (epoch !== requestEpoch.current) return;
          setCatalogRows((data as unknown as CatalogRow[]).map(summary));
          setHasMore(false);
        } else {
          const result = await fetchCatalogPage(supabase, {
            search: section === "public" ? normalizedSearch : "",
            creatorId: section === "mine" ? user.id : undefined,
            cursor: page > 0 ? cursor : null, loadedCount: page > 0 ? catalogRows.length : 0,
          });
          if (epoch !== requestEpoch.current) return;
          const rows = result.quizzes.map(summary);
          setCatalogRows(current => page > 0 ? mergeCatalogPage(current, rows) : rows);
          setCursor(result.nextCursor);
          setHasMore(result.hasMore);
        }
      } catch {
        if (epoch === requestEpoch.current) setCatalogError("Could not load quizzes. Your selection and search are unchanged.");
      } finally {
        if (epoch === requestEpoch.current) setCatalogLoading(false);
      }
    })();
    return () => { ++requestEpoch.current; };
    // Cursor and loaded rows are the last successful page, retained for retry.
  }, [user?.id, section, normalizedSearch, page, retry, recentQuizIds]);

  function changeSection(next: "mine" | "recent" | "public") {
    if (next === section) return;
    setSection(next); setPage(0); setCatalogRows([]); setCursor(null);
  }
  const activeList = catalogRows;
  const selectedQuiz = selectedId ? selectedSummary : null;
  const emptyQuiz = selectedQuiz?.question_count === 0;

  async function handleLaunch() {
    if (!user || !selectedId || !selectedQuiz || emptyQuiz || launchingRef.current) return;
    launchingRef.current = true;
    const playerName = hostPlayerName.trim() || user.user_metadata?.full_name || user.email?.split("@")[0] || "Host";
    setLaunching(true);
    setLaunchSeconds(0);
    setError("");

    try {
      // Phoenix authenticates the host and loads the authoritative quiz by ID.
      if (isPhoenixGameEngine) {
        const { data: { session: authSession } } = await supabase.auth.getSession();
        if (!active.current) return;
        if (!authSession?.access_token || authSession.user.id !== user.id) throw new Error("Sign in again before hosting.");

        const pin = await launchHostedSession({
          payload: {
            quiz_id: selectedId,
            game_mode: gameMode,
            room_policy: roomPolicy,
            ...(playAsHost ? { host_player: { nickname: playerName.trim(), avatar: hostPlayerAvatar } } : {}),
          },
          authToken: authSession.access_token,
          hostId: user.id,
          playAsHost,
          isCurrent: () => active.current,
        });
        if (!active.current) return;
        try {
          const updated = [selectedId, ...recentQuizIds.filter(id => id !== selectedId)].slice(0, 5);
          localStorage.setItem(recentKey, JSON.stringify(updated));
        } catch { /* Recent history is optional. */ }
        router.push(`/game/${pin}`);
        return;
      } else {
        throw new Error("Legacy Supabase game sessions are no longer supported from this host flow.");
      }
    } catch (err) {
      if (!active.current) return;
      launchingRef.current = false;
      setLaunching(false);
      const raw = err instanceof Error ? err.message : "";
      // Treat network/transport errors and unrecognised Phoenix strings as a generic
      // outage message; show the backend's clean message only when it looks safe.
      const isNetworkError =
        /failed to fetch|networkerror|load failed|timed out|timeout/i.test(raw);
      if (hasGameErrorReason(err, "timeout", "unavailable") || isNetworkError || raw.length === 0) {
        setError("We couldn’t confirm whether your lobby opened. Check your connection before trying again. A new attempt may create a second lobby.");
      } else {
        setError(raw);
      }
    }
  }

  // ── Guard states ─────────────────────────────────────────────────────────

  // ── Launch splash overlay ────────────────────────────────────────────────
  if (launching) {
    const msg = "Opening your live lobby…";
    const isSlow = launchSeconds >= 6;
    return (
      <div style={{
        position: "fixed", inset: 0, zIndex: 9999,
        background: "var(--bg)",
        display: "flex", flexDirection: "column",
        alignItems: "center", justifyContent: "center", gap: "1.5rem",
        padding: "2rem",
      }}>
        {/* Spinner */}
        <div style={{
          width: 72, height: 72, borderRadius: "50%",
          border: "5px solid var(--line)",
          borderTopColor: "var(--accent)",
          animation: "spin 0.9s linear infinite",
        }} />
        <style>{"@keyframes spin { to { transform: rotate(360deg); } }"}</style>
        <div role="status" style={{ textAlign: "center", maxWidth: 320 }}>
          <p style={{ fontWeight: 700, fontSize: "1.125rem", color: "var(--ink)", marginBottom: "0.5rem" }}>
            {msg}
          </p>
          {isSlow && (
            <p style={{ fontSize: "0.875rem", color: "var(--muted)", lineHeight: 1.5 }}>
              The game server may be waking up. Keep this page open for up to a minute while we wait for your PIN. You’ll choose when to start the game.
            </p>
          )}
        </div>

      </div>
    );
  }

  if (liveGameEngineMisconfigured || legacySupabaseGameEngine) {
    return (
      <div className="container game-status-panel">
        <div className="card game-status-card">
          <div className="game-status-icon">⚙️</div>
          <h1 className="font-display game-status-title">Live Games Unavailable</h1>
          <p className="game-status-text">The live game service isn&apos;t reachable right now. Please try again shortly.</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="host-entry">
        <div className="container host-entry-grid">
          <div>
            <h1 className="font-display">Host a Live Game</h1>
            <p className="host-entry-lede">Put the questions on your screen and let everyone answer on their phone. Hosting is free with an account.</p>
            {preSelectedId && <p className="entry-selection" role="status">Your quiz choice will follow you after sign-in.</p>}
            <div className="host-entry-actions">
              <button
                onClick={() => {
                  let storage: Storage | null = null;
                  try { storage = window.sessionStorage; } catch { storage = null; }
                  router.push(prepareHostLogin(storage, preSelectedId, requestedMode));
                }}
                className="btn btn-lg host-entry-primary"
              >Sign In to Host</button>
              <Link href="/explore" className="btn btn-lg host-entry-secondary">Browse Quizzes First</Link>
            </div>
            <p className="host-entry-note">New here? You can create your account on the next screen. To try a quiz without one, choose Play solo in the library.</p>
          </div>
          <ol className="host-entry-steps" aria-label="How hosting works">
            <li className="is-triangle"><AnswerShape shape="triangle" /><strong>Choose a quiz</strong><span>Use one from the library or one you made.</span></li>
            <li className="is-diamond"><AnswerShape shape="diamond" /><strong>Set the mode</strong><span>Play Classic, Survival or Team Battle. Run the show or join in.</span></li>
            <li className="is-circle"><AnswerShape shape="circle" /><strong>Share the PIN</strong><span>Players join in their browser and need no account.</span></li>
            <li className="is-square"><AnswerShape shape="square" /><strong>Press start</strong><span>Opening a lobby does not start the game.</span></li>
          </ol>
        </div>
      </div>
    );
  }

  // ── Main UI ──────────────────────────────────────────────────────────────

  return (
    <div className="container host-shell">
      <div className="host-header">
        <div>
          <h1 className="font-display host-title"><HostIcon size={24} /> Host a Game</h1>
          <p className="host-subtitle">Choose your quiz and mode. Launch opens a lobby — you decide when the first question starts.</p>
        </div>
        {selectedQuiz && (
          <button
            onClick={handleLaunch}
            disabled={launching || emptyQuiz}
            className="btn btn-primary btn-lg host-launch-btn--header"
          >
            {launching ? "Starting..." : `Launch lobby ${gameMode === "survival" ? "💀" : gameMode === "team" ? "👥" : "🚀"}`}
          </button>
        )}
      </div>

      <div className="host-workspace">
      <section className="host-setup" aria-label="Lobby setup">
      <HostSelectedQuiz quiz={selectedQuiz} gameMode={gameMode} onChange={() => setSelectedId(null)} />

      {emptyQuiz ? (
        <div className="error-message" role="alert">
          This quiz is empty. {selectedQuiz.is_mine ? "Add at least one question or choose another quiz." : "Choose a quiz with at least one question."}
        </div>
      ) : error && <div className="error-message" role="alert">{error}</div>}

      {/* Game mode selector — top of page */}
      <div className="host-modes-section">
        <h2 className="host-modes-title">Choose the kind of game</h2>
        <div className="host-modes-grid">
          {GAME_MODES.map(mode => (
            <button
              key={mode.id}
              disabled={!mode.available}
              aria-pressed={gameMode === mode.id}
              onClick={() => mode.available && setGameMode(mode.id)}
              className={`host-mode-btn${gameMode === mode.id && mode.available ? " host-mode-btn--selected" : ""}${!mode.available ? " host-mode-btn--locked" : ""}`}
            >
              <div className="host-mode-btn__header">
                <span className="host-mode-btn__icon">{mode.icon}</span>
                <span className="host-mode-btn__label">{mode.label}</span>
                {mode.badge && <span className="host-mode-btn__badge">{mode.badge}</span>}
                {gameMode === mode.id && mode.available && <span className="host-mode-btn__check">✓</span>}
              </div>
              <p className="host-mode-btn__desc">{mode.desc}</p>
            </button>
          ))}
        </div>
      </div>

      <HostPlayOption
        enabled={playAsHost}
        name={hostPlayerName}
        avatar={hostPlayerAvatar}
        fallbackName={user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Host"}
        onEnabledChange={setPlayAsHost}
        onNameChange={setHostPlayerName}
        onAvatarChange={setHostPlayerAvatar}
      />
      <HostBotPolicyOption value={roomPolicy} onChange={setRoomPolicy} />

      </section>
      <section className="host-picker" aria-label="Choose a quiz">
      {/* Quiz picker */}
      <div className="social-tabs host-section-tabs">
        <button className={`social-tab${section === "mine" ? " is-active" : ""}`} onClick={() => changeSection("mine")}>
          ✏️ My Quizzes
        </button>
        {recentQuizIds.length > 0 && (
          <button className={`social-tab${section === "recent" ? " is-active" : ""}`} onClick={() => changeSection("recent")}>
            🕐 Recently Hosted ({recentQuizIds.length})
          </button>
        )}
        <button className={`social-tab${section === "public" ? " is-active" : ""}`} onClick={() => changeSection("public")}>
          🌐 Public Library
        </button>
      </div>

      {/* Search — only on public */}
      {section === "public" && (
        <div className="host-search-wrap">
          <input
            className="host-search-input"
            aria-label="Search public quizzes to host"
            placeholder="Search public quizzes..."
            value={search}
            onChange={e => { setSearch(e.target.value); if (normalizeCatalogSearch(e.target.value) !== normalizedSearch) { setPage(0); setCatalogRows([]); setCursor(null); } }}
          />
        </div>
      )}

      {/* Quiz list */}
      {catalogLoading && <p role="status">Loading quizzes…</p>}
      {catalogError && <div role="alert">{catalogError} <button className="btn btn-secondary" disabled={catalogLoading} onClick={() => setRetry(n => n + 1)}>Retry</button></div>}
      {!catalogLoading && !catalogError && activeList.length === 0 ? (
        <div className="host-empty">
          {section === "mine" ? (
            <>
              <div className="host-empty-title">You haven&apos;t created any quizzes yet</div>
              <Link href="/create" className="btn btn-primary">Create Your First Quiz</Link>
            </>
          ) : section === "recent" ? (
            <div className="host-empty-title">No recently hosted quizzes</div>
          ) : (
            <div className="host-empty-title">No quizzes match &quot;{search}&quot;</div>
          )}
        </div>
      ) : (
        <div className="host-quiz-list">
          {activeList.map(quiz => (
            <QuizCard
              key={quiz.id}
              quiz={quiz}
              selected={selectedId === quiz.id}
              onClick={() => { setError(""); setSelectedId(quiz.id); setSelectedSummary(quiz); }}
            />
          ))}
        </div>
      )}

      {hasMore && !catalogError && <button className="btn btn-secondary" disabled={catalogLoading} onClick={() => setPage(n => n + 1)}>Load more quizzes</button>}
      </section>
      </div>
      {/* Launch button — bottom sticky on mobile */}
      {selectedQuiz && (
        <div className="host-launch-bar">
          <button
            onClick={handleLaunch}
            disabled={launching || emptyQuiz}
            className="btn btn-primary btn-lg btn-full"
          >
            {launching ? "Opening lobby..." : `Launch lobby ${gameMode === "survival" ? "💀" : gameMode === "team" ? "👥" : "🚀"}`}
          </button>
          {launching && <p className="host-launch-hint">Setting up live lobby...</p>}
        </div>
      )}
    </div>
  );
}

export default function HostPage() {
  return (
    <Suspense fallback={<div className="container report-status">Loading...</div>}>
      <HostPageContent />
    </Suspense>
  );
}