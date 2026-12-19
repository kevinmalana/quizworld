import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import "@/styles/explore.css";
import { createClient } from "@/utils/supabase/server";

type LayoutProps = {
  children: React.ReactNode;
  params: Promise<{ username: string }>;
};

const findProfile = cache(async (rawUsername: string) => {
  let username = rawUsername;
  try { username = decodeURIComponent(rawUsername); } catch { /* keep raw */ }
  const supabase = await createClient();
  return supabase
    .from("profiles")
    .select("username, display_name")
    .eq("username", username)
    .maybeSingle();
});

export async function generateMetadata({ params }: Omit<LayoutProps, "children">): Promise<Metadata> {
  const { username } = await params;
  const { data } = await findProfile(username);
  if (!data) return { title: "Profile Not Found", robots: { index: false } };
  const name = (data.display_name as string | null) || (data.username as string);
  return {
    title: `${name} (@${data.username})`,
    description: `${name}'s quizzes, level and achievements on QuizWorld.`,
  };
}

export default async function PublicProfileLayout({ children, params }: LayoutProps) {
  const { username } = await params;
  const { data, error } = await findProfile(username);
  // Only a confirmed miss is a 404; a failed lookup falls through to the
  // client page, which has its own loading and error handling.
  if (!error && !data) notFound();
  return children;
}
