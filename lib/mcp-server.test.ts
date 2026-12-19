import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

import {
  extractBearerPat,
  generatePersonalAccessToken,
  hashPersonalAccessToken,
  sanitizeScopes,
} from "./mcp/tokens";
import {
  computePiiFreeWeakSpots,
  handleMcpRpcRequest,
  WEAK_SPOTS_MIN_RESPONDENTS,
  type McpBackend,
  type McpPrincipal,
} from "./mcp/server";

const root = new URL("../", import.meta.url);

function makeBackend(overrides: Partial<McpBackend> = {}): McpBackend {
  return {
    async createPrivateQuizDraft(_userId, draft) {
      return {
        quizId: "11111111-1111-4111-8111-111111111111",
        title: draft.title,
        questionCount: draft.questions.length,
        isPublic: false,
        editUrl: "https://www.quizworld.xyz/create?edit=11111111-1111-4111-8111-111111111111",
        hostUrl: "https://www.quizworld.xyz/host?quiz=11111111-1111-4111-8111-111111111111",
        studyUrl: "https://www.quizworld.xyz/study/11111111-1111-4111-8111-111111111111",
      };
    },
    async listUserQuizzes() {
      return [
        {
          id: "11111111-1111-4111-8111-111111111111",
          slug: "aws-traps",
          title: "AWS Traps",
          category: "Technology",
          is_public: false,
          question_count: 10,
        },
      ];
    },
    async verifyQuizForHost(_userId, quizId) {
      return { id: quizId, title: "AWS Traps", questionCount: 10 };
    },
    async getHostWeakSpots(_userId, pin) {
      return computePiiFreeWeakSpots({
        pin,
        quizTitle: "AWS Traps",
        playerCount: 12,
        questionBreakdown: [
          {
            index: 0,
            text: "Hard Q",
            responses: [
              { is_correct: false },
              { is_correct: false },
              { is_correct: true },
            ],
          },
        ],
      });
    },
    ...overrides,
  };
}

const fullPrincipal: McpPrincipal = {
  tokenId: "tok-1",
  userId: "user-1",
  scopes: ["quizzes:read", "quizzes:write", "rooms:host", "reports:read:aggregate"],
};

test("PAT generation, SHA-256 hashing, and Bearer-only extraction reject malformed tokens", () => {
  const { token, prefix, hash } = generatePersonalAccessToken();
  assert.ok(token.startsWith("qw_pat_"));
  assert.equal(prefix, token.slice(0, 14));
  assert.equal(hash.length, 64);
  assert.equal(hashPersonalAccessToken(token), hash);
  assert.equal(extractBearerPat(`Bearer ${token}`), token);
  assert.equal(extractBearerPat(`bearer ${token}`), token);
  assert.equal(extractBearerPat("Bearer not-a-pat"), null);
  assert.equal(extractBearerPat("Basic abc123"), null);
  assert.equal(extractBearerPat(null), null);
  assert.deepEqual(sanitizeScopes(["quizzes:read", "admin:all"]), ["quizzes:read"]);
});

test("MCP initialize, tools/list, and resources/read return canonical definitions", async () => {
  const backend = makeBackend();
  const init = await handleMcpRpcRequest({ jsonrpc: "2.0", id: 1, method: "initialize" }, fullPrincipal, backend);
  assert.equal((init.result as { serverInfo: { name: string } }).serverInfo.name, "quizworld-mcp");

  const tools = await handleMcpRpcRequest({ jsonrpc: "2.0", id: 2, method: "tools/list" }, fullPrincipal, backend);
  const names = ((tools.result as { tools: Array<{ name: string }> }).tools).map((t) => t.name);
  assert.deepEqual(names, [
    "create_quiz_from_source",
    "launch_live_room",
    "get_class_weak_spots",
    "list_my_quizzes",
  ]);

  const schemaRes = await handleMcpRpcRequest(
    { jsonrpc: "2.0", id: 3, method: "resources/read", params: { uri: "quizworld://schemas/quiz-draft" } },
    fullPrincipal,
    backend,
  );
  assert.ok(JSON.stringify(schemaRes.result).includes("multiple_choice"));
});

