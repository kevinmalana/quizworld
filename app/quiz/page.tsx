import type { Metadata } from "next";
import Link from "next/link";
import { ExploreQuizCard } from "@/components/explore/explore-quiz-card";
import "@/styles/explore.css";

export const metadata: Metadata = {
  title: "Free Online Quizzes — Play Live or Study | QuizWorld",
  description:
    "Browse free quizzes on QuizWorld. Play live multiplayer games with friends or study solo. No sign-up needed to play.",
  alternates: { canonical: "https://www.quizworld.xyz/quiz" },
  openGraph: {
    title: "Free Online Quizzes — Play Live or Study | QuizWorld",
    description:
      "Browse free quizzes on QuizWorld. Play live multiplayer games with friends or study solo.",
    url: "https://www.quizworld.xyz/quiz",
    type: "website",
  },
};

const CATEGORIES = [
  { name: "General Knowledge", slug: "general-knowledge" },
  { name: "Science & Nature", slug: "science-and-nature" },
  { name: "History", slug: "history" },
  { name: "Technology", slug: "technology" },
  { name: "Sports", slug: "sports" },
  { name: "Music", slug: "music" },
  { name: "Movies", slug: "movies" },
  { name: "Geography", slug: "geography" },
  { name: "TV Shows", slug: "tv-shows" },
  { name: "Comics & Anime", slug: "comics-and-anime" },
  { name: "Art & Literature", slug: "art-and-literature" },
  { name: "Video Games", slug: "video-games" },
  { name: "Food & Drink", slug: "food-and-drink" },
  { name: "Mathematics", slug: "mathematics" },
];

interface QuizRow {
  id: string;
  slug: string | null;
  title: string;
  category: string;
  creator_id: string | null;
  questions: { id: string }[];
}

async function fetchFeaturedQuizzes(): Promise<QuizRow[]> {
  // 2026-08-13: skip fetching if env vars missing (CI build prerender path).
  // Without this guard, fetch() falls back to "undefined/rest/v1/..." which hangs
  // for 60s and crashes the build with "took more than 60 seconds".
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return [];
  }
  try {
    const res = await fetch(
      `${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/quizzes?is_public=eq.true&archived_at=is.null&select=id,slug,title,category,creator_id,questions(id)&order=plays.desc&limit=12`,
      {
        headers: {
          apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
          Authorization: `Bearer ${process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!}`,
        },
        next: { revalidate: 3600 },
      }
    );
    if (!res.ok) return [];
    return (await res.json()) as QuizRow[];
  } catch {
    return [];
  }
}

export default async function QuizLandingPage() {
  const quizzes = await fetchFeaturedQuizzes();

  return (
    <div className="container explore-page">
      <header className="topic-hero">
        <div>
          <h1 className="font-display">Free online quizzes</h1>
          <p>Challenge a room in a live game, race the clock on your own, or study at your own pace. You don’t need an account to play.</p>
          <div className="topic-hero-actions">
            <Link prefetch={false} href="/explore" className="btn btn-primary btn-lg">Browse all quizzes</Link>
            <Link prefetch={false} href="/join" className="btn btn-secondary btn-lg">Join with a PIN</Link>
          </div>
        </div>
        <div className="print-cover"><img className="topic-print" src="/prints/general.webp" alt="" width="720" height="427" fetchPriority="high" /></div>
      </header>

      {quizzes.length > 0 && <div className="grid-3 print-grid">
        {quizzes.map((quiz, index) => <ExploreQuizCard key={quiz.id} quiz={quiz} priority={index < 3} />)}
      </div>}

      <div className="topic-more">
        <div>
          <h2 className="font-display">Browse by topic</h2>
          <nav className="topic-links" aria-label="Quiz topics">
            {CATEGORIES.map((category) => <Link prefetch={false} key={category.slug} href={`/explore/${category.slug}`}>{category.name}</Link>)}
          </nav>
        </div>
        <Link prefetch={false} href="/create" className="btn btn-primary btn-lg">Create a Quiz</Link>
      </div>
    </div>
  );
}
