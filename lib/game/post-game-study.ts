import type { QuestionHistoryEntry } from "@/lib/game/session-normalizers";

export type MissedQuestionRecord = {
  questionId: string;
  text: string;
  chosenText: string | null;
  correctText: string | null;
  explanation?: string | null;
};

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const STORAGE_PREFIX = "qw_game_misses_v1:";
const MAX_RECORDS = 100;

function storageKey(gameInstanceId: string): string {
  return `${STORAGE_PREFIX}${gameInstanceId}`;
}

export function readPlayerMissedQuestions(
  storage: StorageLike | null | undefined,
  gameInstanceId: string | null | undefined,
): MissedQuestionRecord[] {
  if (!storage || !gameInstanceId) return [];
  try {
    const raw = storage.getItem(storageKey(gameInstanceId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is MissedQuestionRecord =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as MissedQuestionRecord).questionId === "string" &&
        typeof (item as MissedQuestionRecord).text === "string",
    );
  } catch {
    return [];
  }
}

export function recordPlayerRoundOutcome(
  storage: StorageLike | null | undefined,
  gameInstanceId: string | null | undefined,
  outcome: MissedQuestionRecord & { isCorrect: boolean },
): MissedQuestionRecord[] {
  const existing = readPlayerMissedQuestions(storage, gameInstanceId);
  const filtered = existing.filter((item) => item.questionId !== outcome.questionId);
  const next = outcome.isCorrect
    ? filtered
    : [
        ...filtered,
        {
          questionId: outcome.questionId,
          text: outcome.text,
          chosenText: outcome.chosenText,
          correctText: outcome.correctText,
          explanation: outcome.explanation ?? null,
        },
      ].slice(-MAX_RECORDS);

  if (storage && gameInstanceId) {
    try {
      storage.setItem(storageKey(gameInstanceId), JSON.stringify(next));
    } catch {
      // Storage may be denied; keep returning computed list for in-memory UI.
    }
  }
  return next;
}

/**
 * Generates a strictly PII-free Socratic tutor prompt from a player's missed
 * questions so they can paste it into ChatGPT, Claude, Gemini, or any local AI.
 * Never includes nicknames, player IDs, PINs, or other participants' data.
 */
export function buildBlindSpotsAiPrompt(
  quizTitle: string | null | undefined,
  misses: readonly MissedQuestionRecord[],
): string {
  if (misses.length === 0) return "";
  const safeTitle = (quizTitle?.trim() || "a QuizWorld session").slice(0, 120);
  const items = misses.slice(0, 20).map((m, idx) => {
    const parts = [
      `${idx + 1}. Question: ${m.text}`,
      m.chosenText ? `   My answer: ${m.chosenText}` : "   My answer: (no answer / timed out)",
      m.correctText ? `   Correct answer: ${m.correctText}` : "",
      m.explanation ? `   Explanation: ${m.explanation}` : "",
    ].filter(Boolean);
    return parts.join("\n");
  });

  return [
    `I just finished "${safeTitle}" on QuizWorld and missed ${misses.length} question${misses.length === 1 ? "" : "s"}.`,
    "Act as a concise Socratic tutor: for each miss below, explain the underlying concept, point out why my answer was a trap, and then ask me 1 quick check-for-understanding question.",
    "",
    ...items,
  ].join("\n");
}

/**
 * Builds a strictly zero-PII host stage highlight card from aggregate round
 * history (no player nicknames, IDs, or avatars).
 */
export function buildStageHighlightShareText(params: {
  quizTitle?: string | null;
  quizUrl?: string | null;
  gameMode?: string;
  questionHistory: readonly QuestionHistoryEntry[];
  playerCount: number;
}): string | null {
  const scoredRounds = params.questionHistory.filter((q) => {
    const type = (q as { question_type?: string }).question_type;
    return type !== "poll" && Array.isArray(q.responses) && q.responses.length > 0;
  });
  if (scoredRounds.length === 0) return null;

  let hardest: { index: number; missPct: number; text: string } | null = null;
  for (const round of scoredRounds) {
    const responses = round.responses ?? [];
    const total = responses.length;
    if (total === 0) continue;
    const missed = responses.filter((r) => !r.is_correct).length;
    const missPct = Math.round((missed / total) * 100);
    if (!hardest || missPct > hardest.missPct) {
      hardest = { index: round.index + 1, missPct, text: round.text };
    }
  }
  if (!hardest) return null;

  const title = params.quizTitle?.trim() || "QuizWorld";
  const roomLabel = params.playerCount > 1 ? `${params.playerCount} players` : "our room";
  const url = params.quizUrl?.trim() || "https://www.quizworld.xyz";
  const snippet = hardest.text.length > 90 ? `${hardest.text.slice(0, 87)}…` : hardest.text;

  if (hardest.missPct >= 50) {
    return `🔥 ${hardest.missPct}% of ${roomLabel} fell for the trap on Q${hardest.index} in "${title}": "${snippet}"\nCan your team beat it? ${url}`;
  }
  return `🏆 ${roomLabel} crushed "${title}" on QuizWorld (${scoredRounds.length} rounds, hardest question Q${hardest.index}: ${100 - hardest.missPct}% accuracy)!\nPlay live: ${url}`;
}
