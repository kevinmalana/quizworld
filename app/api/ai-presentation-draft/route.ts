import { fetchAICompletion, isUpstreamAIProviderError } from "@/lib/ai-provider";
import { NextRequest, NextResponse } from "next/server";

import {
  buildAIPresentationPrompt,
  normalizeAIPresentationRequest,
  validateAIPresentationDraft,
} from "@/lib/presentation/ai-draft";
import { sanitizeJsonString } from "@/lib/quiz-ai";
import { checkRateLimit } from "@/lib/rate-limit";
import { createClient } from "@/utils/supabase/server";

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in to generate a presentation." }, { status: 401 });

  const rateLimitResponse = await checkRateLimit(request);
  if (rateLimitResponse) return rateLimitResponse;

  try {
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
    }
    const generationRequest = normalizeAIPresentationRequest(rawBody);

    const response = await fetchAICompletion({
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "You create concise, accurate, audience-ready interactive presentations. Return valid JSON only. Never include markdown fences or commentary outside the JSON object.",
          },
          {
            role: "user",
            content: buildAIPresentationPrompt(generationRequest),
          },
        ],
        temperature: 0.35,
      }, 8192);

    const payload = (await response.json()) as {
      error?: { message?: string };
      choices?: Array<{ message?: { content?: string } }>;
    };

    const content = payload.choices?.[0]?.message?.content?.trim();
    if (!content) {
      return NextResponse.json({ error: "AI provider returned an empty response." }, { status: 502 });
    }

    let parsedContent: unknown;
    try {
      parsedContent = JSON.parse(sanitizeJsonString(content));
    } catch {
      return NextResponse.json({ error: "AI returned invalid presentation data." }, { status: 502 });
    }
    const draft = validateAIPresentationDraft(parsedContent);
    return NextResponse.json({ draft });
  } catch (error) {
    const message = error instanceof Error ? error.message : "AI generation failed.";

    if (message.startsWith("Missing QUIZWORLD_AI_")) {
      return NextResponse.json(
        {
          error:
            "AI generation is not configured. Set QUIZWORLD_AI_API_URL, QUIZWORLD_AI_API_KEY and QUIZWORLD_AI_MODEL on the Next.js app.",
        },
        { status: 503 },
      );
    }

    if (
      message.includes("source material") ||
      message.includes("topic or goal") ||
      message.startsWith("AI response") ||
      message.startsWith("Slide ")
    ) {
      return NextResponse.json({ error: message }, { status: 422 });
    }

    if (isUpstreamAIProviderError(error)) {
      return NextResponse.json({ error: message }, { status: 502 });
    }

    return NextResponse.json({ error: message }, { status: 500 });
  }
}
