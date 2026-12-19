import assert from "node:assert/strict";
import test from "node:test";

import {
  buildByoAiPrompt,
  generateDirectByoDraft,
  parseByoAiJsonDraft,
  validateDirectByoEndpoint,
} from "./builder/byo-ai-bridge";
import {
  buildBlindSpotsAiPrompt,
  buildStageHighlightShareText,
  buildStudySlugRedirect,
  formatMissesQueryParam,
  readPlayerMissedQuestions,
  recordPlayerRoundOutcome,
  shouldRecordPlayerRoundOutcome,
} from "./game/post-game-study";

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { this.map.set(k, v); }
  removeItem(k: string) { this.map.delete(k); }
}

test("BYO-AI prompt builder supports Standard and Hallucination Hunter presets with strict JSON schema", () => {
  const prompt = buildByoAiPrompt({
    topic: "AWS Networking",
    questionCount: 10,
    preset: "hallucination-hunter",
  });
  assert.match(prompt, /HALLUCINATION HUNTER/);
  assert.match(prompt, /"question_type": "multiple_choice"/);
  assert.match(prompt, /AWS Networking/);

  const groundedPrompt = buildByoAiPrompt({
    topic: "Photosynthesis",
    sourceText: "Chloroplasts convert sunlight into chemical energy stored as ATP.",
    questionCount: 5,
    preset: "standard",
  });
  assert.match(groundedPrompt, /SOURCE MATERIAL:/);
  assert.match(groundedPrompt, /citations\[\]\.snippet/);
});

test("parseByoAiJsonDraft validates fenced JSON, removes duplicates, and rejects malformed drafts", () => {
  const fenced = [
    "Here is your quiz:",
    "```json",
    JSON.stringify({
      title: "Hallucination Hunter: Cloud",
      summary: "Spot the real cloud facts.",
      questions: [
        {
          text: "Which AWS S3 statement is actually true?",
          question_type: "multiple_choice",
          time_limit: 20,
          points: 1000,
          difficulty: "medium",
          confidence: "high",
          explanation: "S3 Standard offers 11 nines of durability.",
          answers: [
            { text: "S3 Standard provides 99.999999999% durability", is_correct: true },
            { text: "S3 objects are limited to 5 MB", is_correct: false },
            { text: "S3 buckets must be created in us-east-1", is_correct: false },
            { text: "S3 requires EBS volumes attached", is_correct: false },
          ],
          citations: [],
        },
        {
          text: "Which AWS S3 statement is actually true?",
          question_type: "multiple_choice",
          time_limit: 20,
          points: 1000,
          difficulty: "medium",
          confidence: "high",
          explanation: "Duplicate",
          answers: [
            { text: "S3 Standard provides 99.999999999% durability", is_correct: true },
            { text: "S3 objects are limited to 5 MB", is_correct: false },
          ],
          citations: [],
        },
      ],
    }),
    "```",
  ].join("\n");

  const { draft, droppedDuplicates } = parseByoAiJsonDraft(fenced);
  assert.equal(draft.title, "Hallucination Hunter: Cloud");
  assert.equal(draft.questions.length, 1);
  assert.equal(droppedDuplicates, 1);

  assert.throws(() => parseByoAiJsonDraft("not json"), /Could not parse JSON/);
});

