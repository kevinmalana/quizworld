import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Leaderboard",
  description: "See the top QuizWorld players by XP and study streak.",
};

export default function LeaderboardLayout({ children }: { children: React.ReactNode }) {
  return children;
}
