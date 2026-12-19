import {
  detectDuplicateQuestions,
  findUngroundedQuestionIndices,
  validateAIQuizDraft,
  type AIQuizDraft,
} from "@/lib/quiz-ai";
import { hasMcpScope, type McpScope } from "@/lib/mcp/tokens";

export const MCP_PROTOCOL_VERSION = "2025-03-26";
export const WEAK_SPOTS_MIN_RESPONDENTS = 5;

export type McpPrincipal = {
  tokenId: string;
  userId: string;
  scopes: string[];
};

export type CreatedDraftResult = {
  quizId: string;
  title: string;
  questionCount: number;
  isPublic: false;
  editUrl: string;
  hostUrl: string;
  studyUrl: string;
};

export type QuizSummaryRow = {
  id: string;
  slug: string | null;
  title: string;
  category: string | null;
  is_public: boolean;
  question_count: number;
};

export type WeakSpotsAggregate =
  | {
      suppressed_for_privacy: true;
      reason: string;
      minimum_respondents: number;
    }
  | {
      suppressed_for_privacy: false;
      pin: string;
      quiz_title: string;
      respondent_count: number;
      average_accuracy_pct: number;
      hardest_questions: Array<{
        index: number;
        text: string;
        accuracy_pct: number;
        miss_pct: number;
        response_count: number;
      }>;
    };

export interface McpBackend {
  createPrivateQuizDraft(
    userId: string,
    draft: AIQuizDraft,
    category: string,
  ): Promise<CreatedDraftResult>;
  listUserQuizzes(userId: string): Promise<QuizSummaryRow[]>;
  verifyQuizForHost(userId: string, quizId: string): Promise<{ id: string; title: string; questionCount: number } | null>;
  getHostWeakSpots(userId: string, pin: string): Promise<WeakSpotsAggregate | null>;
}

export type JsonRpcRequest = {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
};

export type JsonRpcResponse = {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
};

const SITE_ORIGIN = "https://www.quizworld.xyz";

export const QUIZ_DRAFT_SCHEMA_RESOURCE = {
  uri: "quizworld://schemas/quiz-draft",
  name: "QuizWorld Quiz Draft JSON Schema",
  description: "Canonical JSON format accepted by create_quiz_from_source (standard quizzes and Hallucination Hunter rounds).",
  mimeType: "application/json",
};

export const MY_QUIZZES_RESOURCE = {
  uri: "quizworld://me/quizzes",
  name: "My QuizWorld Quizzes",
  description: "Your authored quizzes with IDs and direct edit/host/study links.",
  mimeType: "application/json",
};

