import type { Metadata } from "next";
import Link from "next/link";
import "@/styles/home.css";
import { HomeJoinForm } from "@/components/home/HomeJoinForm";
import { MotionToggle } from "@/components/home/MotionToggle";
import { RoomScene } from "@/components/home/RoomScene";
import { StageGlobe } from "@/components/home/StageGlobe";
import { AnswerShape } from "@/components/game/AnswerShape";
import { RoundPreview } from "@/components/game/RoundPreview";
import { catalogCategoryHref } from "@/lib/catalog-discovery";
import { buildHomeStructuredData, serializeJsonLd } from "@/lib/seo/structured-data";

export const metadata: Metadata = {
  alternates: { canonical: "https://www.quizworld.xyz" },
};

const PLAYERS = [
  ["triangle", "/classrooms", "A class", "Run a live review, then set the same quiz as homework."],
  ["diamond", "/explore", "Friends", "Pick a topic, share the PIN and settle it properly."],
  ["circle", "/host?mode=team", "A team", "Split the room into sides and play Team Battle."],
  ["square", "/study", "Just me", "Flashcards and quick-fire practice at your own pace."],
] as const;

const TOPICS = [
  ["Geography", "geography"], ["Science & Nature", "science"], ["History", "history"],
  ["Music", "music"], ["Sports", "sports"], ["Movies", "film"], ["General Knowledge", "general"],
] as const;

export default function HomePage() {
  const jsonLd = buildHomeStructuredData();

  return <div className="home-root">
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />

    <section className="home-stage" aria-labelledby="home-title">
      <StageGlobe />
      <div className="home-hero container">
        <div className="home-intro">
          <h1 id="home-title" className="font-display">The whole room plays.</h1>
          <p>Live quizzes for classrooms, teams and game nights. You run the show. Everyone answers on their phone.</p>
          <HomeJoinForm />
          <p className="home-join-note">Players need a PIN, not an account. <Link prefetch={false} href="/present/join">Join a presentation</Link></p>
          <div className="home-paths">
            <Link prefetch={false} href="/host" className="home-cta home-cta--host">Host a Game</Link>
            <Link prefetch={false} href="/create" className="home-cta">Create a Quiz</Link>
          </div>
        </div>
        <RoundPreview />
      </div>
      <MotionToggle />
    </section>

    <section className="home-room container" aria-labelledby="room-heading">
      <div className="home-room-copy">
        <h2 className="font-display" id="room-heading">One screen asks. Every phone answers.</h2>
        <ol>
          <li><strong>Pick a quiz</strong><span>Choose one from the library or write your own.</span></li>
          <li><strong>Share the PIN</strong><span>Players join in their browser. There’s no app to install.</span></li>
          <li><strong>Start when you’re ready</strong><span>Nothing begins until you press start.</span></li>
        </ol>
      </div>
      <RoomScene />
    </section>

    <section className="home-players" aria-labelledby="players-heading">
      <div className="container">
        <h2 className="font-display" id="players-heading">Who’s playing?</h2>
        <div className="player-tiles">
          {PLAYERS.map(([shape, href, title, copy]) => <Link prefetch={false} key={title} href={href} className={`player-tile tile-${shape}`}>
            <AnswerShape shape={shape} />
            <strong className="font-display">{title}</strong>
            <span>{copy}</span>
          </Link>)}
        </div>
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
          <span>{label}</span>
        </Link>)}
      </div>
    </section>

    <section className="home-make container" aria-labelledby="make-heading">
      <div className="home-make-panel">
        <div>
          <h2 id="make-heading" className="font-display">Turn your notes into a quiz.</h2>
          <p>Already use ChatGPT, Claude or Gemini? Copy our prompt, paste back the reply, and check the questions before anyone plays.</p>
        </div>
        <div className="home-make-actions">
          <Link prefetch={false} href="/create" className="home-cta home-cta--ink">Make a quiz with AI</Link>
          <Link prefetch={false} href="/ai" className="home-make-dev">Connect by MCP</Link>
        </div>
      </div>
    </section>
  </div>;
}
