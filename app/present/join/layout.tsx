import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Join a Presentation",
  description: "Enter a presentation code to vote and answer live on QuizWorld.",
};

export default function PresentJoinLayout({ children }: { children: React.ReactNode }) {
  return children;
}
