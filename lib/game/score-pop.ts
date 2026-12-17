/**
 * Points to show in the "+N pts" pop after a reveal.
 * Phoenix is the only scorer: it scales each question's own point value by
 * answer speed, so the pop must echo `points_awarded` rather than estimate.
 * Returns null when there is nothing truthful to show.
 */
export function scorePopPoints(answer: { is_correct?: boolean | null; points_awarded?: unknown } | null | undefined): number | null {
  if (!answer || answer.is_correct !== true) return null;
  const points = answer.points_awarded;
  if (typeof points !== "number" || !Number.isFinite(points) || points <= 0) return null;
  return Math.round(points);
}
