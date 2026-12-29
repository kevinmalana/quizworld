import type { SupabaseClient } from "@supabase/supabase-js";
import { calcLevel } from "@/lib/study/levels";

export type ExploreCreator = { name: string; username: string; avatar: string; level: number; levelTitle: string };

export async function fetchExploreCreators(client: SupabaseClient, ids: string[]): Promise<Map<string, ExploreCreator>> {
  const creators = new Map<string, ExploreCreator>();
  if (ids.length === 0) return creators;
  const requested = new Set(ids);
  try {
    const { data, error } = await client.from("profiles").select("id, username, display_name, avatar, total_xp").in("id", ids);
    if (!error) {
      for (const profile of data ?? []) {
        const name = profile.display_name || profile.username;
        if (!requested.has(profile.id) || !name) continue;
        const { level, title } = calcLevel(profile.total_xp ?? 0);
        creators.set(profile.id, {
          name, username: profile.username || "", avatar: profile.avatar || "👤", level, levelTitle: title,
        });
      }
    }
  } catch { /* Attribution is optional; never fail the catalog because of it. */ }
  return creators;
}
