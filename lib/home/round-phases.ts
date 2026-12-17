export const ROUND_PHASES = [
  { id: "join", label: "1. Gather", title: "One room. Every screen.", description: "Share the PIN. Everyone joins on their own device." },
  { id: "play", label: "2. Play", title: "A question for everyone.", description: "Choose an answer on your device. Your host controls the pace." },
  { id: "reveal", label: "3. Reveal", title: "The moment of truth.", description: "See the answer. See where you stand." },
] as const;

export type RoundPhaseId = (typeof ROUND_PHASES)[number]["id"];

/** The example round loops seamlessly: reveal hands back to gather. */
export function nextRoundPhase(phase: RoundPhaseId): RoundPhaseId {
  const index = ROUND_PHASES.findIndex((item) => item.id === phase);
  return ROUND_PHASES[(index + 1) % ROUND_PHASES.length].id;
}
