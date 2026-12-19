import { subjectFor, SubjectIcon } from "./subject-icon";

// Local topic illustrations, not photos of individual quiz content.
const covers: Partial<Record<ReturnType<typeof subjectFor>["icon"], string>> = {
  fork: "food", star: "star", camera: "star", phone: "social", globe: "geography",
  plane: "geography", chip: "tech", code: "tech", math: "math", columns: "history",
  bulb: "general", pad: "games", pawn: "board", paw: "nature", leaf: "nature",
  rocket: "science", flask: "science", ball: "sports", note: "music", mask: "arts",
  book: "books", tv: "tv", film: "film",
};

export function TopicPrint({ category, title, id, priority = false }: {
  category: string | null; title: string; id: string; priority?: boolean;
}) {
  const { icon } = subjectFor(category);
  let print = covers[icon];
  // Stable across sorts and between the library and detail views.
  if (icon === "fork" && parseInt(id[0], 16) % 2 === 0) print = "pasta";
  if (/\bsocial media\b/i.test(title)) print = "social";
  return print ? <img className="topic-print" src={`/prints/${print}.webp`} alt=""
    width="720" height="427" loading={priority ? "eager" : "lazy"} />
    : <SubjectIcon category={category} size="lg" />;
}