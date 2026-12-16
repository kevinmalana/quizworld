import { createClient } from "@supabase/supabase-js";
import { unstable_cache } from "next/cache";
import { fetchCatalogPage, type CatalogRow } from "@/lib/catalog-discovery";

const PAGE_SIZE = 24;

export type InitialExploreCatalog = {
  quizzes: CatalogRow[];
  totalCount: number;
};

async function fetchInitialExploreCatalog(category = "All"): Promise<InitialExploreCatalog | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;

  const supabase = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
  });
  try {
    const { quizzes, totalCount } = await fetchCatalogPage(supabase, { category, pageSize: PAGE_SIZE });
    return { quizzes, totalCount };
  } catch { return null; }
}

export const getInitialExploreCatalog = unstable_cache(
  fetchInitialExploreCatalog,
  ["explore-initial-catalog-v2"],
  { revalidate: 120 }
);
