import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Host a Live Game",
  description: "Pick a quiz and host a live multiplayer game on QuizWorld.",
  robots: { index: false },
};

export default function HostLayout({ children }: { children: React.ReactNode }) {
  return children;
}
