/* Drawn subject icons with a colour tone per subject family.
   Replaces the mixed emoji glyphs on quiz cards so every subject reads in one visual language. */

type Tone = "violet" | "teal" | "amber" | "coral" | "blue" | "green" | "pink" | "slate";

const I = {
  bulb: <><circle cx="12" cy="10" r="6" /><path d="M9.5 19h5M10 22h4M12 4V2M5 5 3.6 3.6M19 5l1.4-1.4" /></>,
  leaf: <><path d="M5 19c8 1 14-5 14-14C10 5 4 11 5 19Z" /><path d="M5 19 13 11" /></>,
  flask: <><path d="M9 3h6M10 3v6L4.5 19a1.5 1.5 0 0 0 1.3 2h12.4a1.5 1.5 0 0 0 1.3-2L14 9V3" /><path d="M7 15h10" /></>,
  rocket: <><path d="M12 2c3.5 2.5 5 6.5 4.5 11L14 16h-4l-2.5-3C7 8.5 8.5 4.5 12 2Z" /><circle cx="12" cy="9" r="1.6" /><path d="M10 16l-2 5 4-2 4 2-2-5" /></>,
  chip: <><rect x="6" y="6" width="12" height="12" rx="2" /><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" /></>,
  code: <><path d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16" /></>,
  math: <><path d="M4 7h6M7 4v6M14 7h6M4 17l5-5M9 17l-5-5M14 15h6M14 19h6" /></>,
  columns: <><path d="M3 21h18M5 21V10M9.7 21V10M14.3 21V10M19 21V10M2.5 10h19L12 3Z" /></>,
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18" /></>,
  ball: <><circle cx="12" cy="12" r="9" /><path d="M12 3v18M3.5 9c5 2 12 2 17 0M3.5 15c5-2 12-2 17 0" /></>,
  note: <><path d="M9 18V5l11-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="17" cy="16" r="3" /></>,
  film: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M7 5v14M17 5v14M3 9.5h4M3 14.5h4M17 9.5h4M17 14.5h4" /></>,
  tv: <><rect x="3" y="6" width="18" height="12" rx="2" /><path d="m8 2 4 4 4-4M8 21h8" /></>,
  star: <><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9Z" /></>,
  pad: <><path d="M6 8h12a4 4 0 0 1 4 4v1a4 4 0 0 1-7 2.6H9A4 4 0 0 1 2 13v-1a4 4 0 0 1 4-4Z" /><path d="M7 11v3M5.5 12.5h3M16 11.5h.01M18 13.5h.01" /></>,
  brush: <><path d="M18 3 9 12l3 3 9-9a2.1 2.1 0 0 0-3-3Z" /><path d="M9 12c-3 0-5 2-5 5 0 1.5-1 2.5-2 3 4 1 9 0 9-4" /></>,
  book: <><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2Z" /><path d="M4 19V5M8 7h7" /></>,
  fork: <><path d="M7 3v8M4 3v5a3 3 0 0 0 6 0V3M7 11v10M17 21V3c-2.5 1-4 4-4 8h4" /></>,
  heart: <><path d="M12 20s-8-4.6-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 9c0 6.4-8 11-8 11Z" /></>,
  cross: <><path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z" /></>,
  paw: <><circle cx="7" cy="9" r="2" /><circle cx="17" cy="9" r="2" /><circle cx="10" cy="5" r="2" /><circle cx="14" cy="5" r="2" /><path d="M12 12c-3 0-6 3.5-6 6a2.5 2.5 0 0 0 3.5 2.2c1.6-.7 3.4-.7 5 0A2.5 2.5 0 0 0 18 18c0-2.5-3-6-6-6Z" /></>,
  bolt: <><path d="M13 2 4 14h7l-1 8 9-12h-7Z" /></>,
  chat: <><path d="M4 5h16v11H9l-5 4Z" /><path d="M8 9h8M8 12h5" /></>,
  case: <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18" /></>,
  plane: <><path d="M10.5 3.5a1.5 1.5 0 0 1 3 0V9l7 4v2l-7-2v4.5l2.5 2V21L12 20l-4 1v-1.5l2.5-2V13l-7 2v-2l7-4Z" /></>,
  car: <><path d="M5 16V11l2-5h10l2 5v5M3 16h18v3H3Z" /><circle cx="7.5" cy="19" r="1.5" /><circle cx="16.5" cy="19" r="1.5" /><path d="M5 11h14" /></>,
  mask: <><path d="M4 4h16v6a8 8 0 0 1-16 0Z" /><path d="M8 9h1M15 9h1M9 14a4 4 0 0 0 6 0" /></>,
  phone: <><rect x="7" y="2" width="10" height="20" rx="2" /><path d="M11 18h2" /></>,
  camera: <><path d="M3 8h4l2-3h6l2 3h4v11H3Z" /><circle cx="12" cy="13" r="3.5" /></>,
  brain: <><path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a2 2 0 0 0-3-1ZM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1" /></>,
  news: <><rect x="3" y="4" width="15" height="16" rx="1.5" /><path d="M18 8h3v10a2 2 0 0 1-2 2M6 8h9M6 12h9M6 16h6" /></>,
  gift: <><rect x="3" y="9" width="18" height="12" rx="1.5" /><path d="M12 9v12M3 13h18M12 9C10 4 6 5 7.5 8M12 9c2-5 6-4 4.5-1" /></>,
  pawn: <><circle cx="12" cy="6" r="3" /><path d="M9.5 9.5 8 17h8l-1.5-7.5M6 21h12M7 17h10v4H7Z" /></>,
  dove: <><path d="M4 14c4 0 7-2 8-6 1 4 4 5 8 4-2 5-6 8-11 8-2 0-4-1-5-3Z" /><path d="M12 8c0-3 2-5 5-5" /></>,
  hammer: <><path d="m14 6 4 4M3 21l9-9M12 4l5 5-3 3-5-5Z" /></>,
  shirt: <><path d="M8 3 3 6l2 5 3-1v11h8V10l3 1 2-5-5-3a4 4 0 0 1-8 0Z" /></>,
  pin: <><path d="M12 22s7-6.5 7-12a7 7 0 0 0-14 0c0 5.5 7 12 7 12Z" /><circle cx="12" cy="10" r="2.5" /></>,
};

