"use client";

import { useRef, useState } from "react";

const countries = ["China", "Japan", "Nepal", "South Korea"];
const answer = "Japan";

export function RoundPreview() {
  const [choice, setChoice] = useState<string | null>(null);
  const firstAnswer = useRef<HTMLButtonElement>(null);
  const replay = useRef<HTMLButtonElement>(null);

  return <section className="picture-round" aria-label="Picture round">
    <img src="/prints/fuji.webp" width="1082" height="642" fetchPriority="high"
      alt="Illustration of a snowy volcanic peak and a red torii gate by a lake" />
    <div className="picture-question">
      <p>Picture round</p>
      <h2 className="font-display">Which country is home to Mount Fuji?</h2>
      <div className="picture-answers">
        {countries.map((country, index) => <button key={country} type="button"
          ref={index === 0 ? firstAnswer : undefined}
          aria-disabled={!!choice} tabIndex={choice ? -1 : 0}
          data-result={!choice ? undefined : country === answer ? "correct" : choice === country ? "wrong" : "other"}
          onClick={() => {
            if (choice) return;
            setChoice(country);
            requestAnimationFrame(() => {
              const button = replay.current;
              button?.focus({ preventScroll: true });
              button?.parentElement?.scrollIntoView({ block: "nearest", behavior: "instant" });
            });
          }}>
          <span aria-hidden="true">{choice && country === answer ? "✓" : country === choice ? "×" : String.fromCharCode(65 + index)}</span>
          {country}
        </button>)}
      </div>
      <div className="picture-feedback">
        <p role="status">{choice && <><strong>{choice === answer ? "Correct!" : "Not quite."}</strong> Mount Fuji is Japan’s highest peak.</>}</p>
        {choice && <button type="button" ref={replay} onClick={() => {
          setChoice(null);
          firstAnswer.current?.focus({preventScroll: true});
        }}>Try again</button>}
      </div>
      <noscript>Mount Fuji is Japan’s highest peak. Enable JavaScript to play.</noscript>
    </div>
  </section>;
}