export const MCP_TOOLS = [
  {
    name: "create_quiz_from_source",
    description:
      "Validate and save a structured QuizWorld quiz draft authored by your AI (zero QuizWorld AI quota used). Always saves as a private draft (is_public: false) until reviewed by the creator.",
    inputSchema: {
      type: "object",
      required: ["draft"],
      properties: {
        draft: {
          type: "object",
          required: ["title", "questions"],
          properties: {
            title: { type: "string" },
            summary: { type: "string" },
            category: { type: "string" },
            questions: {
              type: "array",
              minItems: 1,
              maxItems: 65,
              items: {
                type: "object",
                required: ["text", "answers"],
                properties: {
                  text: { type: "string" },
                  question_type: { type: "string", enum: ["multiple_choice", "true_false"] },
                  time_limit: { type: "number" },
                  points: { type: "number" },
                  difficulty: { type: "string", enum: ["easy", "medium", "hard"] },
                  explanation: { type: "string" },
                  answers: {
                    type: "array",
                    minItems: 2,
                    maxItems: 6,
                    items: {
                      type: "object",
                      required: ["text", "is_correct"],
                      properties: {
                        text: { type: "string" },
                        is_correct: { type: "boolean" },
                      },
                    },
                  },
                  citations: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        snippet: { type: "string" },
                        source_label: { type: "string" },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        source_text: {
          type: "string",
          description: "Optional original source material used to verify exact citation grounding.",
        },
        category: { type: "string" },
      },
    },
  },
  {
    name: "launch_live_room",
    description:
      "Verify a QuizWorld quiz and return a pre-filled 1-click host launch URL (/host?quiz=<id>&mode=<mode>) so the host can open a 6-digit PIN live room safely.",
    inputSchema: {
      type: "object",
      required: ["quiz_id"],
      properties: {
        quiz_id: { type: "string", description: "UUID of the quiz to host." },
        game_mode: { type: "string", enum: ["classic", "survival", "team"], default: "classic" },
      },
    },
  },
  {
    name: "get_class_weak_spots",
    description:
      "Return strictly PII-free aggregate question difficulty and miss rates for a finished hosted game PIN (suppressed when fewer than 5 respondents participated).",
    inputSchema: {
      type: "object",
      required: ["pin"],
      properties: {
        pin: { type: "string", description: "Game PIN of the host's finished session." },
      },
    },
  },
  {
    name: "list_my_quizzes",
    description: "List the authenticated creator's own non-archived quizzes.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
] as const;

function ok(id: string | number | null, result: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id, result };
}

function err(id: string | number | null, code: number, message: string): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function toolText(payload: unknown, isError = false) {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    ...(isError ? { isError: true } : {}),
  };
}

function requireScope(principal: McpPrincipal, scope: McpScope): string | null {
  return hasMcpScope(principal.scopes, scope)
    ? null
    : `This API token does not have the required "${scope}" scope.`;
}

export async function handleMcpRpcRequest(
  rpc: JsonRpcRequest,
  principal: McpPrincipal,
  backend: McpBackend,
): Promise<JsonRpcResponse> {
  if (!rpc || typeof rpc !== "object" || Array.isArray(rpc)) {
    return err(null, -32600, "Invalid JSON-RPC 2.0 request.");
  }
  if (
    rpc.id !== undefined &&
    rpc.id !== null &&
    typeof rpc.id !== "string" &&
    typeof rpc.id !== "number"
  ) {
    return err(null, -32600, "Invalid JSON-RPC 2.0 request id.");
  }
  const id = rpc.id ?? null;
  if (rpc.jsonrpc !== "2.0" || typeof rpc.method !== "string") {
    return err(id, -32600, "Invalid JSON-RPC 2.0 request.");
  }

  switch (rpc.method) {
    case "initialize":
      return ok(id, {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: { tools: {}, resources: {} },
        serverInfo: { name: "quizworld-mcp", version: "1.0.0" },
      });

    case "notifications/initialized":
    case "ping":
      return ok(id, {});

    case "tools/list":
      return ok(id, { tools: MCP_TOOLS });

    case "resources/list":
      return ok(id, { resources: [QUIZ_DRAFT_SCHEMA_RESOURCE, MY_QUIZZES_RESOURCE] });

    case "resources/read": {
      const uri = typeof rpc.params?.uri === "string" ? rpc.params.uri : "";
      if (uri === QUIZ_DRAFT_SCHEMA_RESOURCE.uri) {
        return ok(id, {
          contents: [
            {
              uri,
              mimeType: "application/json",
              text: JSON.stringify(MCP_TOOLS[0].inputSchema.properties.draft, null, 2),
            },
          ],
        });
      }
      if (uri === MY_QUIZZES_RESOURCE.uri) {
        const denied = requireScope(principal, "quizzes:read");
        if (denied) return err(id, -32003, denied);
        const rows = await backend.listUserQuizzes(principal.userId);
        const enriched = rows.map((q) => ({
          ...q,
          edit_url: `${SITE_ORIGIN}/create?quiz=${encodeURIComponent(q.id)}`,
          host_url: `${SITE_ORIGIN}/host?quiz=${encodeURIComponent(q.id)}`,
          study_url: `${SITE_ORIGIN}/study/${encodeURIComponent(q.slug || q.id)}`,
        }));
        return ok(id, {
          contents: [{ uri, mimeType: "application/json", text: JSON.stringify(enriched, null, 2) }],
        });
      }
      return err(id, -32602, `Unknown resource URI: ${uri}`);
    }

    case "tools/call": {
      const toolName = typeof rpc.params?.name === "string" ? rpc.params.name : "";
      const args = (rpc.params?.arguments && typeof rpc.params.arguments === "object"
        ? rpc.params.arguments
        : {}) as Record<string, unknown>;

      if (toolName === "create_quiz_from_source") {
        const denied = requireScope(principal, "quizzes:write");
        if (denied) return ok(id, toolText({ error: denied }, true));

        let draft: AIQuizDraft;
        try {
          draft = validateAIQuizDraft(args.draft);
        } catch (validationErr) {
          return ok(
            id,
            toolText(
              { error: validationErr instanceof Error ? validationErr.message : "Invalid quiz draft." },
              true,
            ),
          );
        }

        if (draft.questions.length > 65) {
          draft.questions = draft.questions.slice(0, 65);
        }

        const sourceText = typeof args.source_text === "string" ? args.source_text.trim() : "";
        let droppedUngrounded = 0;
        if (sourceText.length >= 200) {
          const ungrounded = findUngroundedQuestionIndices(draft.questions, sourceText);
          if (ungrounded.length === draft.questions.length) {
            return ok(
              id,
              toolText(
                { error: "None of the supplied questions included an exact citation found in source_text." },
                true,
              ),
            );
          }
          droppedUngrounded = ungrounded.length;
          draft.questions = draft.questions.filter((_, idx) => !ungrounded.includes(idx));
        }

        const dupes = detectDuplicateQuestions(draft.questions);
        if (dupes.length > 0) {
          draft.questions = draft.questions.filter((_, idx) => !dupes.includes(idx));
        }
        if (draft.questions.length === 0) {
          return ok(id, toolText({ error: "No valid unique questions remained." }, true));
        }

        const draftCategory =
          typeof args.category === "string" && args.category.trim()
            ? args.category.trim()
            : typeof (args.draft as Record<string, unknown> | undefined)?.category === "string"
              ? String((args.draft as Record<string, unknown>).category).trim()
              : "General Knowledge";

        const created = await backend.createPrivateQuizDraft(principal.userId, draft, draftCategory || "General Knowledge");
        return ok(
          id,
          toolText({
            ...created,
            quiz_id: created.quizId,
            question_count: created.questionCount,
            is_public: created.isPublic,
            edit_url: created.editUrl,
            host_url: created.hostUrl,
            study_url: created.studyUrl,
            dropped_ungrounded: droppedUngrounded,
            dropped_duplicates: dupes.length,
            note: "Saved as a private draft (is_public: false). Open edit_url to review/publish or host_url to launch a live PIN.",
          }),
        );
      }

      if (toolName === "launch_live_room") {
        const denied = requireScope(principal, "rooms:host");
        if (denied) return ok(id, toolText({ error: denied }, true));

        const quizId = typeof args.quiz_id === "string" ? args.quiz_id.trim() : "";
        if (!quizId) return ok(id, toolText({ error: "quiz_id is required." }, true));

        const rawMode = typeof args.game_mode === "string" ? args.game_mode.trim().toLowerCase() : "classic";
        const gameMode = rawMode === "survival" || rawMode === "team" ? rawMode : "classic";

        const quiz = await backend.verifyQuizForHost(principal.userId, quizId);
        if (!quiz) return ok(id, toolText({ error: "Quiz not found or not accessible to this account." }, true));
        if (quiz.questionCount === 0) {
          return ok(id, toolText({ error: "Cannot host an empty quiz. Add at least one question first." }, true));
        }

        const hostLaunchUrl = `${SITE_ORIGIN}/host?quiz=${encodeURIComponent(quiz.id)}&mode=${gameMode}`;
        return ok(
          id,
          toolText({
            quiz_id: quiz.id,
            title: quiz.title,
            question_count: quiz.questionCount,
            game_mode: gameMode,
            host_launch_url: hostLaunchUrl,
            note: "Open host_launch_url in your browser to explicitly launch the 6-digit PIN and QR lobby.",
          }),
        );
      }

      if (toolName === "get_class_weak_spots") {
        const denied = requireScope(principal, "reports:read:aggregate");
        if (denied) return ok(id, toolText({ error: denied }, true));

        const pin = typeof args.pin === "string" ? args.pin.trim().toUpperCase() : "";
        if (!/^[A-Z0-9]{4,12}$/.test(pin)) {
          return ok(id, toolText({ error: "Provide a valid game PIN." }, true));
        }

        const summary = await backend.getHostWeakSpots(principal.userId, pin);
        if (!summary) {
          return ok(id, toolText({ error: "No finished report owned by your account was found for that PIN." }, true));
        }
        return ok(id, toolText(summary));
      }

      if (toolName === "list_my_quizzes") {
        const denied = requireScope(principal, "quizzes:read");
        if (denied) return ok(id, toolText({ error: denied }, true));

        const rows = await backend.listUserQuizzes(principal.userId);
        return ok(
          id,
          toolText({
            quizzes: rows.map((q) => ({
              quiz_id: q.id,
              title: q.title,
              category: q.category,
              is_public: q.is_public,
              question_count: q.question_count,
              edit_url: `${SITE_ORIGIN}/create?quiz=${encodeURIComponent(q.id)}`,
              host_url: `${SITE_ORIGIN}/host?quiz=${encodeURIComponent(q.id)}`,
              study_url: `${SITE_ORIGIN}/study/${encodeURIComponent(q.slug || q.id)}`,
            })),
          }),
        );
      }

      return err(id, -32601, `Unknown MCP tool: ${toolName}`);
    }

    default:
      return err(id, -32601, `Method not found: ${rpc.method}`);
  }
}

/**
 * Pure PII-free aggregate calculator for host game reports.
 * Suppresses results when respondent_count < WEAK_SPOTS_MIN_RESPONDENTS (k-anonymity).
 */
export function computePiiFreeWeakSpots(params: {
  pin: string;
  quizTitle: string;
  playerCount: number;
  questionBreakdown: Array<{
    index?: number;
    text?: string;
    question_type?: string;
    scored?: boolean;
    responses?: Array<{ is_correct?: boolean | null }>;
  }>;
}): WeakSpotsAggregate {
  if (params.playerCount < WEAK_SPOTS_MIN_RESPONDENTS) {
    return {
      suppressed_for_privacy: true,
      reason: `Aggregate weak-spot analytics require at least ${WEAK_SPOTS_MIN_RESPONDENTS} respondents to protect individual participant privacy.`,
      minimum_respondents: WEAK_SPOTS_MIN_RESPONDENTS,
    };
  }

  const scored = params.questionBreakdown
    .map((q, idx) => {
      if (q.question_type === "poll" || q.scored === false) return null;
      const responses = (Array.isArray(q.responses) ? q.responses : []).filter(
        (r) => typeof r?.is_correct === "boolean",
      );
      // Enforce per-question k-anonymity so Survival drop-offs never expose <5 individuals.
      if (responses.length < WEAK_SPOTS_MIN_RESPONDENTS) return null;
      const correct = responses.filter((r) => r.is_correct === true).length;
      const accuracyPct = Math.round((correct / responses.length) * 100);
      return {
        index: typeof q.index === "number" ? q.index + 1 : idx + 1,
        text: typeof q.text === "string" ? q.text : `Question ${idx + 1}`,
        accuracy_pct: accuracyPct,
        miss_pct: 100 - accuracyPct,
        response_count: responses.length,
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null);

  const avgAccuracy =
    scored.length > 0
      ? Math.round(scored.reduce((sum, q) => sum + q.accuracy_pct, 0) / scored.length)
      : 0;

  const hardest = [...scored].sort((a, b) => a.accuracy_pct - b.accuracy_pct).slice(0, 10);

  return {
    suppressed_for_privacy: false,
    pin: params.pin,
    quiz_title: params.quizTitle,
    respondent_count: params.playerCount,
    average_accuracy_pct: avgAccuracy,
    hardest_questions: hardest,
  };
}
