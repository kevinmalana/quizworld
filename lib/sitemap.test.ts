import assert from "node:assert/strict";
import test from "node:test";

import { GET } from "../app/sitemap.xml/route";
import { populatedCategorySlugs } from "./category-slugs";

async function sitemapWith(respond: (url: string) => Response) {
  const realFetch = globalThis.fetch;
  const realError = console.error;
  let requested = "";
  globalThis.fetch = (async (input: RequestInfo | URL) => { requested = String(input); return respond(requested); }) as typeof fetch;
  console.error = () => {};
  try {
    const response = await GET();
    return { requested, xml: await response.text(), cache: response.headers.get("cache-control") };
  } finally {
    globalThis.fetch = realFetch;
    console.error = realError;
  }
}

test("sitemap lists every public quiz and its study page", async () => {
  const { requested, xml, cache } = await sitemapWith(() => Response.json([
    { id: "a1", slug: "star-spotting", category: "Celebrities" },
    { id: "b2", slug: null, category: "Music" },
  ]));
  // The production table has no such column; asking for it fails the whole read.
  assert.doesNotMatch(requested, /updated_at/);
  for (const path of ["/quiz/star-spotting", "/study/star-spotting", "/quiz/b2", "/study/b2", "/explore/music"]) {
    assert.ok(xml.includes(`<loc>https://www.quizworld.xyz${path}</loc>`), path);
  }
  assert.ok(!xml.includes("/explore/history"), "empty topics are left out");
  assert.match(cache ?? "", /max-age=3600/);
});

test("a failed catalogue read keeps the static pages and is never cached", async () => {
  const { xml, cache } = await sitemapWith(() => new Response("{}", { status: 400 }));
  assert.ok(xml.includes("<loc>https://www.quizworld.xyz/explore</loc>"));
  assert.ok(xml.includes("/explore/history"));
  assert.equal(cache, "no-store");
});

test("category landing pages are canonical and populated", () => {
  const slugs = populatedCategorySlugs(["Math", "Movies", null]);
  assert.ok(slugs.includes("movies"));
  assert.ok(!slugs.includes("programming"));
  assert.equal(new Set(slugs).size, slugs.length);
});
