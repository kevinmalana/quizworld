import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AIQuizDraft } from "@/lib/quiz-ai";
import { pickHostReport } from "@/lib/report-lookup";
import { hashPersonalAccessToken } from "@/lib/mcp/tokens";
import {
  computePiiFreeWeakSpots,
  type CreatedDraftResult,
  type McpBackend,
  type McpPrincipal,
  type QuizSummaryRow,
  type WeakSpotsAggregate,
} from "@/lib/mcp/server";

const SITE_ORIGIN = "https://www.quizworld.xyz";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_QUESTION_TEXT = 500;
const MAX_EXPLANATION_TEXT = 1000;
const MAX_ANSWER_TEXT = 250;

export function createServiceAdminClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, { auth: { persistSession: false } });
}

export async function authenticateMcpToken(
  admin: SupabaseClient,
  rawToken: string,
): Promise<McpPrincipal | null> {
  const hash = hashPersonalAccessToken(rawToken);
  const { data, error } = await admin
    .from("api_tokens")
    .select("id, user_id, scopes, expires_at, revoked_at")
    .eq("token_hash", hash)
    .maybeSingle();

  if (error || !data) return null;
  if (data.revoked_at) return null;
  if (data.expires_at && new Date(data.expires_at as string).getTime() <= Date.now()) {
    return null;
  }

  // Explicitly await last_used_at update (Supabase query builders are lazy thenables).
  try {
    await admin
      .from("api_tokens")
      .update({ last_used_at: new Date().toISOString() })
      .eq("id", data.id);
  } catch {
    // Best-effort audit timestamp; do not block valid auth.
  }

  return {
    tokenId: data.id as string,
    userId: data.user_id as string,
    scopes: Array.isArray(data.scopes) ? (data.scopes as string[]) : [],
  };
}

export async function checkMcpTokenRateLimit(
  admin: SupabaseClient,
  tokenId: string,
  limit = 30,
): Promise<{ allowed: boolean; retryAfterSeconds: number; unavailable?: boolean }> {
  const { data, error } = await admin.rpc("consume_mcp_request_quota", {
    p_token_id: tokenId,
    p_limit: limit,
  });

  if (error || !data || typeof (data as { allowed?: unknown }).allowed !== "boolean") {
    return { allowed: false, retryAfterSeconds: 60, unavailable: true };
  }

  const parsed = data as { allowed: boolean; retry_after_seconds?: number };
  return {
    allowed: parsed.allowed,
    retryAfterSeconds: typeof parsed.retry_after_seconds === "number" ? parsed.retry_after_seconds : 60,
  };
}

type BreakdownQuestion = {
  index?: number;
  text?: string;
  question_type?: string;
  scored?: boolean;
  responses?: Array<{ is_correct?: boolean | null }>;
};

type GameResultJoinRow = {
  host_id?: string | null;
  finished_at?: string | null;
  pin?: string;
  player_count?: number;
  results?: {
    question_breakdown?: BreakdownQuestion[];
  } | null;
  quiz?: { title?: string | null } | Array<{ title?: string | null }> | null;
};

