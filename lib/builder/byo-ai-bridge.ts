import {
  DEFAULT_AI_OPTIONS,
  detectDuplicateQuestions,
  findUngroundedQuestionIndices,
  sanitizeJsonString,
  validateAIQuizDraft,
  type AIGenerationOptions,
  type AIQuizDraft,
} from "@/lib/quiz-ai";

export type ByoAiPreset = "standard" | "hallucination-hunter";

export const BYO_DIRECT_PROVIDER_PRESETS = [
  { id: "openai", label: "OpenAI", url: "https://api.openai.com/v1/chat/completions", model: "gpt-4o-mini" },
  { id: "groq", label: "Groq", url: "https://api.groq.com/openai/v1/chat/completions", model: "llama-3.3-70b-versatile" },
  { id: "openrouter", label: "OpenRouter", url: "https://openrouter.ai/api/v1/chat/completions", model: "openai/gpt-4o-mini" },
  { id: "gemini", label: "Gemini (OpenAI-compat)", url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", model: "gemini-2.5-flash" },
] as const;

export function buildByoAiPrompt(params: {
  topic: string;
  sourceText?: string;
  questionCount: number;
  preset: ByoAiPreset;
  options?: AIGenerationOptions;
}): string {
  const count = Math.min(65, Math.max(5, Math.round(params.questionCount || 10)));
  const topic = params.topic.trim() || "General Knowledge";
  const sourceText = params.sourceText?.trim() ?? "";
  const opts = params.options ?? DEFAULT_AI_OPTIONS;

  const modeRules =
    params.preset === "hallucination-hunter"
      ? [
          "GAME FORMAT: HALLUCINATION HUNTER (Spot the Real Fact / AI Bluff).",
          "- Each question must either ask which ONE statement is TRUE (with 3 hyper-plausible AI hallucinations as wrong answers) OR which ONE statement is an AI HALLUCINATION (with 3 verified facts as wrong answers).",
          "- Wrong answers must sound convincing and realistic—never silly or obvious.",
          "- Every explanation must clearly expose WHY the bluffs are false/hallucinated and why the correct answer is true.",
        ].join("\n")
      : [
          "GAME FORMAT: LIVE MULTIPLAYER QUIZ.",
          "- Exactly one answer must have is_correct: true per question.",
          "- Distractors must be plausible and similar in length to the correct answer.",
          "- Never use 'All of the above' or 'None of the above'.",
          "- Include a clear 1-2 sentence explanation for every question.",
        ].join("\n");

  const groundingRule = sourceText
    ? "- Every question MUST be grounded strictly in the SOURCE MATERIAL below and include an exact quote in citations[].snippet."
    : "- Use accurate, verifiable knowledge on the requested topic.";

  const audienceLine = opts.audience ? `- Target audience: ${opts.audience}` : null;
  const focusLine = opts.focusAreas ? `- Focus areas: ${opts.focusAreas}` : null;

  return [
    `Create a ${count}-question QuizWorld quiz JSON for: "${topic}".`,
    "",
    modeRules,
    groundingRule,
    `- Difficulty: ${opts.difficulty} | Tone: ${opts.tone}`,
    audienceLine,
    focusLine,
    "",
    "Return ONLY valid JSON (no commentary before or after) matching this exact schema:",
    "```json",
    JSON.stringify(
      {
        title: params.preset === "hallucination-hunter" ? `Hallucination Hunter: ${topic}` : topic,
        summary: "Short one-sentence description of this quiz.",
        questions: [
          {
            text: "Question prompt here?",
            question_type: "multiple_choice",
            time_limit: 20,
            points: 1000,
            difficulty: "medium",
            confidence: "high",
            explanation: "Concise explanation of why the correct answer is right and why common traps are wrong.",
            answers: [
              { text: "Correct option", is_correct: true },
              { text: "Plausible trap 1", is_correct: false },
              { text: "Plausible trap 2", is_correct: false },
              { text: "Plausible trap 3", is_correct: false },
            ],
            citations: sourceText ? [{ snippet: "Exact quote from source material", source_label: "Source" }] : [],
          },
        ],
      },
      null,
      2,
    ),
    "```",
    ...(sourceText ? ["", "SOURCE MATERIAL:", sourceText.slice(0, 24000)] : []),
  ]
    .filter((line): line is string => line !== null)
    .join("\n");
}

export function parseByoAiJsonDraft(
  rawText: string,
  sourceText?: string,
): { draft: AIQuizDraft; droppedUngrounded: number; droppedDuplicates: number } {
  const cleaned = sanitizeJsonString(rawText);
  if (!cleaned) {
    throw new Error("Paste the JSON response from your AI first.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error("Could not parse JSON. Copy the full JSON block from your AI and try again.");
  }

  const draft = validateAIQuizDraft(parsed);
  draft.questions = draft.questions.slice(0, 65);
  let droppedUngrounded = 0;

  const trimmedSource = sourceText?.trim() ?? "";
  if (trimmedSource.length >= 200) {
    const ungrounded = findUngroundedQuestionIndices(draft.questions, trimmedSource);
    if (ungrounded.length === draft.questions.length) {
      throw new Error(
        "None of the AI questions included an exact quote from your source notes. Ask your AI to include verbatim citations[].snippet excerpts, or clear the source notes box to import ungrounded questions.",
      );
    }
    if (ungrounded.length > 0) {
      droppedUngrounded = ungrounded.length;
      draft.questions = draft.questions.filter((_, idx) => !ungrounded.includes(idx));
    }
  }

  const duplicateIndices = detectDuplicateQuestions(draft.questions);
  const droppedDuplicates = duplicateIndices.length;
  if (duplicateIndices.length > 0) {
    draft.questions = draft.questions.filter((_, idx) => !duplicateIndices.includes(idx));
  }

  if (draft.questions.length === 0) {
    throw new Error("No valid unique questions remained after validation.");
  }

  return { draft, droppedUngrounded, droppedDuplicates };
}

export function validateDirectByoEndpoint(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Enter a valid HTTPS /chat/completions endpoint URL.");
  }
  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    !parsed.pathname.endsWith("/chat/completions")
  ) {
    throw new Error("Direct browser AI requires a full HTTPS /chat/completions URL (no credentials or query string).");
  }
  return parsed.toString();
}