test("MCP create_quiz_from_source enforces scope, validates drafts, and saves private drafts only", async () => {
  const backend = makeBackend();
  const readOnly: McpPrincipal = { ...fullPrincipal, scopes: ["quizzes:read"] };

  const denied = await handleMcpRpcRequest(
    {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "create_quiz_from_source", arguments: { draft: {} } },
    },
    readOnly,
    backend,
  );
  assert.equal((denied.result as { isError?: boolean }).isError, true);

  const created = await handleMcpRpcRequest(
    {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: {
        name: "create_quiz_from_source",
        arguments: {
          draft: {
            title: "Hallucination Hunter: Space",
            summary: "Spot the space fact.",
            questions: [
              {
                text: "Which planet has the most moons?",
                question_type: "multiple_choice",
                answers: [
                  { text: "Saturn", is_correct: true },
                  { text: "Mercury", is_correct: false },
                ],
              },
            ],
          },
        },
      },
    },
    fullPrincipal,
    backend,
  );
  const parsed = JSON.parse((created.result as { content: Array<{ text: string }> }).content[0].text);
  assert.equal(parsed.isPublic, false);
  assert.equal(parsed.questionCount, 1);
  assert.match(parsed.hostUrl, /^https:\/\/www\.quizworld\.xyz\/host\?quiz=/);
});

test("MCP get_class_weak_spots enforces k-anonymity >= 5 and strips all PII", async () => {
  const suppressed = computePiiFreeWeakSpots({
    pin: "123456",
    quizTitle: "Small Room",
    playerCount: WEAK_SPOTS_MIN_RESPONDENTS - 1,
    questionBreakdown: [{ index: 0, text: "Q1", responses: [{ is_correct: false }] }],
  });
  assert.equal(suppressed.suppressed_for_privacy, true);

  const aggregate = computePiiFreeWeakSpots({
    pin: "123456",
    quizTitle: "Class Room",
    playerCount: 10,
    questionBreakdown: [
      { index: 0, text: "Poll", question_type: "poll", responses: [{ is_correct: null }] },
      {
        index: 1,
        text: "Hard question",
        responses: [{ is_correct: false }, { is_correct: false }, { is_correct: true }],
      },
    ],
  });
  assert.equal(aggregate.suppressed_for_privacy, false);
  if (!aggregate.suppressed_for_privacy) {
    assert.equal(aggregate.hardest_questions.length, 1);
    assert.equal(aggregate.hardest_questions[0].miss_pct, 67);
  }
});

test("MCP launch_live_room returns explicit /host launch URL with validated game mode", async () => {
  const res = await handleMcpRpcRequest(
    {
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: {
        name: "launch_live_room",
        arguments: { quiz_id: "11111111-1111-4111-8111-111111111111", game_mode: "survival" },
      },
    },
    fullPrincipal,
    makeBackend(),
  );
  const parsed = JSON.parse((res.result as { content: Array<{ text: string }> }).content[0].text);
  assert.equal(
    parsed.host_launch_url,
    "https://www.quizworld.xyz/host?quiz=11111111-1111-4111-8111-111111111111&mode=survival",
  );
});

test("Agent discovery files (llms.txt, llms-full.txt) and MCP migration exist", () => {
  assert.equal(existsSync(new URL("public/llms.txt", root)), true);
  assert.equal(existsSync(new URL("public/llms-full.txt", root)), true);
  const llms = readFileSync(new URL("public/llms.txt", root), "utf8");
  assert.match(llms, /\/api\/mcp/);
  const migration = readFileSync(
    new URL("supabase/migrations/20261220010000_mcp_api_tokens.sql", root),
    "utf8",
  );
  assert.match(migration, /create table if not exists public\.api_tokens/i);
  assert.match(migration, /consume_mcp_request_quota/i);
});
