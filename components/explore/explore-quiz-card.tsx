"use client";

import { useState } from "react";
import Link from "next/link";
import { TopicPrint } from "@/components/shared/topic-print";
import { subjectFor } from "@/components/shared/subject-icon";
import { catalogQuestionCount, type CatalogRow } from "@/lib/catalog-discovery";
import { formatPlayCount, playCountTitle } from "@/lib/catalog-metrics";
import type { ExploreCreator } from "@/lib/explore-creators";
import { HostIcon } from "@/components/shared/host-icon";

export function ExploreQuizCard({ quiz, creator, onNavigate }: {
  quiz: CatalogRow & { question_count?: number };
  creator?: ExploreCreator;
  onNavigate?: () => void;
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

  return (
    <div className={`card explore-quiz-card print-card subject-tone-${subjectFor(quiz.category).tone}`}>
      <div className="print-cover"><TopicPrint category={quiz.category} title={quiz.title} id={quiz.id} /></div>
      <span className="print-category">{quiz.category}</span>

      <h3 className="font-display explore-quiz-title"><Link prefetch={false} href={`/quiz/${identifier}`} onNavigate={onNavigate}>{quiz.title}</Link></h3>

      <div className="explore-quiz-creator" hidden={!creator && !!quiz.creator_id}>
        {creator?.avatar.startsWith('http') ? (
          <img src={creator.avatar} alt="" className="explore-quiz-creator-avatar" style={{ objectFit: 'cover' }} />
        ) : (
          <span className="explore-quiz-creator-avatar" aria-hidden="true">{creator?.avatar || ""}</span>
        )}
        <div className="explore-quiz-creator-info">
          <span className="explore-quiz-creator-name">
            {creator?.username ? (
              <Link prefetch={false} href={`/u/${creator.username}`} onNavigate={onNavigate} style={{ color: "inherit", textDecoration: "none" }}>
                {creator.name}
              </Link>
            ) : creator?.name ?? (quiz.creator_id ? null : "Anonymous")}
          </span>
          {creator && (
            <span className="explore-quiz-creator-level" title={creator.levelTitle}>
              Lv {creator.level} · {creator.levelTitle}
            </span>
          )}
        </div>
      </div>

      <div className="explore-quiz-meta">
        <span className="explore-quiz-meta-item">
          <strong>{catalogQuestionCount(quiz)}</strong> {catalogQuestionCount(quiz) === 1 ? "question" : "questions"}
        </span>
        <span className="explore-quiz-meta-item" title={playCountTitle(quiz.plays)}>
          {formatPlayCount(quiz.plays)}
        </span>
      </div>

      <div className="explore-quiz-actions">
        <Link prefetch={false} href={`/host?quiz=${quiz.id}`} onNavigate={onNavigate} className="btn btn-primary btn-compact explore-quiz-action-host">
          <HostIcon size={14} /> Host
        </Link>
        <Link prefetch={false} href={`/quiz/${identifier}`} onNavigate={onNavigate} className="btn btn-secondary btn-compact">
          View details
        </Link>
      </div>
      <details className="explore-quiz-options">
        <summary>More options</summary>
        <div className="explore-quiz-secondary-actions">
          <Link prefetch={false} href={`/solo/${quiz.id}`} onNavigate={onNavigate} className="btn btn-secondary btn-compact">Play solo</Link>
          <Link prefetch={false} href={`/study/${identifier}`} onNavigate={onNavigate} className="btn btn-secondary btn-compact">Study</Link>
          <button onClick={handleShare} className="btn btn-secondary btn-compact" title={shareCopied ? "Link copied!" : "Share quiz link"}>
            {shareCopied ? "Copied" : "Share"}
          </button>
        </div>
      </details>
    </div>
  );
}