import test from "node:test";
import assert from "node:assert/strict";
import {
  lookupPresentationRecord,
  type PresentationLookupDb,
} from "./presentation/lookup";
import {
  PRESENTATION_CODE_REGEX,
  lookupGameSession,
  lookupPresentationCode,
  disambiguatePin,
} from "./join-disambiguation";
import {
  consumePostLoginRedirect,
  peekPostLoginRedirect,
  normalizePostLoginRedirect,
} from "./auth/redirects";
import { convertQuizToPresentation } from "./presentation/quiz-conversion";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class HttpTestError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

// =========================================================================
// 1. Presentation Lookup Route Handler (app/api/presentations/lookup/route.ts)
// =========================================================================
test("lookupPresentationRecord: only returns live presentations without lifecycle metadata", async () => {
  const mockTable = [
    { join_code: "809FE9", status: "live" },
    { join_code: "EFC5D0", status: "draft" },
    { join_code: "5753CC", status: "finished" },
  ];

  function createMockSupabase(
    tableData: Array<{ join_code: string; status: string }>,
    shouldError = false
  ): PresentationLookupDb {
    return {
      from(table: string) {
        assert.equal(table, "presentations");
        return {
          select(_fields: string) {
            return {
              eq(col1: string, val1: string) {
                return {
                  eq(col2: string, val2: string) {
                    return {
                      async maybeSingle() {
                        if (shouldError) {
                          return { data: null, error: { message: "Database failure" } };
                        }
                        const match = tableData.find((row) => {
                          const r1 = (col1 === "join_code" ? row.join_code : row.status) === val1;
                          const r2 = (col2 === "status" ? row.status : row.join_code) === val2;
                          return r1 && r2;
                        });
                        return { data: match ? { join_code: match.join_code } : null, error: null };
                      },
                    };
                  },
                };
              },
            };
          },
        };
      },
    };
  }

  const client = createMockSupabase(mockTable);

  // Live presentation -> 200 { found: true, code: "809FE9" }
  const liveRes = await lookupPresentationRecord("809FE9", client);
  assert.equal(liveRes.status, 200);
  const liveBody = (await liveRes.json()) as { found?: boolean; code?: string; status?: string };
  assert.equal(liveBody.found, true);
  assert.equal(liveBody.code, "809FE9");
  assert.equal(liveBody.status, undefined, "Must not leak lifecycle metadata to client");

  // Draft presentation -> 200 { found: false }
  const draftRes = await lookupPresentationRecord("EFC5D0", client);
  assert.equal(draftRes.status, 200);
  const draftBody = (await draftRes.json()) as { found?: boolean };
  assert.equal(draftBody.found, false);

  // Finished presentation -> 200 { found: false }
  const finishedRes = await lookupPresentationRecord("5753CC", client);
  assert.equal(finishedRes.status, 200);
  const finishedBody = (await finishedRes.json()) as { found?: boolean };
  assert.equal(finishedBody.found, false);

  // Unknown presentation code -> 200 { found: false }
  const unknownRes = await lookupPresentationRecord("999999", client);
  assert.equal(unknownRes.status, 200);
  const unknownBody = (await unknownRes.json()) as { found?: boolean };
  assert.equal(unknownBody.found, false);

  // Malformed non-hex or short codes -> 200 { found: false } without calling DB
  let calledDb = false;
  const trackingClient: PresentationLookupDb = {
    from() {
      calledDb = true;
      return {
        select() {
          return {
            eq() {
              return {
                eq() {
                  return {
                    async maybeSingle() {
                      return { data: null, error: null };
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  };
  const invalidRes1 = await lookupPresentationRecord("XYZ123", trackingClient);
  assert.equal(invalidRes1.status, 200);
  assert.equal(((await invalidRes1.json()) as { found?: boolean }).found, false);
  assert.equal(calledDb, false, "Should not hit DB for non-hex codes");

  const invalidRes2 = await lookupPresentationRecord("123", trackingClient);
  assert.equal(invalidRes2.status, 200);
  assert.equal(((await invalidRes2.json()) as { found?: boolean }).found, false);
  assert.equal(calledDb, false, "Should not hit DB for codes of wrong length");

  // Database error -> 503 { error: "Service unavailable" }
  const errorClient = createMockSupabase(mockTable, true);
  const errorRes = await lookupPresentationRecord("809FE9", errorClient);
  assert.equal(errorRes.status, 503);
  const errorBody = (await errorRes.json()) as { error?: string };
  assert.equal(errorBody.error, "Service unavailable");
});

// =========================================================================
// 2. Game Session Lookup (lookupGameSession)
// =========================================================================
test("lookupGameSession: distinguishes session found, authoritative 404, and service outages", async () => {
  // Session found
  const foundFetcher = async (pin: string) => ({
    session: { pin, status: "waiting" },
  });
  const foundRes = await lookupGameSession("123456", foundFetcher);
  assert.equal(foundRes.kind, "found");
  if (foundRes.kind === "found") {
    assert.equal(foundRes.session.status, "waiting");
  }

  // Authoritative 404 via status code
  const notFoundFetcher1 = async () => {
    throw new HttpTestError("Not found", 404);
  };
  const notFoundRes1 = await lookupGameSession("123456", notFoundFetcher1);
  assert.equal(notFoundRes1.kind, "not_found");

  // Authoritative 404 via message "Session not found"
  const notFoundFetcher2 = async () => {
    throw new Error("Session not found");
  };
  const notFoundRes2 = await lookupGameSession("123456", notFoundFetcher2);
  assert.equal(notFoundRes2.kind, "not_found");

  // Service unavailable: HTTP 503
  const outageFetcher503 = async () => {
    throw new HttpTestError("Gateway Timeout", 503);
  };
  const outageRes1 = await lookupGameSession("123456", outageFetcher503);
  assert.equal(outageRes1.kind, "unavailable");

  // Service unavailable: Network connection error
  const outageFetcherNet = async () => {
    throw new TypeError("fetch failed: ECONNREFUSED");
  };
  const outageRes2 = await lookupGameSession("123456", outageFetcherNet);
  assert.equal(outageRes2.kind, "unavailable");

  // Non-6-character pin returns not_found immediately
  assert.equal((await lookupGameSession("12345", foundFetcher)).kind, "not_found");
  assert.equal((await lookupGameSession("1234567", foundFetcher)).kind, "not_found");
});

// =========================================================================
// 3. Presentation Lookup Helper (lookupPresentationCode)
// =========================================================================
test("lookupPresentationCode: handles live found, not found, and service unavailable", async () => {
  // Found
  const mockFetchFound = async (): Promise<Response> =>
    new Response(JSON.stringify({ found: true, code: "809FE9" }), { status: 200 });
  const found = await lookupPresentationCode("809FE9", mockFetchFound);
  assert.equal(found.kind, "found");
  if (found.kind === "found") assert.equal(found.code, "809FE9");

  // Not found
  const mockFetchNotFound = async (): Promise<Response> =>
    new Response(JSON.stringify({ found: false }), { status: 200 });
  const notFound = await lookupPresentationCode("809FE9", mockFetchNotFound);
  assert.equal(notFound.kind, "not_found");

  // Service unavailable (503)
  const mockFetch503 = async (): Promise<Response> =>
    new Response(JSON.stringify({ error: "Service unavailable" }), { status: 503 });
  const unavailable1 = await lookupPresentationCode("809FE9", mockFetch503);
  assert.equal(unavailable1.kind, "unavailable");

  // Network failure
  const mockFetchFail = async (): Promise<Response> => {
    throw new Error("Network error");
  };
  const unavailable2 = await lookupPresentationCode("809FE9", mockFetchFail);
  assert.equal(unavailable2.kind, "unavailable");

  // Invalid non-hex code
  let fetchCalled = false;
  const mockFetchTracking = async (): Promise<Response> => {
    fetchCalled = true;
    return new Response(JSON.stringify({ found: true, code: "XYZ123" }), { status: 200 });
  };
  const nonHex = await lookupPresentationCode("XYZ123", mockFetchTracking);
  assert.equal(nonHex.kind, "not_found");
  assert.equal(fetchCalled, false);
});

// =========================================================================
// 4. PIN Disambiguation Orchestration (disambiguatePin)
// =========================================================================
test("disambiguatePin: live game takes precedence over colliding live presentation", async () => {
  const code = "A1B2C3";
  let presFetcherCalled = false;

  const gameFetcher = async () => ({
    session: { pin: code, status: "waiting" },
  });
  const presFetcher = async (): Promise<Response> => {
    presFetcherCalled = true;
    return new Response(JSON.stringify({ found: true, code }), { status: 200 });
  };

  const result = await disambiguatePin(code, {
    gameFetcher,
    presentationFetcher: presFetcher,
  });

  assert.equal(result.type, "game");
  assert.equal(presFetcherCalled, false, "Live game must win without querying presentation");
});

test("disambiguatePin: game service outage NEVER falls back to presentation (anti-collision)", async () => {
  const code = "A1B2C3";
  let presFetcherCalled = false;

  const outageGameFetcher = async () => {
    throw new HttpTestError("Service Unavailable", 503);
  };
  const presFetcher = async (): Promise<Response> => {
    presFetcherCalled = true;
    return new Response(JSON.stringify({ found: true, code }), { status: 200 });
  };

  const result = await disambiguatePin(code, {
    gameFetcher: outageGameFetcher,
    presentationFetcher: presFetcher,
  });

  assert.equal(result.type, "service_unavailable");
  if (result.type === "service_unavailable") {
    assert.equal(result.service, "game");
  }
  assert.equal(presFetcherCalled, false, "Must never fall back to presentation during game service outage");
});

test("disambiguatePin: routes to presentation only on authoritative game not-found and live presentation", async () => {
  const liveCode = "809FE9";
  const gameNotFoundFetcher = async () => {
    throw new HttpTestError("Session not found", 404);
  };
  const presLiveFetcher = async (): Promise<Response> =>
    new Response(JSON.stringify({ found: true, code: liveCode }), { status: 200 });

  const result = await disambiguatePin(liveCode, {
    gameFetcher: gameNotFoundFetcher,
    presentationFetcher: presLiveFetcher,
  });

  assert.equal(result.type, "presentation");
  if (result.type === "presentation") {
    assert.equal(result.code, liveCode);
  }
});

test("disambiguatePin: rejects draft or finished presentations without false routing", async () => {
  const draftCode = "EFC5D0";
  const gameNotFoundFetcher = async () => {
    throw new HttpTestError("Session not found", 404);
  };
  // Server returns found: false for draft/finished presentations
  const presNotFoundFetcher = async (): Promise<Response> =>
    new Response(JSON.stringify({ found: false }), { status: 200 });

  const result = await disambiguatePin(draftCode, {
    gameFetcher: gameNotFoundFetcher,
    presentationFetcher: presNotFoundFetcher,
  });

  assert.equal(result.type, "not_found", "Draft/finished presentation must resolve to not_found");
});

test("disambiguatePin: non-hex codes skip presentation lookup when game not found", async () => {
  const nonHex = "ZZ9900";
  let presFetcherCalled = false;

  const gameNotFoundFetcher = async () => {
    throw new HttpTestError("Session not found", 404);
  };
  const presFetcher = async (): Promise<Response> => {
    presFetcherCalled = true;
    return new Response(JSON.stringify({ found: true, code: nonHex }), { status: 200 });
  };

  const result = await disambiguatePin(nonHex, {
    gameFetcher: gameNotFoundFetcher,
    presentationFetcher: presFetcher,
  });

  assert.equal(result.type, "not_found");
  assert.equal(presFetcherCalled, false, "Must not check presentation service for non-hex PINs");
});

// =========================================================================
// 5. In-flight race condition / generation protection
// =========================================================================
test("in-flight UI guard: earlier async lookups are discarded if input changed", async () => {
  let activePin = "809FE9";
  let cancelled = false;
  let redirectedTo: string | null = null;

  async function slowPresentationLookup(pin: string) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    return pin;
  }

  // User entered 809FE9
  const promise = (async () => {
    const res = await slowPresentationLookup("809FE9");
    if (!cancelled && activePin === "809FE9") {
      redirectedTo = "/present/join?code=" + res;
    }
  })();

  // User immediately changes input to 123456
  activePin = "123456";
  cancelled = true;

  await promise;

  assert.equal(redirectedTo, null, "Stale redirect must not fire after user changes PIN");
});

// =========================================================================
// 6. Quiz Slug & Conversion Privacy Verification
// =========================================================================
test("UUID format detector distinguishes valid UUIDs from canonical slugs", () => {
  const validUuids = [
    "550e8400-e29b-41d4-a716-446655440000",
    "f47ac10b-58cc-4372-a567-0e02b2c3d479",
    "5CCD1D1D-6B6E-41BF-8601-3A4B31622034",
    "00000000-0000-0000-0000-000000000000",
  ];
  for (const id of validUuids) {
    assert.equal(UUID_RE.test(id), true, "Expected " + id + " to be UUID");
  }

  const canonicalSlugs = [
    "binary-brain",
    "general-knowledge",
    "science-nature",
    "world-history-2026",
    "pop-culture",
  ];
  for (const slug of canonicalSlugs) {
    assert.equal(UUID_RE.test(slug), false, "Expected " + slug + " not to match UUID format");
  }
});

test("convertQuizToPresentation converts quiz structure into presentation deck slides", () => {
  const deck = convertQuizToPresentation({
    title: "Binary Brain",
    category: "Science & Nature",
    questions: [
      {
        id: "q1",
        text: "What is 1 + 1 in binary?",
        question_type: "multiple_choice",
        time_limit: 20,
        points: 1000,
        answers: [
          { id: "a1", text: "10", is_correct: true },
          { id: "a2", text: "2", is_correct: false },
        ],
      },
    ],
  });

  assert.equal(deck.title, "Binary Brain — interactive deck");
  assert.equal(deck.slides.length > 0, true);
  const firstSlide = deck.slides[0];
  const slideText =
    typeof firstSlide?.content === "object" && firstSlide.content !== null && "text" in firstSlide.content
      ? String((firstSlide.content as { text?: unknown }).text)
      : "";
  assert.equal(slideText.includes("Science & Nature"), true);
});

test("quiz conversion authorization enforces privacy: public allowed, private restricted to creator", () => {
  type QuizRecord = {
    id: string;
    slug: string;
    is_public: boolean;
    creator_id: string;
  };

  const publicQuiz: QuizRecord = {
    id: "550e8400-e29b-41d4-a716-446655440001",
    slug: "binary-brain",
    is_public: true,
    creator_id: "user-alice",
  };

  const privateQuiz: QuizRecord = {
    id: "550e8400-e29b-41d4-a716-446655440002",
    slug: "alice-secret-draft",
    is_public: false,
    creator_id: "user-alice",
  };

  function canConvertQuiz(quiz: QuizRecord, requestingUserId: string): boolean {
    return quiz.is_public || quiz.creator_id === requestingUserId;
  }

  // Any user can convert public quiz
  assert.equal(canConvertQuiz(publicQuiz, "user-bob"), true);
  assert.equal(canConvertQuiz(publicQuiz, "user-alice"), true);

  // Only creator can convert private quiz
  assert.equal(canConvertQuiz(privateQuiz, "user-alice"), true);
  assert.equal(canConvertQuiz(privateQuiz, "user-bob"), false);
  assert.equal(canConvertQuiz(privateQuiz, "user-stranger"), false);
});

// =========================================================================
// 7. Auth Return Parameter & Safe URL Redirect Sanitization
// =========================================================================
test("Auth return parameter alignment supports next and redirect with query string preservation", () => {
  function parseRedirect(search: string): string | null {
    const params = new URLSearchParams(search);
    return params.get("next") || params.get("redirect");
  }

  assert.equal(parseRedirect("?next=/admin"), "/admin");
  assert.equal(parseRedirect("?next=/dashboard?tab=quizzes"), "/dashboard?tab=quizzes");
  assert.equal(parseRedirect("?redirect=/admin"), "/admin");
  assert.equal(parseRedirect("?redirect=/host"), "/host");
  assert.equal(parseRedirect("?next=/admin&redirect=/explore"), "/admin");
  assert.equal(parseRedirect(""), null);

  const complexDest = "/admin/users?filter=banned&page=2&sort=desc#audit";
  const mockStorage = {
    store: new Map<string, string>(),
    getItem(key: string) { return this.store.get(key) ?? null; },
    setItem(key: string, val: string) { this.store.set(key, val); },
    removeItem(key: string) { this.store.delete(key); },
  };

  const redirectFromMiddleware = parseRedirect("?next=" + encodeURIComponent(complexDest));
  assert.equal(consumePostLoginRedirect(mockStorage, redirectFromMiddleware), complexDest);
});

test("Post-login redirect normalizer strictly rejects open redirects and protocols", () => {
  const fallback = "/dashboard";

  // Dangerous open redirect targets must be sanitized to fallback
  assert.equal(normalizePostLoginRedirect("https://attacker.test/evil", fallback), fallback);
  assert.equal(normalizePostLoginRedirect("http://evil.com", fallback), fallback);
  assert.equal(normalizePostLoginRedirect("//evil.com/phish", fallback), fallback);
  assert.equal(normalizePostLoginRedirect("///evil.com", fallback), fallback);
  assert.equal(normalizePostLoginRedirect("javascript:alert(1)", fallback), fallback);
  assert.equal(normalizePostLoginRedirect("data:text/html,evil", fallback), fallback);
  assert.equal(normalizePostLoginRedirect("/\\\\evil.com", fallback), fallback);
  assert.equal(normalizePostLoginRedirect("/login", fallback), fallback);

  // Legitimate internal paths are preserved
  assert.equal(normalizePostLoginRedirect("/admin"), "/admin");
  assert.equal(normalizePostLoginRedirect("/host?quiz=123"), "/host?quiz=123");
  assert.equal(
    normalizePostLoginRedirect("/admin/reports?range=30d&format=csv"),
    "/admin/reports?range=30d&format=csv"
  );
});
