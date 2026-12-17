"use client";
import { useEffect, useRef, useState } from "react";
import { nextRoundPhase, ROUND_PHASES, type RoundPhaseId } from "@/lib/home/round-phases";

/*
 * An example round that plays itself: players gather, a question runs on a
 * countdown, then the answer is revealed and the leaderboard reshuffles.
 * Interactive explanation only. It never creates a room or claims live data,
 * which is why it is labelled "Example round" and uses obviously sample names.
 */

const ANSWERS = [
  { id: "a", shape: "triangle", label: "Mars", votes: 18 },
  { id: "b", shape: "diamond", label: "Saturn", votes: 64, correct: true },
  { id: "c", shape: "circle", label: "Venus", votes: 6 },
  { id: "d", shape: "square", label: "Earth", votes: 12 },
] as const;

const PLAYERS = ["Mia", "Leo", "Ava", "Sam", "Noor", "Kai"] as const;

/* Before the reveal Leo leads; Mia's fast correct answer moves her to first. */
const LEADERS = [
  { name: "Mia", before: 2, after: 1, gain: 950, total: "2,840" },
  { name: "Leo", before: 1, after: 2, gain: 0, total: "2,310" },
  { name: "Ava", before: 3, after: 3, gain: 880, total: "2,295" },
  { name: "Sam", before: 4, after: 4, gain: 0, total: "1,460" },
] as const;

const PHASE_MS = 4600;

export function AnswerShape({ shape }: { shape: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="answer-shape">
      {shape === "triangle" && <path d="M12 3 22 20H2Z" />}
      {shape === "diamond" && <path d="M12 2 22 12 12 22 2 12Z" />}
      {shape === "circle" && <circle cx="12" cy="12" r="9.5" />}
      {shape === "square" && <rect x="3" y="3" width="18" height="18" rx="2.5" />}
    </svg>
  );
}

export function RoundPreview() {
  const [phase, setPhase] = useState<RoundPhaseId>("join");
  const [playing, setPlaying] = useState(false);
  const [visible, setVisible] = useState(true);
  const rootRef = useRef<HTMLElement>(null);
  const current = ROUND_PHASES.find((item) => item.id === phase)!;

  // Autoplay only when motion is welcome; reduced-motion users get the
  // static, button-driven explainer.
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setPlaying(!media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  // Pause while scrolled away or in a background tab so the loop costs nothing.
  useEffect(() => {
    const node = rootRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting && !document.hidden));
    observer.observe(node);
    const onVisibility = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => { observer.disconnect(); document.removeEventListener("visibilitychange", onVisibility); };
  }, []);

  useEffect(() => {
    if (!playing || !visible) return;
    const timer = window.setTimeout(() => setPhase((value) => nextRoundPhase(value)), PHASE_MS);
    return () => window.clearTimeout(timer);
  }, [playing, visible, phase]);

  return (
    <section
      ref={rootRef}
      className="round-preview"
      data-phase={phase}
      data-playing={playing && visible ? "true" : "false"}
      aria-label="How a live round works"
    >
      <div className="round-preview-top">
        <p className="eyebrow"><span className="round-tag">Example round</span> How a live round works</p>
        <button
          type="button"
          className="round-toggle"
          aria-label={playing ? "Pause the example round" : "Play the example round"}
          onClick={() => setPlaying((value) => !value)}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            {playing ? <path d="M4 3h3v10H4zM9 3h3v10H9z" /> : <path d="M5 3l8 5-8 5z" />}
          </svg>
        </button>
      </div>

      <div className="round-screen" aria-hidden="true">
        {/* Gather: the lobby fills up. */}
        <div className="round-layer round-lobby">
          <p className="round-lobby-pin">Game PIN <strong>QW7K2D</strong></p>
          <p className="round-lobby-label">Waiting for players</p>
          <p className="round-lobby-count"><strong>{PLAYERS.length}</strong> joined</p>
          <ul className="round-players">
            {PLAYERS.map((name, index) => (
              <li key={name} style={{ "--i": index } as React.CSSProperties}>
                <span className={`round-avatar round-avatar-${index % 4}`}>{name[0]}</span>{name}
              </li>
            ))}
          </ul>
        </div>

        {/* Play + reveal: one question, four shapes, a countdown. */}
        <div className="round-layer round-question">
          <div className="round-question-head">
            <span className="round-qnum">Q3 of 10</span>
            <svg className="round-timer" viewBox="0 0 36 36">
              <circle cx="18" cy="18" r="15" className="round-timer-track" />
              <circle cx="18" cy="18" r="15" className="round-timer-fill" pathLength={100} />
            </svg>
          </div>
          <p className="round-question-text">Which planet has the most moons?</p>
          <ul className="round-answers">
            {ANSWERS.map((answer) => (
              <li key={answer.id} className={`round-answer round-answer-${answer.id}`} data-correct={"correct" in answer ? "true" : undefined}>
                <AnswerShape shape={answer.shape} />
                <span>{answer.label}</span>
                <i className="round-votes" style={{ "--votes": `${answer.votes}%` } as React.CSSProperties} />
                {"correct" in answer && (
                  <svg className="round-tick" viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
                )}
              </li>
            ))}
          </ul>
        </div>

        {/* Reveal: standings reshuffle after the answer lands. */}
        <div className="round-layer round-board">
          <div className="round-board-head">
            <p className="round-board-title">Leaderboard</p>
            <span className="round-board-answer">Answer: <AnswerShape shape="diamond" />Saturn</span>
          </div>
          <ol className="round-leaders">
            {LEADERS.map((row, index) => (
              <li
                key={row.name}
                className={row.after === 1 ? "is-leader" : undefined}
                style={{ "--before": row.before - 1, "--after": row.after - 1 } as React.CSSProperties}
              >
                <span className={`round-avatar round-avatar-${index % 4}`}>{row.name[0]}</span>
                <span className="round-leader-name">{row.name}</span>
                {row.gain > 0 && <span className="round-gain">+{row.gain}</span>}
                <span className="round-leader-total">{row.total}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <h2>{current.title}</h2>
      <p className="round-caption" role="status" aria-live={playing ? "off" : "polite"}>{current.description}</p>
      <div className="round-controls" role="group" aria-label="Explore the round">
        {ROUND_PHASES.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={phase === item.id}
            onClick={() => { setPlaying(false); setPhase(item.id); }}
          >
            {item.label}
            <span className="round-progress" aria-hidden="true" />
          </button>
        ))}
      </div>
      <noscript><p>Players join by PIN, answer questions on their devices, and see the reveal together.</p></noscript>
    </section>
  );
}