test("direct HTTPS BYO-LLM enforces strict HTTPS /chat/completions endpoints", async () => {
  assert.equal(
    validateDirectByoEndpoint("https://api.openai.com/v1/chat/completions"),
    "https://api.openai.com/v1/chat/completions",
  );
  for (const bad of [
    "http://localhost:11434/v1/chat/completions",
    "https://api.openai.com/v1",
    "https://user:pass@api.openai.com/v1/chat/completions",
    "https://api.openai.com/v1/chat/completions?key=123",
  ]) {
    assert.throws(() => validateDirectByoEndpoint(bad));
  }

  const fakeFetch: typeof fetch = async (input, init) => {
    assert.equal(String(input), "https://api.groq.com/openai/v1/chat/completions");
    assert.equal(init?.credentials, "omit");
    assert.equal(init?.redirect, "error");
    const headers = init?.headers as Record<string, string>;
    assert.equal(headers.Authorization, "Bearer sk-mem-only");
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                title: "Direct Draft",
                summary: "Test",
                questions: [
                  {
                    text: "2 + 2?",
                    question_type: "multiple_choice",
                    answers: [
                      { text: "4", is_correct: true },
                      { text: "5", is_correct: false },
                    ],
                  },
                ],
              }),
            },
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  const { draft } = await generateDirectByoDraft(
    {
      apiUrl: "https://api.groq.com/openai/v1/chat/completions",
      apiKey: "sk-mem-only",
      model: "llama-3.3-70b-versatile",
      prompt: "test",
    },
    fakeFetch,
  );
  assert.equal(draft.title, "Direct Draft");
  assert.equal(draft.questions.length, 1);
});

test("post-game missed questions isolate by game_instance_id and build PII-free prompts", () => {
  const storage = new MemoryStorage();
  recordPlayerRoundOutcome(storage, "inst-1", {
    questionId: "q1",
    text: "What port does HTTPS use?",
    chosenText: "80",
    correctText: "443",
    isCorrect: false,
  });
  recordPlayerRoundOutcome(storage, "inst-1", {
    questionId: "q2",
    text: "What does DNS stand for?",
    chosenText: "Domain Name System",
    correctText: "Domain Name System",
    isCorrect: true,
  });
  recordPlayerRoundOutcome(storage, "inst-2", {
    questionId: "q9",
    text: "Other room question",
    chosenText: "Wrong",
    correctText: "Right",
    isCorrect: false,
  });

  const misses = readPlayerMissedQuestions(storage, "inst-1");
  assert.equal(misses.length, 1);
  assert.equal(misses[0].questionId, "q1");

  const prompt = buildBlindSpotsAiPrompt("Networking Basics", misses);
  assert.match(prompt, /Socratic tutor/);
  assert.match(prompt, /What port does HTTPS use\?/);
  assert.match(prompt, /Correct answer: 443/);
  assert.doesNotMatch(prompt, /inst-1/);
});

test("buildStageHighlightShareText produces zero-PII aggregate room highlight cards", () => {
  const text = buildStageHighlightShareText({
    quizTitle: "AWS Security Traps",
    quizUrl: "https://www.quizworld.xyz/quiz/aws-security",
    playerCount: 24,
    questionHistory: [
      {
        index: 0,
        text: "Easy Q",
        correct_answer_text: "Yes",
        responses: [
          { player_id: "p1", nickname: "SecretStudentName", is_correct: true, points_awarded: 900, response_time_ms: 1000 },
        ],
      },
      {
        index: 3,
        text: "Which IAM policy wins when an explicit Deny exists?",
        correct_answer_text: "Explicit Deny",
        responses: [
          { player_id: "p1", nickname: "AlicePrivate", is_correct: false, points_awarded: 0, response_time_ms: 1200 },
          { player_id: "p2", nickname: "BobPrivate", is_correct: false, points_awarded: 0, response_time_ms: 1400 },
          { player_id: "p3", nickname: "CarolPrivate", is_correct: true, points_awarded: 800, response_time_ms: 1500 },
        ],
      },
    ],
  });

  assert.ok(text);
  assert.match(text, /67% of 3 respondents fell for the trap on Q4/);
  assert.doesNotMatch(text, /AlicePrivate|BobPrivate|CarolPrivate|SecretStudentName/);
});

