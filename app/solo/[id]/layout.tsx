import type { Metadata } from "next";
import "@/styles/solo.css";
import { createClient } from "@/utils/supabase/server";

type LayoutProps = {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata({ params }: Omit<LayoutProps, "children">): Promise<Metadata> {
  const { id } = await params;
  const fallback: Metadata = { title: "Solo Play", robots: { index: false } };
  if (!UUID_RE.test(id)) return fallback;
  const supabase = await createClient();
  const { data } = await supabase.from("quizzes").select("title").eq("id", id).eq("is_public", true).maybeSingle();
  if (!data?.title) return fallback;
  return {
    title: `Play Solo: ${data.title as string}`,
    description: `Play "${data.title as string}" on your own and beat your best score on QuizWorld.`,
    robots: { index: false },
  };
}

export default function SoloLayout({ children }: { children: React.ReactNode }) {
  return children;
}
