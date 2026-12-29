import assert from "node:assert/strict";
import test from "node:test";

import { GET } from "../app/sitemap.xml/route";
import { prepareHostLogin } from "./auth/redirects";
import { categoryOrFilter } from "./catalog-discovery";
import { populatedCategorySlugs } from "./category-slugs";
import { fetchExploreCreators } from "./explore-creators";

async function sitemapWith(
  respond: (url: string, init?: RequestInit) => Response,
  env: { url?: string; key?: string } = { url: "https://example.supabase.co", key: "anon-key" },
) {
  const realFetch = globalThis.fetch;
  const realError = console.error;
  const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const prevKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const requests: { url: string; init?: RequestInit }[] = [];

  if (env.url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  else process.env.NEXT_PUBLIC_SUPABASE_URL = env.url;
  if (env.key === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = env.key;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    requests.push({ url, init });
    return respond(url, init);
  }) as typeof fetch;
  console.error = () => {};
  try {
    const response = await GET();
    return {
      requested: requests[0]?.url ?? "",
      requests,
      xml: await response.text(),
      cache: response.headers.get("cache-control"),
      contentType: response.headers.get("content-type"),
    };
  } finally {
    globalThis.fetch = realFetch;
    console.error = realError;
    if (prevUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = prevKey;
  }
}

test("sitemap lists every public quiz, trims blank slugs, and XML-escapes locations", async () => {
  const { requested, xml, cache, contentType } = await sitemapWith(() => Response.json([
    { id: "a1", slug: "star-spotting", category: "Celebrities" },
    { id: "b2", slug: "   ", category: "Music" },
    { id: "c3", slug: "newton's-laws", category: "Science & Nature" },
  ]));
  // The production table has no such column; asking for it fails the whole read.
  assert.doesNotMatch(requested, /updated_at/);
  for (const path of [
    "/quiz/star-spotting",
    "/study/star-spotting",
    "/quiz/b2",
    "/study/b2",
    "/quiz/newton&apos;s-laws",
    "/study/newton&apos;s-laws",
    "/explore/music",
    "/explore/science-and-nature",
  ]) {
    assert.ok(xml.includes(`<loc>https://www.quizworld.xyz${path}</loc>`), path);
  }
  assert.ok(!xml.includes("/explore/history"), "empty topics are left out");
  assert.match(cache ?? "", /max-age=3600/);
  assert.equal(contentType, "application/xml; charset=utf-8");
});

test("sitemap paginates past Supabase's 1,000-row limit and handles exact multiples (HTTP 416)", async () => {
  let page = 0;
  const { requests, xml, cache } = await sitemapWith(() => {
    page += 1;
    if (page === 1) {
      return Response.json(
        Array.from({ length: 1000 }, (_, i) => ({ id: `id-${i}`, slug: `quiz-${i}`, category: "History" })),
      );
    }
    return Response.json([{ id: "id-1000", slug: "quiz-1000", category: "Sports" }]);
  });
  assert.equal(requests.length, 2);
  assert.equal((requests[0].init?.headers as Record<string, string>).Range, "0-999");
  assert.equal((requests[1].init?.headers as Record<string, string>).Range, "1000-1999");
  assert.ok(xml.includes("/quiz/quiz-0"));
  assert.ok(xml.includes("/quiz/quiz-1000"));
  assert.ok(xml.includes("/explore/sports"));
  assert.match(cache ?? "", /max-age=3600/);

  let exactCalls = 0;
  const exact = await sitemapWith(() => {
    exactCalls += 1;
    if (exactCalls === 1) {
      return Response.json(
        Array.from({ length: 1000 }, (_, i) => ({ id: `ex-${i}`, slug: `exact-${i}`, category: "Music" })),
      );
    }
    return new Response("Range Not Satisfiable", { status: 416 });
  });
  assert.equal(exactCalls, 2);
  assert.ok(exact.xml.includes("/quiz/exact-999"));
  assert.match(exact.cache ?? "", /max-age=3600/);
});

test("a failed catalogue read or missing env keeps static pages and is never cached", async () => {
  const { xml, cache } = await sitemapWith(() => new Response("{}", { status: 400 }));
  assert.ok(xml.includes("<loc>https://www.quizworld.xyz/explore</loc>"));
  assert.ok(xml.includes("/explore/history"));
  assert.equal(cache, "no-store");

  const missingEnv = await sitemapWith(
    () => { throw new Error("fetch should not be called without Supabase env"); },
    { url: undefined, key: undefined },
  );
  assert.equal(missingEnv.requests.length, 0);
  assert.equal(missingEnv.cache, "no-store");
  assert.ok(missingEnv.xml.includes("<loc>https://www.quizworld.xyz/explore</loc>"));
});

test("category landing pages are canonical, populated, and matched case-insensitively", () => {
  const slugs = populatedCategorySlugs(["math", "MOVIES", null]);
  assert.ok(slugs.includes("movies"));
  assert.ok(slugs.includes("mathematics"));
  assert.ok(!slugs.includes("programming"));
  assert.equal(new Set(slugs).size, slugs.length);

  assert.equal(categoryOrFilter("Science & Nature"), 'category.ilike."Science & Nature"');
  assert.equal(categoryOrFilter("Mathematics"), 'category.ilike."Math",category.ilike."Mathematics"');
});

test("fetchExploreCreators skips empty id queries and prepareHostLogin tolerates null storage", async () => {
  let called = false;
  const fakeClient = {
    from() {
      called = true;
      throw new Error("should not query profiles for empty ids");
    },
  } as unknown as Parameters<typeof fetchExploreCreators>[0];

  const creators = await fetchExploreCreators(fakeClient, []);
  assert.equal(called, false);
  assert.equal(creators.size, 0);

  assert.equal(prepareHostLogin(null, "abc", "team"), "/login?next=%2Fhost%3Fquiz%3Dabc%26mode%3Dteam");
});
