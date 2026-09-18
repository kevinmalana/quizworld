import { supabase } from "@/lib/supabase/client";
import { fetchPhoenixSession } from "@/lib/game-engine/client";
import { isPhoenixGameEngine } from "@/lib/game-engine/config";

export const PRESENTATION_CODE_REGEX = /^[0-9A-F]{6}$/i;

export type GameLookupResult =
  | { kind: "found"; session: Record<string, unknown> }
  | { kind: "not_found" }
  | { kind: "unavailable"; message?: string };

export type PresentationLookupResult =
  | { kind: "found"; code: string }
  | { kind: "not_found" }
  | { kind: "unavailable"; message?: string };

export type DisambiguatedTarget =
  | { type: "game"; session: Record<string, unknown> }
  | { type: "presentation"; code: string }
  | { type: "not_found" }
  | { type: "service_unavailable"; service: "game" | "presentation"; message?: string };

export async function lookupGameSession(
  pin: string,
  phoenixFetcher?: (pin: string) => Promise<{ session: Record<string, unknown> }>
): Promise<GameLookupResult> {
  const p = pin.toUpperCase().trim();
  if (p.length !== 6) return { kind: "not_found" };

  try {
    if (isPhoenixGameEngine || phoenixFetcher) {
      const fetcher = phoenixFetcher || fetchPhoenixSession;
      try {
        const resp = await fetcher(p);
        if (resp?.session) {
          return { kind: "found", session: resp.session };
        }
        return { kind: "not_found" };
      } catch (err: unknown) {
        const errorObj = typeof err === "object" && err !== null ? (err as Record<string, unknown>) : undefined;
        const status = typeof errorObj?.status === "number" ? errorObj.status : undefined;
        const msg = err instanceof Error ? err.message : String(err || "");
        if (status === 404 || /session not found/i.test(msg)) {
          return { kind: "not_found" };
        }
        return {
          kind: "unavailable",
          message: msg || "Game service unreachable",
        };
      }
    }

    const { data, error } = await supabase
      .rpc("lookup_game_by_pin", { p_pin: p })
      .maybeSingle();

    if (error) {
      return { kind: "unavailable", message: error.message };
    }
    if (data) {
      return { kind: "found", session: data as Record<string, unknown> };
    }
    return { kind: "not_found" };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err || "");
    return {
      kind: "unavailable",
      message: msg || "Game service unreachable",
    };
  }
}

export async function lookupPresentationCode(
  code: string,
  fetcher?: (url: string, init?: RequestInit) => Promise<Response>
): Promise<PresentationLookupResult> {
  const p = code.toUpperCase().trim();
  if (p.length !== 6 || !PRESENTATION_CODE_REGEX.test(p)) {
    return { kind: "not_found" };
  }

  const customFetch = fetcher || (typeof fetch !== "undefined" ? fetch : undefined);
  if (!customFetch) {
    return { kind: "unavailable", message: "Fetch unavailable" };
  }

  try {
    const res = await customFetch(
      `/api/presentations/lookup?code=${encodeURIComponent(p)}`,
      {
        method: "GET",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
      }
    );

    if (res.status === 503 || res.status >= 500) {
      return { kind: "unavailable", message: "Presentation service unavailable" };
    }

    if (res.ok) {
      const body = (await res.json()) as { found?: boolean; code?: string };
      if (body?.found && body?.code) {
        return { kind: "found", code: body.code };
      }
      return { kind: "not_found" };
    }

    return { kind: "not_found" };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err || "");
    return {
      kind: "unavailable",
      message: msg || "Presentation service unavailable",
    };
  }
}

export async function disambiguatePin(
  pin: string,
  options?: {
    gameFetcher?: (pin: string) => Promise<{ session: Record<string, unknown> }>;
    presentationFetcher?: (url: string, init?: RequestInit) => Promise<Response>;
  }
): Promise<DisambiguatedTarget> {
  const p = pin.toUpperCase().trim();
  if (p.length !== 6) {
    return { type: "not_found" };
  }

  const gameResult = await lookupGameSession(p, options?.gameFetcher);
  if (gameResult.kind === "found") {
    return { type: "game", session: gameResult.session };
  }
  if (gameResult.kind === "unavailable") {
    return {
      type: "service_unavailable",
      service: "game",
      message: gameResult.message,
    };
  }

  if (PRESENTATION_CODE_REGEX.test(p)) {
    const presResult = await lookupPresentationCode(p, options?.presentationFetcher);
    if (presResult.kind === "found") {
      return { type: "presentation", code: presResult.code };
    }
    if (presResult.kind === "unavailable") {
      return {
        type: "service_unavailable",
        service: "presentation",
        message: presResult.message,
      };
    }
  }

  return { type: "not_found" };
}

/**
 * @deprecated Use lookupGameSession for explicit outage vs not-found handling.
 */
export async function isLiveGameSession(pin: string): Promise<boolean> {
  const result = await lookupGameSession(pin);
  return result.kind === "found";
}

/**
 * @deprecated Use lookupPresentationCode for explicit outage vs not-found handling.
 */
export async function findActivePresentationCode(
  code: string,
  resolver?: (c: string) => Promise<string | null>
): Promise<string | null> {
  if (resolver) {
    const p = code.toUpperCase().trim();
    if (p.length !== 6 || !PRESENTATION_CODE_REGEX.test(p)) return null;
    return resolver(p);
  }
  const result = await lookupPresentationCode(code);
  return result.kind === "found" ? result.code : null;
}