/**
 * Calls the user's chosen HTTPS OpenAI-compatible provider directly from the browser.
 * The API key lives strictly in caller memory (never persisted or sent to QuizWorld servers).
 */
export async function generateDirectByoDraft(
  params: {
    apiUrl: string;
    apiKey: string;
    model: string;
    prompt: string;
    sourceText?: string;
    signal?: AbortSignal;
  },
  fetcher: typeof fetch = fetch,
): Promise<{ draft: AIQuizDraft; droppedUngrounded: number; droppedDuplicates: number }> {
  const apiUrl = validateDirectByoEndpoint(params.apiUrl);
  const apiKey = params.apiKey.trim();
  const model = params.model.trim();
  if (!apiKey) throw new Error("Enter your provider API key (kept in memory only).");
  if (!model) throw new Error("Enter a model name (e.g. gpt-4o-mini or llama-3.3-70b-versatile).");

  const timeoutSignal = AbortSignal.timeout(60_000);
  const combinedSignal =
    params.signal && typeof AbortSignal.any === "function"
      ? AbortSignal.any([params.signal, timeoutSignal])
      : (params.signal ?? timeoutSignal);

  const response = await fetcher(apiUrl, {
    method: "POST",
    credentials: "omit",
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.3,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: "Return valid QuizWorld quiz JSON only. No commentary outside JSON." },
        { role: "user", content: params.prompt },
      ],
    }),
    signal: combinedSignal,
  });

  if (!response.ok) {
    throw new Error(`Your AI provider returned HTTP ${response.status}. Check your key, model, or CORS support.`);
  }

  let payload: { choices?: Array<{ message?: { content?: string } }> };
  try {
    payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
  } catch {
    throw new Error("Your AI provider returned an unreadable non-JSON response.");
  }
  const content = payload.choices?.[0]?.message?.content?.trim();
  if (!content) {
    throw new Error("Your AI provider returned an empty response.");
  }

  return parseByoAiJsonDraft(content, params.sourceText);
}
