import { countdownFraction } from "@/lib/game/countdown";

/* A ring that drains as time runs out. The number stays readable text. */
export function CountdownRing({ timeLeft, total, className = "" }: { timeLeft: number; total: number; className?: string }) {
  const fraction = countdownFraction(timeLeft, total);
  const critical = timeLeft <= 5;
  return (
    <span
      className={`countdown-ring${critical ? " is-critical" : ""}${className ? ` ${className}` : ""}`}
      role="timer"
      aria-label={`${Math.max(0, timeLeft)} seconds left`}
    >
      <svg viewBox="0 0 44 44" aria-hidden="true">
        <circle cx="22" cy="22" r="19" className="countdown-ring-track" />
        <circle cx="22" cy="22" r="19" className="countdown-ring-fill" pathLength={100} style={{ strokeDashoffset: 100 - fraction * 100 }} />
      </svg>
      <span className="countdown-ring-value" aria-hidden="true">{Math.max(0, timeLeft)}</span>
    </span>
  );
}
