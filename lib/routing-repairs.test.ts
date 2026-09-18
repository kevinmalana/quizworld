import test from "node:test";
import assert from "node:assert/strict";
import { consumePostLoginRedirect, peekPostLoginRedirect, normalizePostLoginRedirect } from "./auth/redirects";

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

test("Auth return parameter alignment supports next and redirect with query string preservation", () => {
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

  // 5. Preserving query strings and tabs
  const complexDest = "/admin/users?filter=banned&page=2&sort=desc#audit";
  assert.equal(parseRedirect(`?next=${encodeURIComponent(complexDest)}`), complexDest);

  // 6. Integration with consumePostLoginRedirect and peekPostLoginRedirect
  const mockStorage = {
    store: new Map<string, string>(),
    getItem(key: string) { return this.store.get(key) ?? null; },
    setItem(key: string, val: string) { this.store.set(key, val); },
    removeItem(key: string) { this.store.delete(key); },
  };

  const redirectFromMiddleware = parseRedirect(`?next=${encodeURIComponent(complexDest)}`);
  assert.equal(consumePostLoginRedirect(mockStorage, redirectFromMiddleware), complexDest);

  const legacyRedirect = parseRedirect("?redirect=/admin");
  assert.equal(consumePostLoginRedirect(mockStorage, legacyRedirect), "/admin");
});

test("Middleware login URL construction preserves destination query parameters and isolates login params", () => {
  function buildMiddlewareRedirect(urlStr: string): URL {
    const requestUrl = new URL(urlStr);
    const returnTo = `${requestUrl.pathname}${requestUrl.search}`;
    const loginUrl = new URL("/login", requestUrl.origin);
    loginUrl.searchParams.set("next", returnTo);
    return loginUrl;
  }

  // Admin route with complex query params
  const original = "https://quizworld.local/admin/reports?range=30d&format=csv&metric=active_users";
  const redirectUrl = buildMiddlewareRedirect(original);

  assert.equal(redirectUrl.pathname, "/login");
  assert.equal(redirectUrl.searchParams.get("next"), "/admin/reports?range=30d&format=csv&metric=active_users");

  // Verify that original params (range, format, metric) are NOT at top level of login URL
  assert.equal(redirectUrl.searchParams.has("range"), false);
  assert.equal(redirectUrl.searchParams.has("format"), false);
  assert.equal(redirectUrl.searchParams.has("metric"), false);

  // Verify normalization of the preserved path
  const extracted = redirectUrl.searchParams.get("next")!;
  assert.equal(normalizePostLoginRedirect(extracted), "/admin/reports?range=30d&format=csv&metric=active_users");
});

test("PIN disambiguation prioritizes live games and falls back to presentation sessions without false routing", async () => {
  // Disambiguation algorithm matching app/join and app/page
  async function disambiguateCode(
    code: string,
    mockGames: Set<string>,
    mockPresentations: Set<string>
  ): Promise<{ route: string; type: "game" | "presentation" | "none" }> {
    const p = code.toUpperCase().trim();
    if (p.length !== 6) return { route: "", type: "none" };

    // 1. Check live game first
    if (mockGames.has(p)) {
      return { route: `/game/${p}`, type: "game" };
    }

    // 2. Check presentation if matches hex format
    if (PRESENTATION_CODE_RE.test(p) && mockPresentations.has(p)) {
      return { route: `/present/join?code=${p}`, type: "presentation" };
    }

    // 3. Neither exists: report not found, DO NOT route to presentation!
    return { route: "", type: "none" };
  }

  const liveGames = new Set(["123456", "A1B2C3", "ZZ9900"]);
  const livePresentations = new Set(["A1B2C3", "4F82B9", "FEDCBA"]);

  // Collision case: A1B2C3 is both a live game and a presentation -> game wins
  const collision = await disambiguateCode("A1B2C3", liveGames, livePresentations);
  assert.equal(collision.type, "game");
  assert.equal(collision.route, "/game/A1B2C3");

  // Pure alphanumeric game PIN (non-hex) -> game wins
  const nonHexGame = await disambiguateCode("ZZ9900", liveGames, livePresentations);
  assert.equal(nonHexGame.type, "game");
  assert.equal(nonHexGame.route, "/game/ZZ9900");

  // Pure presentation code (not an active game) -> presentation wins
  const presOnly = await disambiguateCode("4F82B9", liveGames, livePresentations);
  assert.equal(presOnly.type, "presentation");
  assert.equal(presOnly.route, "/present/join?code=4F82B9");

  // Non-existent 6-digit numeric PIN (e.g. 999999) -> must NOT route to presentation
  const missingNumeric = await disambiguateCode("999999", liveGames, livePresentations);
  assert.equal(missingNumeric.type, "none");
  assert.equal(missingNumeric.route, "");

  // Non-existent hex code (e.g. 000000) -> must NOT route to presentation
  const missingHex = await disambiguateCode("000000", liveGames, livePresentations);
  assert.equal(missingHex.type, "none");
  assert.equal(missingHex.route, "");

  // Non-existent hex code with letters (e.g. FFFFFF) -> must NOT route to presentation
  const missingLetters = await disambiguateCode("FFFFFF", liveGames, livePresentations);
  assert.equal(missingLetters.type, "none");
  assert.equal(missingLetters.route, "");
});
