// app/solo/[id]/page.tsx — client-side solo play
// No Phoenix, no game session, no WebSockets. Pure local state.
// Questions + answers fetched from Supabase at load time.

"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase/client";
import { AnswerShape, answerShapeFor } from "@/components/game/AnswerShape";
import { CountdownRing } from "@/components/game/CountdownRing";
import { bestStreak, currentStreak } from "@/lib/game/countdown";

interface Answer {
  id: string;
  text: string;
  is_correct: boolean;
}

interface Question {
  id: string;
  text: string;
  question_type?: string | null;
  order_index?: number | null;
  answers: Answer[];
  time_limit?: number;
  points?: number;
}

function isPollQuestion(question: Question | undefined): boolean {
  if (!question) return false;
  return question.question_type === "poll" || !question.answers.some((a) => a.is_correct);
}

interface Quiz {
  id: string;
  title: string;
  category: string;
  emoji?: string;
  slug?: string | null;
  questions: Question[];
}

type Phase = "loading" | "ready" | "playing" | "reveal" | "done";
type Result = { correct: number; total: number; points: number; poll?: boolean };

export default function SoloPlayPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params?.id;

  const [phase, setPhase] = useState<Phase>("loading");
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [qIndex, setQIndex] = useState(0);
  const [score, setScore] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [correctId, setCorrectId] = useState<string | null>(null);
  const [timeLeft, setTimeLeft] = useState(20);
  const [results, setResults] = useState<Result[]>([]);
  const [error, setError] = useState("");
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const answeredRef = useRef(false);
  const nextRef = useRef<HTMLButtonElement>(null);

  // Fetch quiz data
  useEffect(() => {
    if (!id) return;
    (async () => {
      const { data, error: fetchErr } = await supabase
        .from("quizzes")
        .select("id, title, category, emoji, slug, questions(id, text, question_type, order_index, time_limit, points, answers(id, text, is_correct))")
        .eq("id", id)
        .is("archived_at", null)
        .single();

      if (fetchErr || !data) {
        setError("Quiz not found");
        setPhase("ready");
        return;
      }
      const loaded = data as unknown as Quiz;
      const sortedQuestions = [...(loaded.questions ?? [])].sort(
        (a, b) => (a.order_index ?? 0) - (b.order_index ?? 0)
      );
      setQuiz({ ...loaded, questions: sortedQuestions });
      setPhase("ready");
    })();
  }, [id]);

  const question = quiz?.questions[qIndex];

  // Timer
  const startTimer = useCallback((seconds: number) => {
    if (timerRef.current) clearInterval(timerRef.current);
    answeredRef.current = false;
    setTimeLeft(seconds);
    timerRef.current = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timerRef.current!);
          answeredRef.current = true;
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  }, []);

  useEffect(() => {
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, []);

  // Start playing
  const handleStart = () => {
    setPhase("playing");
    setQIndex(0);
    setScore(0);
    setResults([]);
    setPicked(null);
    setCorrectId(null);
    startTimer(quiz?.questions[0]?.time_limit || 20);
  };

  // Answer picked
  const handlePick = useCallback((answerId: string) => {
    if (!question || picked !== null || answeredRef.current) return;
    if (timerRef.current) clearInterval(timerRef.current);
    answeredRef.current = true;

    const poll = isPollQuestion(question);
    const correct = poll ? undefined : question.answers.find((a) => a.is_correct);
    setPicked(answerId);
    setCorrectId(correct?.id || null);

    if (poll) {
      setResults((r) => [...r, { correct: 0, total: 0, points: 0, poll: true }]);
    } else {
      const isCorrect = correct?.id === answerId;
      const pts = isCorrect ? (question.points || 1000) : 0;
      setScore((s) => s + pts);
      setResults((r) => [...r, { correct: isCorrect ? 1 : 0, total: 1, points: pts }]);
    }

    setPhase("reveal");
  }, [question, picked]);

  // Time ran out
  useEffect(() => {
    if (phase === "playing" && timeLeft === 0 && picked === null && question) {
      const poll = isPollQuestion(question);
      const correct = poll ? undefined : question.answers.find((a) => a.is_correct);
      setCorrectId(correct?.id || null);
      setResults((r) => [...r, poll ? { correct: 0, total: 0, points: 0, poll: true } : { correct: 0, total: 1, points: 0 }]);
      setPhase("reveal");
    }
  }, [timeLeft, phase, picked, question]);

  // Next question / finish
  const handleNext = useCallback(() => {
    if (qIndex + 1 >= (quiz?.questions.length || 0)) {
      setPhase("done");
      // Increment play count
      if (quiz) supabase.rpc("increment_quiz_plays", { quiz_id: quiz.id }).then(() => {});
      return;
    }
    setPicked(null);
    setCorrectId(null);
    setQIndex((i) => i + 1);
    setPhase("playing");
    const nextQ = quiz?.questions[qIndex + 1];
    startTimer(nextQ?.time_limit || 20);
  }, [qIndex, quiz, startTimer]);

  // Keyboard: 1–4 pick an answer; Enter moves on after the reveal.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (phase === "playing" && question && /^[1-9]$/.test(event.key)) {
        const answer = question.answers[Number(event.key) - 1];
        if (answer) { event.preventDefault(); handlePick(answer.id); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, question, handlePick]);

  // Move focus to "Next" after a reveal so keyboard users can continue.
  useEffect(() => { if (phase === "reveal") nextRef.current?.focus({ preventScroll: true }); }, [phase]);

  // Loading
  if (phase === "loading") {
    return (
      <div className="solo-stage solo-stage--center play-focus" aria-busy="true">
        <div className="spinner" />
        <p className="solo-muted">Loading quiz…</p>
      </div>
    );
  }

  // Error / not found
  if (error) {
    return (
      <div className="solo-stage solo-stage--center play-focus">
        <h1 className="solo-title">Quiz not found</h1>
        <p className="solo-muted">It may be private or no longer available.</p>
        <button className="btn btn-primary" onClick={() => router.push("/explore")}>Back to Explore</button>
      </div>
    );
  }

  if (!quiz || quiz.questions.length === 0) {
    return (
      <div className="solo-stage solo-stage--center play-focus">
        <h1 className="solo-title">{quiz?.title || "Empty quiz"}</h1>
        <p className="solo-muted">This quiz has no questions yet.</p>
        <button className="btn btn-primary" onClick={() => router.push("/explore")}>Back to Explore</button>
      </div>
    );
  }

  const scoredResults = results.filter((r) => !r.poll);
  const totalCorrect = scoredResults.filter((r) => r.correct).length;
  const totalQ = quiz.questions.length;
  const scoredTotal = quiz.questions.filter((q) => !isPollQuestion(q)).length;
  const streak = currentStreak(scoredResults);
  const lastResult = results[results.length - 1];
  const currentIsPoll = isPollQuestion(question);
  const timeLimit = question?.time_limit || 20;
  const accuracy = scoredTotal > 0 ? Math.round((totalCorrect / scoredTotal) * 100) : 0;
  const approxMinutes = Math.max(1, Math.round(quiz.questions.reduce((sum, q) => sum + (q.time_limit || 20), 0) / 60));

  const progress = (
    <ol className="solo-steps" aria-label={`Question ${qIndex + 1} of ${totalQ}`}>
      {quiz.questions.map((q, i) => {
        const r = results[i];
        const state = r ? (r.poll ? "" : r.correct ? "is-right" : "is-wrong") : i === qIndex && phase !== "done" ? "is-current" : "";
        return <li key={q.id} className={state} />;
      })}
    </ol>
  );

  return (
    <div className="solo-stage play-focus">
      {/* Ready screen */}
      {phase === "ready" && (
        <section className="solo-card solo-ready">
          <div className="solo-ready-emoji" aria-hidden="true">{quiz.emoji || "🧠"}</div>
          <p className="solo-kicker">Solo practice</p>
          <h1 className="solo-title">{quiz.title}</h1>
          <ul className="solo-chips">
            <li>{totalQ} questions</li>
            <li>About {approxMinutes} min</li>
            {quiz.category && <li>{quiz.category}</li>}
          </ul>
          <p className="solo-muted">Beat the clock on each question. Answer streaks are tracked. Tip: press 1–4 to answer.</p>
          <button className="btn btn-primary solo-start" onClick={handleStart}>Start Quiz</button>
          <button className="btn btn-ghost solo-back" onClick={() => router.back()}>Back</button>
        </section>
      )}

      {/* Playing + reveal share one layout so nothing jumps between them */}
      {(phase === "playing" || phase === "reveal") && question && (
        <section className="solo-play" data-phase={phase}>
          <header className="solo-top">
            <span className="solo-qcount">Q{qIndex + 1}<span> / {totalQ}</span></span>
            {progress}
            <span className="solo-score" aria-label={`Score ${score.toLocaleString()}`}>{score.toLocaleString()}</span>
          </header>

          <div key={question.id} className="solo-question">
            {phase === "playing"
              ? <CountdownRing timeLeft={timeLeft} total={timeLimit} className="solo-ring" />
              : currentIsPoll
                ? <span className="solo-verdict-badge" aria-hidden="true">{picked ? "✓" : "⏱"}</span>
                : <span className={`solo-verdict-badge ${picked && picked === correctId ? "is-right" : "is-wrong"}`} aria-hidden="true">
                    {picked && picked === correctId ? "✓" : picked ? "✕" : "⏱"}
                  </span>}
            <h2 className="solo-question-text">{question.text}</h2>
          </div>

          {phase === "reveal" && (
            <p className={`solo-verdict ${currentIsPoll ? "" : lastResult?.correct ? "is-right" : "is-wrong"}`} role="status">
              {currentIsPoll
                ? (picked ? "Poll vote recorded." : "Poll closed.")
                : lastResult?.correct
                  ? <>Correct! <strong>+{lastResult.points.toLocaleString()}</strong>{streak >= 2 && <span className="solo-streak">🔥 {streak} in a row</span>}</>
                  : picked ? "Not quite. The right answer is highlighted." : "Time’s up. Here’s the answer."}
            </p>
          )}

          <div className={`solo-answers${question.answers.length > 4 ? " is-many" : ""}`}>
            {question.answers.map((a, i) => {
              const isCorrect = phase === "reveal" && !currentIsPoll && a.id === correctId;
              const wasPicked = a.id === picked;
              const state = phase !== "reveal"
                ? ""
                : currentIsPoll
                  ? (wasPicked ? "" : " is-dim")
                  : isCorrect ? " is-correct" : wasPicked ? " is-wrong" : " is-dim";
              return (
                <button
                  key={a.id}
                  className={`solo-answer solo-answer-${i % 4}${state}`}
                  onClick={() => handlePick(a.id)}
                  disabled={phase !== "playing" || timeLeft === 0}
                  aria-pressed={wasPicked}
                  aria-keyshortcuts={i < 9 ? String(i + 1) : undefined}
                >
                  <span className="solo-answer-shape"><AnswerShape shape={answerShapeFor(i)} /></span>
                  <span className="solo-answer-text">{a.text}</span>
                  {isCorrect && <span className="solo-answer-mark" aria-label="Correct answer">✓</span>}
                  {phase === "reveal" && currentIsPoll && wasPicked && <span className="solo-answer-mark" aria-label="Your vote">✓</span>}
                  {phase === "reveal" && !currentIsPoll && wasPicked && !isCorrect && <span className="solo-answer-mark" aria-label="Your answer">✕</span>}
                </button>
              );
            })}
          </div>

          {phase === "reveal" && (
            <div className="solo-next">
              <button ref={nextRef} className="btn btn-primary solo-next-btn" onClick={handleNext}>
                {qIndex + 1 >= totalQ ? "See Results" : "Next question"}
              </button>
            </div>
          )}
        </section>
      )}

      {/* Done screen */}
      {phase === "done" && (
        <section className="solo-card solo-done">
          <p className="solo-kicker">{quiz.title}</p>
          <h1 className="solo-title">{scoredTotal === 0 ? "Round complete!" : totalCorrect === scoredTotal ? "Perfect round!" : accuracy >= 50 ? "Nice work!" : "Good practice!"}</h1>
          <div className="solo-accuracy" style={{ "--pct": accuracy } as React.CSSProperties} role="img" aria-label={`Accuracy ${accuracy}%`}>
            <svg viewBox="0 0 120 120" aria-hidden="true">
              <circle cx="60" cy="60" r="52" className="solo-accuracy-track" />
              <circle cx="60" cy="60" r="52" className="solo-accuracy-fill" pathLength={100} />
            </svg>
            <span><strong>{totalCorrect}</strong>/{scoredTotal}<small>correct</small></span>
          </div>
          <dl className="solo-stats">
            <div><dt>Score</dt><dd>{score.toLocaleString()}</dd></div>
            <div><dt>Accuracy</dt><dd>{accuracy}%</dd></div>
            <div><dt>Best streak</dt><dd>{bestStreak(scoredResults)}</dd></div>
          </dl>
          {progress}
          <div className="solo-done-actions">
            <button className="btn btn-primary" onClick={handleStart}>Play Again</button>
            <Link prefetch={false} className="btn btn-secondary" href={`/quiz/${quiz.slug || quiz.id}`}>Quiz Info</Link>
            <Link prefetch={false} className="btn btn-secondary" href="/explore">More Quizzes</Link>
          </div>
        </section>
      )}
    </div>
  );
}
