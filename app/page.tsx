import Link from "next/link";
import "@/styles/home.css";
import { HomeJoinForm } from "@/components/home/HomeJoinForm";
import { RoundPreview } from "@/components/game/RoundPreview";
import { catalogCategoryHref } from "@/lib/catalog-discovery";

const TOPICS = [
  ["Geography", "geography"], ["Science & Nature", "science"], ["History", "history"],
  ["Music", "music"], ["Sports", "sports"], ["General Knowledge", "general"],
] as const;

export default function HomePage() {
  return <div className="home-root">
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
  </div>;
}