test("parseByoAiJsonDraft preserves True/False quizzes, caps at 65 questions, and rejects 0%-grounded drafts", () => {
  const tfDraft = parseByoAiJsonDraft(
    JSON.stringify({
      title: "T/F Quiz",
      summary: "Booleans",
      questions: [
        {
          text: "Water boils at 100 degrees Celsius at standard pressure?",
          question_type: "true_false",
          answers: [{ text: "True", is_correct: true }, { text: "False", is_correct: false }],
        },
        {
          text: "The Pacific Ocean is the largest ocean on Earth?",
          question_type: "true_false",
          answers: [{ text: "True", is_correct: true }, { text: "False", is_correct: false }],
        },
        {
          text: "Venus is closer to the Sun than Mercury?",
          question_type: "true_false",
          answers: [{ text: "True", is_correct: false }, { text: "False", is_correct: true }],
        },
        {
          text: "Sharks are mammals that breathe air?",
          question_type: "true_false",
          answers: [{ text: "True", is_correct: false }, { text: "False", is_correct: true }],
        },
      ],
    }),
  );
  assert.equal(tfDraft.draft.questions.length, 4);
  assert.equal(tfDraft.droppedDuplicates, 0);

  const manyQuestions = Array.from({ length: 80 }, (_, idx) => ({
    text: `Topic${idx} alpha${idx} beta${idx} gamma${idx} delta${idx}?`,
    question_type: "multiple_choice",
    answers: [
      { text: `Answer${idx}`, is_correct: true },
      { text: `Distractor${idx}`, is_correct: false },
    ],
  }));
  const capped = parseByoAiJsonDraft(JSON.stringify({ title: "Big", summary: "Cap", questions: manyQuestions }));
  assert.equal(capped.draft.questions.length, 65);

  const longSource = "A".repeat(220) + " mitochondria produce ATP in eukaryotic cells.";
  assert.throws(
    () =>
      parseByoAiJsonDraft(
        JSON.stringify({
          title: "Ungrounded",
          summary: "No citations",
          questions: [
            {
              text: "What organelle produces ATP?",
              question_type: "multiple_choice",
              answers: [{ text: "Mitochondria", is_correct: true }, { text: "Ribosome", is_correct: false }],
              citations: [],
            },
          ],
        }),
        longSource,
      ),
    /exact quote from your source notes/,
  );
});

test("generateDirectByoDraft handles non-JSON 200 responses cleanly", async () => {
  await assert.rejects(
    () =>
      generateDirectByoDraft(
        {
          apiUrl: "https://api.openai.com/v1/chat/completions",
          apiKey: "sk-test",
          model: "gpt-4o-mini",
          prompt: "hello",
        },
        async () => new Response("<html>gateway page</html>", { status: 200 }),
      ),
    /unreadable non-JSON/,
  );
});

test("buildStudySlugRedirect preserves validated ?misses= and guards against unsafe values", () => {
  assert.equal(
    buildStudySlugRedirect("aws-security", "q1,q2, ../evil ,q3"),
    "/study/aws-security?misses=q1%2Cq2%2Cq3",
  );
  assert.equal(buildStudySlugRedirect("aws-security", undefined), "/study/aws-security");
  const fiftyOne = Array.from({ length: 55 }, (_, i) => ({ questionId: `q-${i}` }));
  assert.equal(formatMissesQueryParam(fiftyOne).split(",").length, 50);
});

test("shouldRecordPlayerRoundOutcome skips Survival eliminated spectators and public fallback snapshots", () => {
  assert.equal(
    shouldRecordPlayerRoundOutcome({
      gameStatus: "reveal",
      questionType: "multiple_choice",
      playerId: "p1",
      gameInstanceId: "inst-1",
      eliminatedBeforeRound: true,
      hasOwnAnswerRow: false,
      hasOwnCorrectCount: true,
    }),
    false,
  );
  assert.equal(
    shouldRecordPlayerRoundOutcome({
      gameStatus: "reveal",
      questionType: "multiple_choice",
      playerId: "p1",
      gameInstanceId: "inst-1",
      eliminatedBeforeRound: false,
      hasOwnAnswerRow: false,
      hasOwnCorrectCount: false,
    }),
    false,
  );
  assert.equal(
    shouldRecordPlayerRoundOutcome({
      gameStatus: "reveal",
      questionType: "multiple_choice",
      playerId: "p1",
      gameInstanceId: "inst-1",
      eliminatedBeforeRound: false,
      hasOwnAnswerRow: false,
      hasOwnCorrectCount: true,
    }),
    true,
  );
});
