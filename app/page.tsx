"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { compactPin } from "@/lib/game/entry-pin";
import { RoundPreview } from "@/components/game/RoundPreview";
import { catalogCategoryHref } from "@/lib/catalog-discovery";

/* Each topic gets its own drawn icon and colour, not a mixed bag of glyphs. */
const TOPIC_ICONS: Record<string, React.ReactNode> = {
  "General Knowledge": <><circle cx="12" cy="10" r="6" /><path d="M9.5 19h5M10 22h4M12 4V2M5 5 3.6 3.6M19 5l1.4-1.4" /></>,
  "Science & Nature": <><path d="M5 19c8 1 14-5 14-14C10 5 4 11 5 19Z" /><path d="M5 19 13 11" /></>,
  History: <><path d="M3 21h18M5 21V10M9.7 21V10M14.3 21V10M19 21V10M2.5 10h19L12 3Z" /></>,
  Geography: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18" /></>,
  Sports: <><circle cx="12" cy="12" r="9" /><path d="M12 3v18M3.5 9c5 2 12 2 17 0M3.5 15c5-2 12-2 17 0" /></>,
  Music: <><path d="M9 18V5l11-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="17" cy="16" r="3" /></>,
};

const TOPICS = [
  ["General Knowledge", "A little of everything", "sun"], ["Science & Nature", "Stay curious", "mint"],
  ["History", "Connect the dots", "amber"], ["Geography", "Think beyond borders", "blue"],
  ["Sports", "Know the game", "coral"], ["Music", "Find your rhythm", "violet"],
] as const;

export default function HomePage() {
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState("");
  function handleJoin(event: React.FormEvent) {
    event.preventDefault();
    const value = compactPin(pin);
    if (!pin.trim()) { setPinError("Enter your game PIN to continue"); return; }
    if (!value && /[^A-Za-z0-9\s-]/.test(pin)) { setPinError("Use only letters and numbers in your PIN"); return; }
    if (value?.length !== 6) { setPinError("Game PINs are 6 characters"); return; }
    setPinError(""); router.push(`/join?pin=${encodeURIComponent(value)}`);
  }
  return <div className="home-root">
    <section className="home-stage" aria-labelledby="home-title">
      <div className="home-stage-glow" aria-hidden="true" />
      <div className="home-hero container">
        <div className="home-intro">
          <p className="home-eyebrow"><span className="home-live-dot" aria-hidden="true" />Live quizzes for any room</p>
          <h1 id="home-title" className="font-display home-hero-title">Turn any room into <span>game&nbsp;night.</span></h1>
          <p className="home-hero-desc">Pick a quiz, share a PIN, and everyone plays on their own phone. Friends, a class, or the whole team.</p>

          <aside className="home-join-card" aria-labelledby="home-join-heading">
            <h2 id="home-join-heading" className="font-display home-join-title">Have a game PIN?</h2>
            <form action="/join" method="get" onSubmit={handleJoin} className="home-inline-join">
              <label htmlFor="home-pin" className="field-label">Game PIN</label>
              <input id="home-pin" name="pin" type="text" autoCapitalize="characters" autoComplete="off" spellCheck={false}
                placeholder="6-character PIN" className={`input-pin ${pinError ? "input-pin--error" : ""}`}
                value={pin} onChange={event => { setPin(event.target.value.replace(/[a-z]/g, letter => letter.toUpperCase())); setPinError(""); }}
                aria-invalid={!!pinError} aria-describedby={pinError ? "home-pin-error" : undefined} />
              <button type="submit" className="btn btn-primary">Enter Game</button>
              {pinError && <p id="home-pin-error" className="home-pin-error" role="alert">{pinError}</p>}
            </form>
            <div className="home-join-bottom"><span>No account needed</span><Link prefetch={false} href="/present/join">Join a presentation</Link></div>
          </aside>

          <div className="home-hero-actions">
            <span className="home-hero-actions-label">Hosting?</span>
            <Link prefetch={false} href="/explore" className="btn home-btn-stage">Find a Quiz</Link>
            <Link prefetch={false} href="/create" className="btn home-btn-ghost">Create a Quiz</Link>
          </div>
        </div>

        <RoundPreview />
      </div>
    </section>

    <section className="home-topics container" aria-labelledby="topics-heading">
      <div className="section-heading"><div><p className="eyebrow">Follow your curiosity</p><h2 id="topics-heading">What’s your thing?</h2></div><Link prefetch={false} href="/explore" className="text-link">Explore Library</Link></div>
      <div className="home-topic-grid">{TOPICS.map(([label, desc, tone]) => <Link prefetch={false} key={label} href={catalogCategoryHref(label)} className={`home-category-card home-tone-${tone}`}>
        <span className="home-category-symbol" aria-hidden="true"><svg viewBox="0 0 24 24">{TOPIC_ICONS[label]}</svg></span>
        <span><strong>{label}</strong><small>{desc}</small></span>
        <svg className="home-category-go" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" /></svg>
      </Link>)}</div>
    </section>

    <section className="home-host-section container" aria-labelledby="host-heading">
      <div><p className="eyebrow">Your turn to bring everyone together</p><h2 id="host-heading">Less setup.<br />More “one more round.”</h2><Link prefetch={false} href="/host" className="btn btn-primary">Host a Game</Link></div>
      <ol className="home-steps">
        <li><span className="home-step-badge home-step-a" aria-hidden="true">1</span><div><h3>Find your starting point</h3><p>Choose from the public library or create your own quiz.</p></div></li>
        <li><span className="home-step-badge home-step-b" aria-hidden="true">2</span><div><h3>Make it your room</h3><p>Choose a game mode. Host the show or play along.</p></div></li>
        <li><span className="home-step-badge home-step-d" aria-hidden="true">3</span><div><h3>Share the PIN. You’re on.</h3><p>Players join on their devices. You control when each round starts.</p></div></li>
      </ol>
    </section>
  </div>;
}
