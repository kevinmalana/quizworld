import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { isUpstreamAIProviderError } from "./ai-provider";
import {
  consumePostLoginRedirect,
  peekPostLoginRedirect,
  rememberPostLoginRedirect,
} from "./auth/redirects";
import {
  applyQuestionEnrichments,
  ENRICH_BATCH_SIZE,
  fetchQuestionEnrichments,
} from "./builder/enrichment";
import {
  isAllowedDeckMimeForExtension,
  sanitizePdfUploadFilename,
} from "./present/upload-validation";
import {
  readBoundedResponseText,
  UnsafeImportUrlError,
} from "./url-import-security";
import type { QuestionData } from "../components/builder/QuestionCard";

const root = new URL("../", import.meta.url);

function makeQuestion(id: string, text: string, timeLimit = 20, points = 1000): QuestionData {
  return {
    id,
    text,
    type: "multiple_choice",
    timeLimit,
    points,
    explanation: "",
    answers: [
      { id: `${id}-a`, text: "A", isCorrect: true },
      { id: `${id}-b`, text: "B", isCorrect: false },
    ],
  };
}

test("sanitizePdfUploadFilename strips traversal segments and normalizes to a single safe PDF name", () => {
  assert.equal(sanitizePdfUploadFilename("../../other-user/secret.pdf"), "secret.pdf");
  assert.equal(sanitizePdfUploadFilename("..\\..\\evil\\deck name (1).PDF"), "deck_name__1.pdf");
  assert.equal(sanitizePdfUploadFilename("...pdf"), "import.pdf");
  assert.equal(sanitizePdfUploadFilename("my-slides.pdf"), "my-slides.pdf");
  const sanitized = sanitizePdfUploadFilename("../foo/bar/../../deck.pdf");
  assert.ok(!sanitized.includes("/"));
  assert.ok(!sanitized.includes("\\"));
  assert.ok(!sanitized.includes(".."));
  assert.ok(sanitized.endsWith(".pdf"));
});

test("isAllowedDeckMimeForExtension enforces extension-specific MIME types", () => {
  assert.equal(isAllowedDeckMimeForExtension(".pdf", "application/pdf"), true);
  assert.equal(isAllowedDeckMimeForExtension(".pdf", "text/html"), false);
  assert.equal(isAllowedDeckMimeForExtension(".pptx", "application/pdf"), false);
  assert.equal(isAllowedDeckMimeForExtension(".ppt", "application/pdf"), false);
  assert.equal(
    isAllowedDeckMimeForExtension(
      ".pptx",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ),
    true,
  );
  assert.equal(isAllowedDeckMimeForExtension(".ppt", "application/vnd.ms-powerpoint"), true);
  assert.equal(isAllowedDeckMimeForExtension(".pptx", ""), true);
  assert.equal(isAllowedDeckMimeForExtension(".exe", "application/octet-stream"), false);
});

test("readBoundedResponseText enforces a hard byte cap while streaming without Content-Length", async () => {
  const okStream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("hello "));
      controller.enqueue(new TextEncoder().encode("world"));
      controller.close();
    },
  });
  const okText = await readBoundedResponseText(new Response(okStream), 32);
  assert.equal(okText, "hello world");

  let cancelled = false;
  let pulls = 0;
  const oversizedStream = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulls += 1;
      controller.enqueue(new Uint8Array(64).fill(65));
    },
    cancel() {
      cancelled = true;
    },
  });
  await assert.rejects(
    () => readBoundedResponseText(new Response(oversizedStream), 100),
    (err: unknown) => err instanceof UnsafeImportUrlError && /too large/i.test(err.message),
  );
  assert.equal(cancelled, true);
  assert.equal(pulls, 2);
});

test("isUpstreamAIProviderError distinguishes upstream provider failures from config/other errors", () => {
  assert.equal(isUpstreamAIProviderError(new Error("AI provider request failed.")), true);
  assert.equal(isUpstreamAIProviderError(new Error("AI provider returned an empty response.")), true);
  assert.equal(isUpstreamAIProviderError(new Error("AI response is too large.")), true);
  assert.equal(isUpstreamAIProviderError(new Error("Missing QUIZWORLD_AI_API_KEY")), false);
  assert.equal(isUpstreamAIProviderError(new Error("Unexpected")), false);
});

