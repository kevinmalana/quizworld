/**
 * Single source of truth for how public play counters are described in UI.
 *
 * The `quizzes.plays` column is a community counter: it was seeded with
 * randomized values for the launch catalog (scripts/original-quizzes.mjs) and
 * is incremented anonymously by `increment_quiz_plays` without a verified
 * completion/attempt key. It must never be presented as a verified or audited
 * measure of completed usage. Public pages do not display it; the admin page
 * shows it alongside this description.
 */
export const PLAY_COUNTER_PROVENANCE =
  "Community play counter: includes seeded launch-catalog values and anonymous increments; not a verified completion count.";

/** Tooltip for the default order. It is called Featured, not Most Played,
 * because the underlying counter was seeded and is not a measure of popularity. */
export const FEATURED_SORT_HINT =
  "Our default order. It is based partly on seeded launch values, not on verified popularity.";