type IconKey = keyof typeof I;

const SUBJECTS: [RegExp, IconKey, Tone][] = [
  [/general|trivia|knowledge/i, "bulb", "violet"],
  [/space|astronom/i, "rocket", "blue"],
  [/science|chemis|physics|biolog/i, "flask", "teal"],
  [/nature|environment|plant/i, "leaf", "green"],
  [/program|coding|software/i, "code", "slate"],
  [/tech|computer|gadget/i, "chip", "slate"],
  [/math/i, "math", "blue"],
  [/history|politic|government/i, "columns", "amber"],
  [/geograph|countr|capital/i, "globe", "teal"],
  [/travel|touris/i, "plane", "teal"],
  [/sport|football|soccer|cricket/i, "ball", "green"],
  [/music(?!al)|song|band/i, "note", "pink"],
  [/musical|theat/i, "mask", "pink"],
  [/movie|film|cinema|entertain/i, "film", "coral"],
  [/tv|television|show/i, "tv", "coral"],
  [/video game|gaming/i, "pad", "violet"],
  [/board game|chess/i, "pawn", "slate"],
  [/celebr|pop culture|famous/i, "star", "amber"],
  [/comic|anime|manga|cartoon/i, "bolt", "coral"],
  [/myth|folklore/i, "bolt", "violet"],
  [/art|paint/i, "brush", "pink"],
  [/book|literat|education|school/i, "book", "amber"],
  [/food|drink|cook|cuisine/i, "fork", "coral"],
  [/health|medic/i, "cross", "coral"],
  [/relationship|dating|love/i, "heart", "pink"],
  [/animal|pet|wildlife/i, "paw", "green"],
  [/language|word|vocab/i, "chat", "blue"],
  [/business|finance|econom/i, "case", "slate"],
  [/car|vehicle|automotive/i, "car", "slate"],
  [/social media|internet/i, "phone", "blue"],
  [/photo/i, "camera", "slate"],
  [/fashion|style|cloth/i, "shirt", "pink"],
  [/psych|mind/i, "brain", "violet"],
  [/current event|news/i, "news", "slate"],
  [/holiday|celebration|christmas/i, "gift", "coral"],
  [/religio|spiritual/i, "dove", "blue"],
  [/diy|craft/i, "hammer", "amber"],
  [/invent|discover/i, "bulb", "amber"],
];

export function subjectFor(category: string | null | undefined): { icon: IconKey; tone: Tone } {
  const value = category || "";
  for (const [pattern, icon, tone] of SUBJECTS) if (pattern.test(value)) return { icon, tone };
  return { icon: "pin", tone: "slate" };
}

export function SubjectIcon({ category, size = "md", className = "" }: { category: string | null | undefined; size?: "sm" | "md" | "lg"; className?: string }) {
  const { icon, tone } = subjectFor(category);
  return (
    <span className={`subject-icon subject-icon--${size} subject-tone-${tone}${className ? ` ${className}` : ""}`} aria-hidden="true">
      <svg viewBox="0 0 24 24" focusable="false">{I[icon]}</svg>
    </span>
  );
}
