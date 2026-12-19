import type { Metadata } from "next";
import Link from "next/link";
import { TopicPrint } from "@/components/shared/topic-print";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { CATEGORY_EMOJIS } from "@/lib/shared";
import { playCountTitle } from "@/lib/catalog-metrics";
import { QuizDetailShareButton } from "./QuizDetailShareButton";
import { QuizToPresentationButton } from "./QuizToPresentationButton";

export const revalidate = 3600;

interface PageProps {
  params: Promise<{ id: string }>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function fetchQuiz(supabase: Awaited<ReturnType<typeof createClient>>, idOrSlug: string) {
  if (UUID_RE.test(idOrSlug)) {
    return supabase.from("quizzes").select("*, questions(*)").eq("id", idOrSlug).eq("is_public", true).is("archived_at", null).single();
  }
  return supabase.from("quizzes").select("*, questions(*)").eq("slug", idOrSlug).eq("is_public", true).is("archived_at", null).single();
}

async function fetchQuizMeta(supabase: Awaited<ReturnType<typeof createClient>>, idOrSlug: string) {
  if (UUID_RE.test(idOrSlug)) {
    return supabase.from("quizzes").select("id, slug, title, category, questions(id)").eq("id", idOrSlug).eq("is_public", true).is("archived_at", null).single();
  }
  return supabase.from("quizzes").select("id, slug, title, category, questions(id)").eq("slug", idOrSlug).eq("is_public", true).is("archived_at", null).single();
}

interface PageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const supabase = await createClient();
  const { data: quiz } = await fetchQuizMeta(supabase, id);

  if (!quiz) return { title: "Quiz Not Found" };

  const qCount = Array.isArray(quiz.questions) ? quiz.questions.length : 0;
  const category = quiz.category as string | null;
  const title = quiz.title as string;
  const slug = (quiz.slug as string | null) || quiz.id;
  const pageTitle = `${title} — Free ${category ? category + " " : ""}Quiz (${qCount} Questions)`;
  const description = `Test your knowledge with this free ${qCount}-question quiz on ${title}. Play live with friends or study solo on QuizWorld.`;
  const canonicalUrl = `https://www.quizworld.xyz/quiz/${slug}`;
  const emoji = CATEGORY_EMOJIS[category ?? ""] || "🧠";
  const ogImageUrl = `https://www.quizworld.xyz/api/og?title=${encodeURIComponent(title)}&category=${encodeURIComponent(category || "")}&count=${qCount}&emoji=${encodeURIComponent(emoji)}`;

  return {
    title: pageTitle,
    description,
    alternates: { canonical: canonicalUrl },
    openGraph: {
      title: pageTitle,
      description,
      url: canonicalUrl,
      type: "website",
      images: [{ url: ogImageUrl, width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: "summary_large_image",
      title: pageTitle,
      description,
      images: [ogImageUrl],
    },
  };
}

export default async function QuizDetailPage({ params }: PageProps) {
  const { id } = await params;
  const supabase = await createClient();

  const { data: quiz } = await fetchQuiz(supabase, id);

  if (!quiz) notFound();

  // 301 redirect: if accessed by UUID and a slug exists, redirect to slug URL
  const slug = quiz.slug as string | null;
  if (UUID_RE.test(id) && slug) {
    redirect(`/quiz/${slug}`);
  }

  // Fetch creator profile
  const { data: profile } = quiz.creator_id
    ? await supabase
        .from("profiles")
        .select("display_name, avatar, total_xp, username")
        .eq("id", quiz.creator_id)
        .single()
    : { data: null };

  const questions: { id: string; text: string; order_index?: number | null }[] = Array.isArray(quiz.questions)
    ? [...quiz.questions].sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0))
    : [];
  const previewQuestions = questions.slice(0, 3);
  const creatorName =
    (profile as { display_name?: string } | null)?.display_name || "Anonymous";
  const rawAvatar = (profile as { avatar?: string } | null)?.avatar || "👤";
  const creatorAvatar = rawAvatar;
  const totalXp = (profile as { total_xp?: number } | null)?.total_xp ?? 0;
  const creatorLevel = totalXp > 0 ? Math.floor(Math.sqrt(totalXp / 100)) : null;
  const creatorLevelTitle = creatorLevel !== null && creatorLevel >= 10 ? "Expert" : creatorLevel !== null && creatorLevel >= 5 ? "Regular" : null;
  const creatorUsername =
    (profile as { username?: string } | null)?.username ?? null;

