import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Classrooms",
  description: "Create or join a classroom to study and compete with your class.",
  robots: { index: false },
};

export default function ClassroomsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
