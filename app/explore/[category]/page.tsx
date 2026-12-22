import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient as createAnonClient } from "@supabase/supabase-js";
import { ExploreQuizCard } from "@/components/explore/explore-quiz-card";
import { subjectFor } from "@/components/shared/subject-icon";
import { TopicPrint } from "@/components/shared/topic-print";
import { canonicalizeCategory, categoryVariants } from "@/lib/catalog-discovery";
import { CANONICAL_SLUG_OVERRIDES, SLUG_TO_CATEGORY } from "@/lib/category-slugs";
import { fetchExploreCreators } from "@/lib/explore-creators";
import "@/styles/explore.css";

export const revalidate = 300;

interface PageProps {
  params: Promise<{ category: string }>;
}

const fetchCategoryQuizzes = cache(async (categoryName: string) => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return { items: [], totalCount: 0, failed: true, creators: new Map() };

  const supabase = createAnonClient(url, anonKey, {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
  });
  const variants = categoryVariants(categoryName);
  const { data: quizzes, count, error } = await supabase
    .from("quizzes")
    .select("id, slug, title, category, creator_id, questions(id)", { count: "exact" })
    .in("category", variants)
    .eq("is_public", true)
    .is("archived_at", null)
    .order("plays", { ascending: false })
    .limit(48);

  const items = quizzes ?? [];
  const creators = await fetchExploreCreators(supabase, [...new Set(items.flatMap((quiz) => quiz.creator_id ? [quiz.creator_id as string] : []))]);
  return { items, totalCount: count ?? items.length, failed: Boolean(error), creators };
});

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { category: slug } = await params;
  const mappedCategory = SLUG_TO_CATEGORY[slug];
  const categoryName = mappedCategory ? canonicalizeCategory(mappedCategory) : null;

  if (!categoryName) return { title: "Category Not Found" };

  const { totalCount: count, failed } = await fetchCategoryQuizzes(categoryName);
  const title = `Free ${categoryName} Quizzes — Play Online | QuizWorld`;
  const description = `Play ${count} free ${categoryName.toLowerCase()} quizzes on QuizWorld. Test your knowledge with live multiplayer games or study at your own pace.`;
  const canonicalSlug = CANONICAL_SLUG_OVERRIDES[slug] ?? slug;
  const canonicalUrl = `https://www.quizworld.xyz/explore/${canonicalSlug}`;

  return {
    title,
    description,
    // An empty topic is not worth a search result; an outage must not deindex one.
    ...(!failed && count === 0 ? { robots: { index: false, follow: true } } : {}),
    alternates: { canonical: canonicalUrl },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
    },
  };
}

export default async function CategoryPage({ params }: PageProps) {
  const { category: slug } = await params;
  const mappedCategory = SLUG_TO_CATEGORY[slug];
  const categoryName = mappedCategory ? canonicalizeCategory(mappedCategory) : null;

  if (!categoryName) notFound();

  const { items, totalCount, creators } = await fetchCategoryQuizzes(categoryName);

  return (
    <div className="container explore-page">
      <Link prefetch={false} href="/explore" className="topic-back">← Back to Explore</Link>

      <header className="topic-hero">
        <div>
          <h1 className="font-display">{categoryName} Quizzes</h1>
          <p>{totalCount > 0
            ? `${totalCount} free quiz${totalCount === 1 ? "" : "zes"} to host live, play solo or study.`
            : "There are no public quizzes in this topic yet. Yours could be the first."}</p>
          <div className="topic-hero-actions">
            <Link prefetch={false} href="/create" className="btn btn-primary btn-lg">Create a Quiz</Link>
            <Link prefetch={false} href="/join" className="btn btn-secondary btn-lg">Join with a PIN</Link>
          </div>
        </div>
        <div className={`print-cover subject-tone-${subjectFor(categoryName).tone}`}>
          <TopicPrint category={categoryName} title={categoryName} id="0" priority />
        </div>
      </header>

      {items.length > 0 && <div className="grid-3 print-grid">
        {items.map((quiz) => <ExploreQuizCard key={quiz.id} quiz={quiz} creator={creators.get(quiz.creator_id)} />)}
      </div>}

      <div className="topic-more">
        <h2 className="font-display">Looking for something else?</h2>
        <Link prefetch={false} href="/explore" className="btn btn-secondary btn-lg">Browse every topic</Link>
      </div>
    </div>
  );
}
