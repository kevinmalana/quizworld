import type { QuestionData } from "@/components/builder/QuestionCard";

export const ENRICH_BATCH_SIZE = 20;

export type QuestionEnrichment = {
  explanation: string;
  difficulty: string;
  confidence: string;
};

const DIFFICULTY_HINTS: Record<string, { timeLimit: number; points: number }> = {
  easy: { timeLimit: 30, points: 500 },
  medium: { timeLimit: 20, points: 1000 },
  hard: { timeLimit: 10, points: 2000 },
};

/**
 * Applies enrichments keyed by question ID so blank/skipped questions never
 * shift explanations or difficulty hints onto neighboring questions.
 */
export function applyQuestionEnrichments(
  questions: QuestionData[],
  enrichmentsById: ReadonlyMap<string, QuestionEnrichment>,
): QuestionData[] {
  return questions.map((question) => {
    const enrichment = enrichmentsById.get(question.id);
    if (!enrichment) return question;
    const hint = DIFFICULTY_HINTS[enrichment.difficulty] || DIFFICULTY_HINTS.medium;
    return {
      ...question,
      explanation: enrichment.explanation || question.explanation,
      // Only update time/points if they are still at defaults
      timeLimit: question.timeLimit === 20 ? hint.timeLimit : question.timeLimit,
      points: question.points === 1000 ? hint.points : question.points,
    };
  });
}

/**
 * Enriches non-blank builder questions in batches of up to 20 (matching
 * /api/ai-enrich's per-request limit) and returns enrichments keyed by ID.
 */
export async function fetchQuestionEnrichments(
  questions: QuestionData[],
  fetcher: typeof fetch = fetch,
): Promise<Map<string, QuestionEnrichment>> {
  const eligible = questions.filter((q) => q.text.trim().length > 0);
  const byId = new Map<string, QuestionEnrichment>();

  for (let start = 0; start < eligible.length; start += ENRICH_BATCH_SIZE) {
    const batch = eligible.slice(start, start + ENRICH_BATCH_SIZE);
    const res = await fetcher("/api/ai-enrich", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        questions: batch.map((q) => ({
          text: q.text,
          answers: q.answers.map((a) => ({ text: a.text, is_correct: a.isCorrect })),
        })),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      enrichments?: QuestionEnrichment[];
    };
    if (!res.ok) {
      throw new Error(data.error || "Enrichment failed");
    }
    const enrichments = Array.isArray(data.enrichments) ? data.enrichments : [];
    batch.forEach((question, index) => {
      const enrichment = enrichments[index];
      if (enrichment) byId.set(question.id, enrichment);
    });
  }

  return byId;
}
