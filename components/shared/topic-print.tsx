import { subjectFor, SubjectIcon } from "./subject-icon";

// Local topic illustrations, not photos of individual quiz content.
const covers: Partial<Record<ReturnType<typeof subjectFor>["icon"], string>> = {
  fork: "food", star: "star", camera: "star", phone: "social", globe: "geography",
  plane: "geography", chip: "tech", code: "tech", math: "math", columns: "history",
  bulb: "general", pad: "games", pawn: "board", paw: "nature", leaf: "nature",
  rocket: "science", flask: "science", ball: "sports", note: "music", mask: "arts",
  book: "books", tv: "tv", film: "film", brush: "paint", car: "cars",
};

// Topics with several quizzes alternate between covers so a page is not one
// repeated picture. The choice depends on the id, so it is stable everywhere.
const alternates: Partial<Record<string, string>> = {
  food: "pasta", general: "bulb", tech: "robot", music: "guitar", history: "castle",
  sports: "trophy", film: "popcorn", tv: "remote", geography: "compass", science: "flask",
};

export function TopicPrint({ category, title, id, priority = false }: {
  category: string | null; title: string; id: string; priority?: boolean;
}) {
  const { icon } = subjectFor(category);
  let print = covers[icon];
  if (/comic|anime|manga|cartoon/i.test(category ?? "")) print = "manga";
  if (/myth|folklore/i.test(category ?? "")) print = "myth";
  if (/politic|government/i.test(category ?? "")) print = "politics";
  if (print && alternates[print] && parseInt(id[0], 16) % 2 === 0) print = alternates[print];
  if (/\bsocial media\b/i.test(title)) print = "social";
  return print ? <img className="topic-print" src={`/prints/${print}.webp`} alt=""
    width="720" height="427" loading={priority ? "eager" : "lazy"} fetchPriority={priority ? "high" : undefined} />
    : <SubjectIcon category={category} size="lg" />;
}