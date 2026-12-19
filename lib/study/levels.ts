const LEVEL_TITLES: Record<number, string> = {
  1:  "Curious Learner",
  2:  "Quiz Starter",
  3:  "Knowledge Seeker",
  4:  "Trivia Enthusiast",
  5:  "Quiz Apprentice",
  6:  "Study Scout",
  7:  "Brain Trainer",
  8:  "Quiz Adept",
  9:  "Knowledge Builder",
  10: "Trivia Tactician",
  11: "Quiz Specialist",
  12: "Study Champion",
  13: "Knowledge Expert",
  14: "Quiz Virtuoso",
  15: "Master Learner",
  20: "Quiz Legend",
  25: "Grand Scholar",
  30: "Trivia Grandmaster",
};

export function getLevelTitle(level: number): string {
  const keys = Object.keys(LEVEL_TITLES).map(Number).sort((a, b) => b - a);
  for (const k of keys) {
    if (level >= k) return LEVEL_TITLES[k];
  }
  return "Curious Learner";
}

export function calcLevel(totalXp: number) {
  let level = 1;
  let xpNeeded = 200;
  while (totalXp >= xpNeeded) {
    level++;
    xpNeeded += level * 200;
  }
  const levelStartXp = (level - 1) * level * 100;
  const levelEndXp   = level * (level + 1) * 100;
  const xpInLevel    = totalXp - levelStartXp;
  const xpForLevel   = levelEndXp - levelStartXp;
  const progress     = Math.min(100, Math.max(0, (xpInLevel / xpForLevel) * 100));
  return {
    level,
    title: getLevelTitle(level),
    progress,
    xpInLevel,
    xpForLevel,
    xpToNext: levelEndXp - totalXp,
  };
}
