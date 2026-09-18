import test from "node:test";
import assert from "node:assert/strict";
import { consumePostLoginRedirect, peekPostLoginRedirect } from "./auth/redirects";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRESENTATION_CODE_RE = /^[0-9A-F]{6}$/i;

test("UUID format detector distinguishes valid UUIDs from canonical slugs", () => {
  const validUuids = [
    "550e8400-e29b-41d4-a716-446655440000",
    "f47ac10b-58cc-4372-a567-0e02b2c3d479",
    "5CCD1D1D-6B6E-41BF-8601-3A4B31622034",
    "00000000-0000-0000-0000-000000000000",
  ];
  for (const id of validUuids) {
    assert.equal(UUID_RE.test(id), true, `Expected ${id} to be recognized as UUID`);
  }

  const slugsAndInvalidIds = [
    "binary-brain",
    "general-knowledge",
    "not-a-quiz",
    "world-capitals-2026",
    "123456",
    "invalid-uuid-format",
    "550e8400-e29b-41d4-a716-44665544000", // 1 char short
    "550e8400-e29b-41d4-a716-4466554400000", // 1 char long
    "550e8400-e29b-41d4-a716-44665544000g", // non-hex 'g'
    "",
  ];
  for (const slug of slugsAndInvalidIds) {
    assert.equal(UUID_RE.test(slug), false, `Expected ${slug} not to match UUID format`);
  }
});

test("Presentation code detector validates 6-character hex strings generated from Postgres MD5", () => {
  const validCodes = [
    "A1B2C3",
    "0F83E2",
    "3E5A12",
    "FFFFFF",
    "000000",
    "abcdef",
    "9b2d1f",
  ];
  for (const code of validCodes) {
    assert.equal(PRESENTATION_CODE_RE.test(code), true, `Expected ${code} to be valid presentation code format`);
  }

  const invalidCodes = [
    "ABC",       // too short
    "ABCDEFG",   // too long
    "XYZ123",    // contains X, Y, Z (non-hex)
    "GAME01",    // contains G, M (non-hex)
    "TESTPIN",   // 7 characters, non-hex
    "",
  ];
  for (const code of invalidCodes) {
    assert.equal(PRESENTATION_CODE_RE.test(code), false, `Expected ${code} to be rejected as presentation code`);
  }
});

test("Auth return parameter alignment supports next and redirect for backward compatibility", () => {
  function parseRedirect(search: string): string | null {
    const params = new URLSearchParams(search);
    return params.get("next") || params.get("redirect");
  }

  // 1. Next parameter (standard aligned parameter)
  assert.equal(parseRedirect("?next=/admin"), "/admin");
  assert.equal(parseRedirect("?next=/dashboard?tab=quizzes"), "/dashboard?tab=quizzes");

  // 2. Redirect parameter (backward compatibility)
  assert.equal(parseRedirect("?redirect=/admin"), "/admin");
  assert.equal(parseRedirect("?redirect=/host"), "/host");

  // 3. Next takes precedence if both are present
  assert.equal(parseRedirect("?next=/admin&redirect=/explore"), "/admin");

  // 4. Missing parameters
  assert.equal(parseRedirect(""), null);
  assert.equal(parseRedirect("?other=val"), null);

  // 5. Integration with consumePostLoginRedirect and peekPostLoginRedirect
  const mockStorage = {
    store: new Map<string, string>(),
    getItem(key: string) { return this.store.get(key) ?? null; },
    setItem(key: string, val: string) { this.store.set(key, val); },
    removeItem(key: string) { this.store.delete(key); },
  };

  const redirectFromMiddleware = parseRedirect("?next=/admin");
  assert.equal(consumePostLoginRedirect(mockStorage, redirectFromMiddleware), "/admin");

  const legacyRedirect = parseRedirect("?redirect=/admin");
  assert.equal(consumePostLoginRedirect(mockStorage, legacyRedirect), "/admin");
});

test("PIN disambiguation prioritizes live games and falls back to presentation sessions", async () => {
  // Simulate disambiguation logic
  async function disambiguateCode(
    code: string,
    mockGames: Set<string>,
    mockPresentations: Set<string>
  ): Promise<{ route: string; type: "game" | "presentation" | "none" }> {
    const p = code.toUpperCase().trim();
    if (p.length !== 6) throw new Error("Invalid length");

    // 1. Check game first
    if (mockGames.has(p)) {
      return { route: `/game/${p}`, type: "game" };
    }

    // 2. Check presentation if matches hex format
    if (PRESENTATION_CODE_RE.test(p) && mockPresentations.has(p)) {
      return { route: `/present/join?code=${p}`, type: "presentation" };
    }

    return { route: "", type: "none" };
  }

  const liveGames = new Set(["123456", "A1B2C3", "ZZ9900"]);
  const livePresentations = new Set(["A1B2C3", "4F82B9", "FEDCBA"]);

  // Hex code that is a live game (collision case): game wins
  const collisionResult = await disambiguateCode("A1B2C3", liveGames, livePresentations);
  assert.equal(collisionResult.type, "game");
  assert.equal(collisionResult.route, "/game/A1B2C3");

  // Pure alphanumeric game PIN (non-hex): game wins
  const nonHexGame = await disambiguateCode("ZZ9900", liveGames, livePresentations);
  assert.equal(nonHexGame.type, "game");

  // Hex code that is only a presentation: routes to presentation
  const presentationResult = await disambiguateCode("4F82B9", liveGames, livePresentations);
  assert.equal(presentationResult.type, "presentation");
  assert.equal(presentationResult.route, "/present/join?code=4F82B9");

  // Hex code that exists in neither: not found
  const notFoundResult = await disambiguateCode("000000", liveGames, livePresentations);
  assert.equal(notFoundResult.type, "none");
});
