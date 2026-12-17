/* Each answer slot has a fixed colour AND shape, so it never relies on colour alone. */
export const ANSWER_SHAPES = ["triangle", "diamond", "circle", "square"] as const;
export type AnswerShapeName = (typeof ANSWER_SHAPES)[number];

export function answerShapeFor(index: number): AnswerShapeName {
  return ANSWER_SHAPES[((index % ANSWER_SHAPES.length) + ANSWER_SHAPES.length) % ANSWER_SHAPES.length];
}

export function AnswerShape({ shape, className = "answer-shape" }: { shape: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} focusable="false">
      {shape === "triangle" && <path d="M12 3 22 20H2Z" />}
      {shape === "diamond" && <path d="M12 2 22 12 12 22 2 12Z" />}
      {shape === "circle" && <circle cx="12" cy="12" r="9.5" />}
      {shape === "square" && <rect x="3" y="3" width="18" height="18" rx="2.5" />}
    </svg>
  );
}
