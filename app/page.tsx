"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { compactPin } from "@/lib/game/entry-pin";
import { RoundPreview } from "@/components/game/RoundPreview";
import { catalogCategoryHref } from "@/lib/catalog-discovery";

const TOPICS = [
  ["Geography", "geography"], ["Science & Nature", "science"], ["History", "history"],
  ["Music", "music"], ["Sports", "sports"], ["General Knowledge", "general"],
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
      <div className="home-hero container">
        <div className="home-intro">
          <h1 id="home-title" className="font-display">Join a game</h1>
          <p>Use your host’s PIN. No account needed.</p>
            <form action="/join" method="get" onSubmit={handleJoin} className="home-inline-join">
              <label htmlFor="home-pin" className="field-label">Game PIN</label>
              <input id="home-pin" name="pin" type="text" autoCapitalize="characters" autoComplete="off" spellCheck={false}
                placeholder="Game PIN" className={`input-pin ${pinError ? "input-pin--error" : ""}`}
                value={pin} onChange={event => { setPin(event.target.value.replace(/[a-z]/g, letter => letter.toUpperCase())); setPinError(""); }}
                aria-invalid={!!pinError} aria-describedby={pinError ? "home-pin-error" : undefined} />
              <button type="submit" className="btn btn-primary">Enter Game</button>
              {pinError && <p id="home-pin-error" className="home-pin-error" role="alert">{pinError}</p>}
            </form>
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