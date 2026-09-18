import { supabase } from "@/lib/supabase/client";
import { fetchPhoenixSession } from "@/lib/game-engine/client";
import { isPhoenixGameEngine } from "@/lib/game-engine/config";

export const PRESENTATION_CODE_REGEX = /^[0-9A-F]{6}$/i;

export async function isLiveGameSession(pin: string): Promise<boolean> {
  const p = pin.toUpperCase().trim();
  if (p.length !== 6) return false;

  try {
    if (isPhoenixGameEngine) {
      const resp = await fetchPhoenixSession(p);
      return Boolean(resp?.session);
    }

    const { data } = await supabase
      .rpc("lookup_game_by_pin", { p_pin: p })
      .maybeSingle();
    return Boolean(data);
  } catch {
    return false;
  }
}

export async function findActivePresentationCode(code: string): Promise<string | null> {
  const p = code.toUpperCase().trim();
  if (p.length !== 6 || !PRESENTATION_CODE_REGEX.test(p)) return null;

  try {
    const { data: pres } = await supabase
      .from("presentations")
      .select("id, status")
      .eq("join_code", p)
      .maybeSingle();

    if (pres && (pres.status === "live" || pres.status === "finished")) {
      return p;
    }
  } catch {
    // Ignore error, return null
  }

  return null;
}