export function createSupabaseMcpBackend(admin: SupabaseClient): McpBackend {
  return {
    async createPrivateQuizDraft(
      userId: string,
      draft: AIQuizDraft,
      category: string,
    ): Promise<CreatedDraftResult> {
      const { data: quiz, error: quizErr } = await admin
        .from("quizzes")
        .insert({
          title: draft.title.slice(0, 140),
          category: category.slice(0, 60),
          creator_id: userId,
          is_public: false,
          emoji: "🤖",
          color: "#6d4dea",
        })
        .select("id, title")
        .single();

      if (quizErr || !quiz) {
        throw new Error("Could not create private quiz draft.");
      }

      const quizId = quiz.id as string;

      try {
        // Batch-insert all questions in 1 query (instead of N+1 sequential inserts)
        const questionRows = draft.questions.map((q, i) => ({
          quiz_id: quizId,
          text: q.text.slice(0, MAX_QUESTION_TEXT),
          question_type: q.question_type,
          time_limit: q.time_limit,
          points: q.points,
          explanation: q.explanation ? q.explanation.slice(0, MAX_EXPLANATION_TEXT) : null,
          ai_metadata: {
            difficulty: q.difficulty,
            confidence: q.confidence,
            rationale: q.rationale,
            citations: q.citations,
          },
          order_index: i,
        }));

        const { data: insertedQuestions, error: qErr } = await admin
          .from("questions")
          .insert(questionRows)
          .select("id, order_index");

        if (qErr || !Array.isArray(insertedQuestions) || insertedQuestions.length !== draft.questions.length) {
          throw new Error("Could not save generated questions.");
        }

        const idByOrderIndex = new Map<number, string>();
        for (const row of insertedQuestions) {
          idByOrderIndex.set(Number(row.order_index), String(row.id));
        }

        const answerRows = draft.questions.flatMap((q, i) => {
          const questionId = idByOrderIndex.get(i);
          if (!questionId) throw new Error("Question order mapping failed.");
          return q.answers.map((a, idx) => ({
            question_id: questionId,
            text: a.text.slice(0, MAX_ANSWER_TEXT),
            is_correct: a.is_correct,
            order_index: idx,
          }));
        });

        const { error: aErr } = await admin.from("answers").insert(answerRows);
        if (aErr) {
          throw new Error("Could not save generated answers.");
        }
      } catch (err) {
        // Best-effort rollback so a mid-write error never leaves a broken orphan quiz.
        try {
          await admin.from("quizzes").delete().eq("id", quizId);
        } catch {
          // Ignore rollback failure; rethrow original write error.
        }
        throw err;
      }

      return {
        quizId,
        title: quiz.title as string,
        questionCount: draft.questions.length,
        isPublic: false,
        editUrl: `${SITE_ORIGIN}/create?quiz=${encodeURIComponent(quizId)}`,
        hostUrl: `${SITE_ORIGIN}/host?quiz=${encodeURIComponent(quizId)}`,
        studyUrl: `${SITE_ORIGIN}/study/${encodeURIComponent(quizId)}`,
      };
    },

    async listUserQuizzes(userId: string): Promise<QuizSummaryRow[]> {
      const { data, error } = await admin
        .from("quizzes")
        .select("id, slug, title, category, is_public, questions(id)")
        .eq("creator_id", userId)
        .is("archived_at", null)
        .order("created_at", { ascending: false })
        .limit(50);

      if (error || !data) return [];
      return data.map((row) => ({
        id: row.id as string,
        slug: (row.slug as string | null) ?? null,
        title: row.title as string,
        category: (row.category as string | null) ?? null,
        is_public: Boolean(row.is_public),
        question_count: Array.isArray(row.questions) ? row.questions.length : 0,
      }));
    },

    async verifyQuizForHost(userId: string, quizId: string) {
      if (!UUID_RE.test(quizId)) return null;
      const { data, error } = await admin
        .from("quizzes")
        .select("id, title, creator_id, is_public, questions(id)")
        .eq("id", quizId)
        .is("archived_at", null)
        .maybeSingle();

      if (error || !data) return null;
      if (!data.is_public && data.creator_id !== userId) return null;
      return {
        id: data.id as string,
        title: data.title as string,
        questionCount: Array.isArray(data.questions) ? data.questions.length : 0,
      };
    },

    async getHostWeakSpots(userId: string, pin: string): Promise<WeakSpotsAggregate | null> {
      const { data, error } = await admin
        .from("game_results")
        .select("host_id, pin, player_count, results, finished_at, quiz:quizzes(title)")
        .eq("pin", pin.toUpperCase())
        .eq("host_id", userId)
        .order("finished_at", { ascending: false })
        .limit(10);

      if (error || !data) return null;
      const picked = pickHostReport(data as GameResultJoinRow[], userId);
      if (picked.kind !== "found") return null;

      const row = picked.row;
      const quizObj = Array.isArray(row.quiz) ? row.quiz[0] : row.quiz;
      const quizTitle = typeof quizObj?.title === "string" && quizObj.title.trim() ? quizObj.title.trim() : "QuizWorld";
      const breakdown = Array.isArray(row.results?.question_breakdown) ? row.results.question_breakdown : [];

      return computePiiFreeWeakSpots({
        pin: row.pin || pin.toUpperCase(),
        quizTitle,
        playerCount: typeof row.player_count === "number" ? row.player_count : 0,
        questionBreakdown: breakdown,
      });
    },
  };
}
