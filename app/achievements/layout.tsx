import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Achievements",
  description: "Badges you can earn by playing, hosting and studying on QuizWorld.",
};

export default function AchievementsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
