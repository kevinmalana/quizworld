/** Share of the countdown left, clamped to 0..1. Unknown/invalid totals show a full ring. */
export function countdownFraction(timeLeft: number, total: number | null | undefined): number {
  if (!Number.isFinite(timeLeft)) return 0;
  if (!total || !Number.isFinite(total) || total <= 0) return timeLeft > 0 ? 1 : 0;
  return Math.min(1, Math.max(0, timeLeft / total));
}

/** Current run of consecutive correct answers, counting back from the latest. */
export function currentStreak(results: readonly { correct: number }[]): number {
  let streak = 0;
  for (let i = results.length - 1; i >= 0 && results[i].correct; i--) streak++;
  return streak;
}

/** Longest run of consecutive correct answers. */
export function bestStreak(results: readonly { correct: number }[]): number {
  let best = 0, run = 0;
  for (const r of results) { run = r.correct ? run + 1 : 0; best = Math.max(best, run); }
  return best;
}
