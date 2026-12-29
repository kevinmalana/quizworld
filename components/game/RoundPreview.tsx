"use client";

import { useEffect, useRef, useState } from "react";
import { AnswerShape, ANSWER_SHAPES } from "./AnswerShape";

const ROUNDS = [
  {
    image: "/prints/fuji.webp",
    alt: "Illustration of a snowy volcanic peak and a red torii gate by a lake",
    question: "Which country is home to Mount Fuji?",
    answers: ["China", "Japan", "Nepal", "South Korea"],
    answer: "Japan",
    fact: "Mount Fuji is Japan’s highest peak.",
  },
  {
    image: "/prints/history.webp",
    alt: "Illustration of the Great Sphinx in front of pyramids",
    question: "Where would you find the Great Sphinx?",
    answers: ["Mexico", "Greece", "Egypt", "Jordan"],
    answer: "Egypt",
    fact: "The Great Sphinx is at Giza, in Egypt.",
  },
  {
    image: "/prints/science.webp",
    alt: "Illustration of a ringed planet among stars",
    question: "Which planet is this?",
    answers: ["Saturn", "Mars", "Neptune", "Venus"],
    answer: "Saturn",
    fact: "Saturn’s rings are mostly water ice.",
  },
];

export function RoundPreview() {
  const [round, setRound] = useState(0);
  const [choice, setChoice] = useState<string | null>(null);
  const firstAnswer = useRef<HTMLButtonElement>(null);
  const replay = useRef<HTMLButtonElement>(null);
  const pendingFocusFirst = useRef(false);
  const { image, alt, question, answers, answer, fact } = ROUNDS[round];

  useEffect(() => {
    if (!pendingFocusFirst.current || choice !== null) return;
    pendingFocusFirst.current = false;
    firstAnswer.current?.focus({ preventScroll: true });
  }, [round, choice]);

  function show(next: number) {
    pendingFocusFirst.current = true;
    setChoice(null);
    setRound(next);
  }

  return <section className="picture-round" aria-label="Picture round">
    <div className="picture-art">
      <img key={image} src={image} width="1082" height="642" fetchPriority={round === 0 ? "high" : undefined} alt={alt} />
      <p>Picture round</p>
    </div>
    <div className="picture-question">
      <h2 className="font-display">{question}</h2>
      <div className="picture-answers">
        {answers.map((option, index) => <button key={index} type="button"
          ref={index === 0 ? firstAnswer : undefined}
          className={`tile-${ANSWER_SHAPES[index]}`}
          aria-disabled={!!choice} tabIndex={choice ? -1 : 0}
          data-result={!choice ? undefined : option === answer ? "correct" : choice === option ? "wrong" : "other"}
          onClick={() => {
            if (choice) return;
            setChoice(option);
            requestAnimationFrame(() => {
              const button = replay.current;
              button?.focus({ preventScroll: true });
              button?.parentElement?.scrollIntoView({ block: "nearest", behavior: "instant" });
            });
          }}>
          {choice && (option === answer || option === choice)
            ? <span className="picture-mark" aria-hidden="true">{option === answer ? "✓" : "×"}</span>
            : <AnswerShape shape={ANSWER_SHAPES[index]} />}
          {option}
        </button>)}
      </div>
      <div className="picture-feedback">
        <p role="status">{choice ? <><strong>{choice === answer ? "Correct!" : "Not quite."}</strong> {fact}</> : null}</p>
        {choice ? <>
          <button type="button" ref={replay} onClick={() => show(round)}>Try again</button>
          <button type="button" className="picture-next" onClick={() => show((round + 1) % ROUNDS.length)}>Next question</button>
        </> : <span className="picture-hint">Tap an answer to try it</span>}
      </div>
      <noscript>Mount Fuji is Japan’s highest peak. Enable JavaScript to play.</noscript>
    </div>
  </section>;
}
