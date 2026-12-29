"use client";

import { useState } from "react";
import Link from "next/link";
import { TopicPrint } from "@/components/shared/topic-print";
import { subjectFor } from "@/components/shared/subject-icon";
import { catalogQuestionCount, type CatalogRow } from "@/lib/catalog-discovery";
import type { ExploreCreator } from "@/lib/explore-creators";

export function ExploreQuizCard({ quiz, creator, onNavigate, priority = false }: {
  quiz: Pick<CatalogRow, "id" | "title" | "category" | "questions"> & { slug: string | null; creator_id?: string | null; question_count?: number };
  creator?: ExploreCreator;
  onNavigate?: () => void;
  priority?: boolean;
}) {
  const identifier = quiz.slug || quiz.id;
  const [shareCopied, setShareCopied] = useState(false);

  function handleShare(e: React.MouseEvent) {
    e.preventDefault();
    const url = `https://www.quizworld.xyz/quiz/${identifier}`;
    const shareData = { title: quiz.title, text: `Check out "${quiz.title}" on QuizWorld!`, url };
    const doShare = async () => {
      // Use native share sheet on mobile if available
      if (typeof navigator.share === "function" && navigator.canShare?.(shareData)) {
        try { await navigator.share(shareData); return; } catch { /* user dismissed — no feedback needed */ return; }
      }
      // Fall back to clipboard copy
      try {
        await navigator.clipboard.writeText(url);
      } catch {
        const el = document.createElement("textarea");
        el.value = url;
        el.style.cssText = "position:fixed;top:-9999px;left:-9999px";
        document.body.appendChild(el);
        el.select();
        document.execCommand("copy");
        document.body.removeChild(el);
      }
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2000);
    };
    void doShare();
  }

  const questionCount = catalogQuestionCount(quiz);
  return (
    <article className={`card explore-quiz-card print-card subject-tone-${subjectFor(quiz.category).tone}`}>
      <div className="print-cover"><TopicPrint category={quiz.category} title={quiz.title} id={quiz.id} priority={priority} /></div>
      <div className="print-body">
        <p className="print-category">{quiz.category}</p>
        <h3 className="font-display explore-quiz-title"><Link prefetch={false} href={`/quiz/${identifier}`} onNavigate={onNavigate}>{quiz.title}</Link></h3>
        <p className="explore-quiz-meta">
          <span>{questionCount} {questionCount === 1 ? "question" : "questions"}</span>
          {(creator || !quiz.creator_id) && <span className="explore-quiz-creator-name">
            {creator?.username
              ? <>by <Link prefetch={false} href={`/u/${creator.username}`} onNavigate={onNavigate}>{creator.name}</Link></>
              : creator ? `by ${creator.name}` : "Anonymous"}
          </span>}
        </p>
      </div>
      <div className="explore-quiz-actions">
        <Link prefetch={false} href={`/host?quiz=${quiz.id}`} onNavigate={onNavigate} className="btn btn-primary explore-quiz-action-host">Host</Link>
        <Link prefetch={false} href={`/solo/${quiz.id}`} onNavigate={onNavigate} className="btn btn-secondary">Play solo</Link>
      </div>
      <details className="explore-quiz-options">
        <summary>More options</summary>
        <div className="explore-quiz-secondary-actions">
          <Link prefetch={false} href={`/quiz/${identifier}`} onNavigate={onNavigate} className="btn btn-secondary btn-compact">View details</Link>
          <Link prefetch={false} href={`/study/${identifier}`} onNavigate={onNavigate} className="btn btn-secondary btn-compact">Study</Link>
          <button onClick={handleShare} className="btn btn-secondary btn-compact" title={shareCopied ? "Link copied!" : "Share quiz link"}>
            {shareCopied ? "Copied" : "Share"}
          </button>
        </div>
      </details>
    </article>
  );
}
