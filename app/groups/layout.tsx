import type { Metadata } from "next";
import "@/styles/groups.css";

export const metadata: Metadata = {
  title: "Trivia Groups",
  description: "Create or join trivia groups to quiz with your community.",
};

export default function GroupsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