test("builder enrichment skips blank questions without shifting indices and batches at 20 questions", async () => {
  const questions: QuestionData[] = [
    makeQuestion("q-blank", "   "),
    ...Array.from({ length: 25 }, (_, i) =>
      makeQuestion(`q-${i + 1}`, `Question ${i + 1}?`, i === 0 ? 45 : 20, i === 0 ? 1500 : 1000),
    ),
  ];

  const batchSizes: number[] = [];
  const fakeFetch: typeof fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as { questions: Array<{ text: string }> };
    batchSizes.push(body.questions.length);
    return new Response(
      JSON.stringify({
        enrichments: body.questions.map((q) => ({
          explanation: `Explains ${q.text}`,
          difficulty: "hard",
          confidence: "high",
        })),
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  const enrichmentsById = await fetchQuestionEnrichments(questions, fakeFetch);
  assert.deepEqual(batchSizes, [ENRICH_BATCH_SIZE, 5]);

  const updated = applyQuestionEnrichments(questions, enrichmentsById);
  assert.equal(updated[0].explanation, "", "blank question stays untouched");
  assert.equal(updated[1].explanation, "Explains Question 1?");
  assert.equal(updated[1].timeLimit, 45, "custom time limit is preserved");
  assert.equal(updated[1].points, 1500, "custom points are preserved");
  assert.equal(updated[2].explanation, "Explains Question 2?");
  assert.equal(updated[2].timeLimit, 10, "default time limit adopts hard difficulty hint");
  assert.equal(updated[2].points, 2000, "default points adopt hard difficulty hint");
  assert.equal(updated[25].explanation, "Explains Question 25?");
});

test("redirect storage helpers fail safely when browser storage throws SecurityError", () => {
  const deniedStorage = {
    getItem() {
      throw new Error("SecurityError: storage denied");
    },
    setItem() {
      throw new Error("SecurityError: storage denied");
    },
    removeItem() {
      throw new Error("SecurityError: storage denied");
    },
  };

  assert.equal(rememberPostLoginRedirect(deniedStorage, "/host?quiz=abc"), "/host?quiz=abc");
  assert.equal(peekPostLoginRedirect(deniedStorage, "/friends"), "/friends");
  assert.equal(consumePostLoginRedirect(deniedStorage, "/present"), "/present");
  assert.equal(consumePostLoginRedirect(deniedStorage), "/dashboard");
});

test("accessibility regressions: no nested <main> on /create/activity and no nested buttons in FlashcardPanel", () => {
  const createActivitySource = readFileSync(new URL("app/create/activity/page.tsx", root), "utf8");
  assert.doesNotMatch(createActivitySource, /<main\b/);

  const studyPanelsSource = readFileSync(new URL("components/study/study-session-panels.tsx", root), "utf8");
  const flashcardSection = studyPanelsSource.slice(
    studyPanelsSource.indexOf("export function FlashcardPanel"),
    studyPanelsSource.indexOf("export function QuickFirePanel"),
  );
  // Front face carries the reveal button role; back face is a sibling marked aria-hidden={!isBack}.
  assert.match(flashcardSection, /className="study-flashcard-face"[\s\S]*?role=\{!isBack \? "button" : undefined\}/);
  assert.match(flashcardSection, /study-flashcard-face--back" aria-hidden=\{!isBack\}/);
  assert.match(flashcardSection, /<AnswerGrid[^>]*inactive=\{!isBack\}/);
});

test("Study FlashcardPanel uses resetSession on exit and cleans up advance timers", () => {
  const studyClientSource = readFileSync(new URL("app/study/[id]/StudyPageClient.tsx", root), "utf8");
  assert.doesNotMatch(studyClientSource, /onExit=\{\(\) => setMode\("choose"\)\}/);
  assert.match(studyClientSource, /advanceTimerRef/);
  assert.match(studyClientSource, /clearAdvanceTimer/);
});