  const createdDate = quiz.created_at
    ? new Date(quiz.created_at as string).toLocaleDateString("en-AU", {
        year: "numeric",
        month: "short",
        day: "numeric",
      })
    : null;

  const quizUrl = `https://quizworld.xyz/quiz/${slug || quiz.id}`;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Quiz",
    "name": quiz.title as string,
    "description": `Free ${quiz.category ?? ""} quiz with ${questions.length} questions on QuizWorld`,
    "url": `https://www.quizworld.xyz/quiz/${slug || quiz.id}`,
    "educationalLevel": "general",
    "about": {
      "@type": "Thing",
      "name": quiz.category as string,
    },
    "provider": {
      "@type": "Organization",
      "name": "QuizWorld",
      "url": "https://www.quizworld.xyz",
    },
    "hasPart": questions.slice(0, 5).map((q) => ({
      "@type": "Question",
      "name": q.text,
    })),
  };

  return (
    <div className="container quiz-detail-container">
      <script
        type="application/ld+json"
        // JSON escaping alone does not protect HTML script raw text. Escape every
        // '<' so quiz content cannot terminate the element; JSON.parse restores it.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      <div className="quiz-detail-nav">
        <Link href="/explore">← Back to Explore</Link>
        <QuizDetailShareButton quizUrl={quizUrl} quizTitle={quiz.title as string} />
      </div>
      <div className="quiz-detail-layout">
        <div className="quiz-detail-overview">
          <div className="print-cover">
            <TopicPrint category={quiz.category} title={quiz.title} id={quiz.id} priority />
          </div>
          <p className="print-category">{quiz.category && `${quiz.category} · `}{questions.length} question{questions.length !== 1 ? "s" : ""}</p>
          <h1 className="font-display quiz-detail-title">{quiz.title as string}</h1>
          <nav className="quiz-modes" aria-label="Choose how to play">
            <Link href={`/host?quiz=${quiz.id}`} className="quiz-mode quiz-mode--host">
              <span>Host Game</span><small>Share a PIN and play together</small>
            </Link>
            <Link href={`/solo/${quiz.id}`} className="quiz-mode">
              <span>Play Solo</span><small>Against the clock</small>
            </Link>
            <Link href={`/study/${quiz.id}`} className="quiz-mode">
              <span>Study Mode</span><small>At your own pace</small>
            </Link>
          </nav>
          <div className="quiz-detail-byline">
            <div className="explore-quiz-creator">
              {creatorAvatar.startsWith('http') ? (
                <img src={creatorAvatar} alt={creatorName} className="explore-quiz-creator-avatar" style={{ width: 28, height: 28, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
              ) : (
                <span className="explore-quiz-creator-avatar">{creatorAvatar}</span>
              )}
              <div className="explore-quiz-creator-info">
                <span className="explore-quiz-creator-name">
                  {creatorUsername ? (
                    <a href={`/u/${creatorUsername}`} style={{ color: "inherit", textDecoration: "none" }}>
                      {creatorName}
                    </a>
                  ) : (
                    creatorName
                  )}
                  {creatorUsername && (
                    <span className="explore-quiz-creator-handle"> @{creatorUsername}</span>
                  )}
                </span>
                {creatorLevel !== null && (
                  <span className="explore-quiz-creator-level" title={creatorLevelTitle ?? undefined}>
                    Lv {creatorLevel}{creatorLevelTitle ? ` · ${creatorLevelTitle}` : ""}
                  </span>
                )}
              </div>
            </div>
            <span title={playCountTitle(quiz.plays ?? 0)}>{(quiz.plays ?? 0).toLocaleString()} play{quiz.plays !== 1 ? "s" : ""}</span>
            {createdDate && <span>Added {createdDate}</span>}
          </div>
          <QuizToPresentationButton quizId={quiz.id as string} />
        </div>
      {/* Question preview */}
      {previewQuestions.length > 0 && (
        <div className="quiz-detail-preview">
          <h2 className="font-display quiz-preview-title">
            Preview ({previewQuestions.length} of {questions.length} questions)
          </h2>
          <ol className="quiz-preview-list">
            {previewQuestions.map((q, i) => (
              <li key={q.id}>
                <span className="quiz-preview-num" aria-hidden="true">{i + 1}</span>
                <span>{q.text}</span>
              </li>
            ))}
            {questions.length > 3 && (
              <li className="quiz-preview-more">
                <span className="quiz-preview-num" aria-hidden="true">+{questions.length - 3}</span>
                <span>more questions. Play to find out!</span>
              </li>
            )}
          </ol>
        </div>
      )}

      </div>
    </div>
  );
}