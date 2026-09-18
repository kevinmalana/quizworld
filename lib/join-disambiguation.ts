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

export async function findActivePresentationCode(
  code: string,
  resolver?: (c: string) => Promise<string | null>
): Promise<string | null> {
  const p = code.toUpperCase().trim();
  if (p.length !== 6 || !PRESENTATION_CODE_REGEX.test(p)) return null;

  if (resolver) {
    return resolver(p);
  }

  if (typeof window !== "undefined") {
    try {
      const res = await fetch(`/api/presentations/lookup?code=${encodeURIComponent(p)}`, {
        method: "GET",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
      });
      if (res.ok) {
        const body = (await res.json()) as { found?: boolean; code?: string };
        if (body?.found && body?.code) return body.code;
      }
    } catch {
      // Network failure
    }
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (supabaseUrl && serviceKey) {
    try {
      const { createClient } = await import("@supabase/supabase-js");
      const adminClient = createClient(supabaseUrl, serviceKey, {
        auth: { persistSession: false },
      });
      const { data: pres } = await adminClient
        .from("presentations")
        .select("id, status, join_code")
        .eq("join_code", p)
        .maybeSingle();

      if (pres?.join_code) return pres.join_code;
    } catch {
      // Ignore
    }
  }

  return null;
}
