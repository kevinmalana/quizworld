import { NextResponse } from "next/server";
import { CANONICAL_SLUG_OVERRIDES, SLUG_TO_CATEGORY, populatedCategorySlugs } from "@/lib/category-slugs";

const BASE_URL = "https://www.quizworld.xyz";

const STATIC_PAGES = [
  { path: "", priority: "1.0", changefreq: "daily" },
  { path: "/ai", priority: "0.9", changefreq: "weekly" },
  { path: "/explore", priority: "0.9", changefreq: "daily" },
  { path: "/quiz", priority: "0.9", changefreq: "daily" },
  { path: "/study", priority: "0.8", changefreq: "weekly" },
  { path: "/join", priority: "0.7", changefreq: "monthly" },
  { path: "/aws-practice-test", priority: "0.8", changefreq: "weekly" },
  { path: "/kahoot-alternative", priority: "0.8", changefreq: "weekly" },
  { path: "/terms", priority: "0.3", changefreq: "monthly" },
  { path: "/privacy", priority: "0.3", changefreq: "monthly" },
];

type SitemapQuiz = { id: string; slug: string | null; category: string | null };

const PAGE_SIZE = 1000;
const MAX_SITEMAP_QUIZZES = 20000;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Null means the catalogue could not be read, which is not the same as empty. */
async function fetchPublicQuizzes(): Promise<SitemapQuiz[] | null> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !key) {
    console.error("[sitemap] Supabase environment variables are missing");
    return null;
  }

  const all: SitemapQuiz[] = [];
  try {
    // `quizzes` has no updated_at column: requesting one fails the whole read.
    // Paginate in 1,000-row chunks so Supabase's PostgREST max-rows limit never truncates the sitemap.
    for (let offset = 0; offset < MAX_SITEMAP_QUIZZES; offset += PAGE_SIZE) {
      const res = await fetch(
        `${supabaseUrl}/rest/v1/quizzes?is_public=eq.true&archived_at=is.null&select=id,slug,category&order=id.asc`,
        {
          headers: {
            apikey: key,
            Authorization: `Bearer ${key}`,
            "Range-Unit": "items",
            Range: `${offset}-${offset + PAGE_SIZE - 1}`,
          },
          next: { revalidate: 3600 },
        },
      );
      if (res.status === 416 && offset > 0) break;
      if (!res.ok) {
        console.error(`[sitemap] quiz catalogue read failed with status ${res.status}`);
        return null;
      }
      const batch = (await res.json()) as SitemapQuiz[];
      all.push(...batch);
      if (batch.length < PAGE_SIZE) break;
    }
    return all;
  } catch {
    console.error("[sitemap] quiz catalogue read failed");
  }
  return null;
}

export async function GET() {
  const quizzes = await fetchPublicQuizzes();
  const categorySlugs = quizzes
    ? populatedCategorySlugs(quizzes.map((quiz) => quiz.category))
    : Object.keys(SLUG_TO_CATEGORY).filter((slug) => !(slug in CANONICAL_SLUG_OVERRIDES));

  const pages = [
    ...STATIC_PAGES,
    ...categorySlugs.map((slug) => ({ path: `/explore/${slug}`, priority: "0.8", changefreq: "weekly" })),
    ...(quizzes ?? []).flatMap((quiz) => {
      const identifier = quiz.slug?.trim() || quiz.id;
      return ["quiz", "study"].map((kind) => (
        { path: `/${kind}/${encodeURIComponent(identifier)}`, priority: "0.8", changefreq: "weekly" }
      ));
    }),
  ];

  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map((page) => `  <url>
    <loc>${escapeXml(`${BASE_URL}${page.path}`)}</loc>
    <changefreq>${page.changefreq}</changefreq>
    <priority>${page.priority}</priority>
  </url>`).join("\n")}
</urlset>`;

  return new NextResponse(sitemap, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      // Do not let a failed read replace the full sitemap for an hour.
      "Cache-Control": quizzes ? "public, max-age=3600, s-maxage=3600" : "no-store",
    },
  });
}
