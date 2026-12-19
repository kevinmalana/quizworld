import type { Metadata } from "next";
import Link from "next/link";
import "@/styles/home.css";
import { HomeJoinForm } from "@/components/home/HomeJoinForm";
import { RoundPreview } from "@/components/game/RoundPreview";
import { catalogCategoryHref } from "@/lib/catalog-discovery";
import { buildHomeStructuredData, serializeJsonLd } from "@/lib/seo/structured-data";

export const metadata: Metadata = {
  alternates: { canonical: "https://www.quizworld.xyz" },
};

const TOPICS = [
  ["Geography", "geography"], ["Science & Nature", "science"], ["History", "history"],
  ["Music", "music"], ["Sports", "sports"], ["General Knowledge", "general"],
] as const;

export default function HomePage() {
  const jsonLd = buildHomeStructuredData();

  return <div className="home-root">
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
    <section className="home-stage" aria-labelledby="home-title">
      <div className="home-hero container">
        <div className="home-intro">
          <h1 id="home-title" className="font-display">Join a game</h1>
          <p>Use your host’s PIN. No account needed.</p>
          <HomeJoinForm />
          <div className="home-paths">
            <Link prefetch={false} href="/host">Host a Game</Link>
            <Link prefetch={false} href="/create">Create a Quiz</Link>
          </div>
          <Link className="home-presentation" prefetch={false} href="/present/join">Join a presentation</Link>
        </div>
        <RoundPreview />
      </div>
    </section>
    <section className="home-topics container" aria-labelledby="topics-heading">
      <div className="topic-heading">
        <h2 className="font-display" id="topics-heading">Pick a topic</h2>
        <Link prefetch={false} href="/explore">Explore Library</Link>
      </div>
      <div className="home-topic-grid">
        {TOPICS.map(([label, art]) => <Link prefetch={false} key={label} href={catalogCategoryHref(label)}>
          <img src={`/prints/${art}.webp`} alt="" loading="lazy" width="720" height="427" />
          {label}
        </Link>)}
      </div>
    </section>
    <section className="home-ai container" aria-labelledby="home-ai-heading">
      <div className="card home-ai-card">
        <div>
          <span className="tag tag-accent">🔌 MCP Server &amp; BYO-AI</span>
          <h2 id="home-ai-heading" className="font-display">Plug in your own AI</h2>
          <p>Connect Claude, ChatGPT, or Cursor directly via QuizWorld&apos;s Remote MCP server, build Hallucination Hunter rounds with zero API keys, or host opt-in Bot Arena rooms.</p>
        </div>
        <div className="home-ai-actions">
          <Link prefetch={false} href="/ai" className="btn btn-primary btn-compact">Connect AI &amp; MCP →</Link>
          <Link prefetch={false} href="/create" className="btn btn-secondary btn-compact">Use Your Own AI</Link>
        </div>
      </div>
    </section>
  </div>;
}
