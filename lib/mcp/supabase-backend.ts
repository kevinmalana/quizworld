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

  // Best-effort touch last_used_at
  void admin.from("api_tokens").update({ last_used_at: new Date().toISOString() }).eq("id", data.id);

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

      for (let i = 0; i < draft.questions.length; i += 1) {
        const q = draft.questions[i];
        const { data: insertedQ, error: qErr } = await admin
          .from("questions")
          .insert({
            quiz_id: quizId,
            text: q.text,
            question_type: q.question_type,
            time_limit: q.time_limit,
            points: q.points,
            explanation: q.explanation || null,
            order_index: i,
          })
          .select("id")
          .single();

        if (qErr || !insertedQ) {
          throw new Error("Could not save generated questions.");
        }

        const answerRows = q.answers.map((a, idx) => ({
          question_id: insertedQ.id as string,
          text: a.text,
          is_correct: a.is_correct,
          order_index: idx,
        }));
        const { error: aErr } = await admin.from("answers").insert(answerRows);
        if (aErr) {
          throw new Error("Could not save generated answers.");
        }
      }

      return {
        quizId,
        title: quiz.title as string,
        questionCount: draft.questions.length,
        isPublic: false,
        editUrl: `${SITE_ORIGIN}/create?edit=${encodeURIComponent(quizId)}`,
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
        .select("host_id, pin, quiz_title, player_count, question_breakdown, finished_at")
        .eq("pin", pin.toUpperCase())
        .order("finished_at", { ascending: false })
        .limit(50);

      if (error || !data) return null;
      const picked = pickHostReport(
        data as Array<{
          host_id?: string | null;
          finished_at?: string | null;
          pin?: string;
          quiz_title?: string;
          player_count?: number;
          question_breakdown?: Array<{
            index?: number;
            text?: string;
            question_type?: string;
            responses?: Array<{ is_correct?: boolean | null }>;
          }>;
        }>,
        userId,
      );
      if (picked.kind !== "found") return null;

      const row = picked.row;
      return computePiiFreeWeakSpots({
        pin: row.pin || pin.toUpperCase(),
        quizTitle: row.quiz_title || "QuizWorld",
        playerCount: typeof row.player_count === "number" ? row.player_count : 0,
        questionBreakdown: Array.isArray(row.question_breakdown) ? row.question_breakdown : [],
      });
    },
  };
}
