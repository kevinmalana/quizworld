import type { Metadata } from "next";
import "@/styles/builder.css";

export const metadata: Metadata = {
  title: "Create a Quiz",
  description: "Build a quiz with multiple choice, true/false and image questions on QuizWorld.",
  robots: { index: false },
};

export default function CreateLayout({ children }: { children: React.ReactNode }) {
  return children;
}
