import { gameCommandError } from "@/lib/game/command-errors";
import { gameServiceUrl, getGameSocketUrl, isPhoenixGameEngine } from "@/lib/game-engine/config";

const REQUEST_TIMEOUT_MS = 15_000;
// The first launch can wake a sleeping service. Wait for the original PIN;
// retrying a create after a lost reply could open a second lobby.
const CREATE_SESSION_TIMEOUT_MS = 60_000;
type CreatedSession = {
  host_token?: string;
  host_player?: { player_id?: string; player_token?: string };
  session?: { pin?: string } & Record<string, unknown>;
};

// A room may already exist when Phoenix reads back its host credentials or a
// gateway replaces the response. Only known pre-create refusals are definitive.
function createError(status: number, body: unknown, fallback: string) {
  const error = gameCommandError(body, fallback);
  if (error.reason === "timeout" || error.message === "timeout") return gameCommandError({ reason: "timeout" });
  if (error.reason === "unavailable") return error;
  if (status === 503 && error.message === "missing_config") {
    return gameCommandError({ message: "Quiz data is temporarily unavailable." });
  }
  if (status === 401 || status === 403 || (status === 404 && error.message === "Quiz not found.") ||
      (status === 429 && error.message === "Too many requests. Please try again shortly.") ||
      (status === 500 && error.message === "Supabase auth verification is not configured") ||
      (status === 503 && error.message === "Quiz data is temporarily unavailable.") ||
      (status === 422 && ["quiz_id is required", "Nickname is required.", "A live session with this PIN already exists."].includes(error.message))) {
    return error;
  }
  return gameCommandError({ reason: "unavailable" });
}

/** One bounded HTTP seam; uncertain commands are never automatically replayed. */
async function requestPhoenix<T>(path: string, init: RequestInit, fallback: string): Promise<T> {
  if (!isPhoenixGameEngine) throw new Error("Phoenix game engine is not enabled.");
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");
  const controller = new AbortController();
  const creating = path === "/api/sessions" && init.method === "POST";
  const timer = setTimeout(() => controller.abort(), creating ? CREATE_SESSION_TIMEOUT_MS : REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${gameServiceUrl}${path}`, { ...init, headers, signal: controller.signal }).catch(error => {
      if (creating) throw gameCommandError({ reason: "unavailable" });
      throw error;
    });
    let body: unknown;
    try { body = await response.json(); }
    catch {
      // Bad confirmation bytes do not establish whether a mutation committed.
      throw gameCommandError({ reason: "unavailable" }, fallback);
    }
    if (!response.ok) throw creating ? createError(response.status, body, fallback) : gameCommandError(body, fallback);
    return body as T;
  } catch (error) {
    if (controller.signal.aborted) throw gameCommandError({ reason: "timeout" }, fallback);
    throw error;
  } finally { clearTimeout(timer); }
}

export function getGameServiceBaseUrl() {
  return gameServiceUrl;
}

export function getGameServiceSocketUrl() {
  return getGameSocketUrl();
}

export async function createPhoenixSession(
  payload: Record<string, unknown>,
  authToken: string
) {
  return requestPhoenix<CreatedSession>("/api/sessions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${authToken}`,
    },
    body: JSON.stringify(payload),
  }, "Could not create realtime session.");
}

export async function fetchPhoenixSession(pin: string) {
  return requestPhoenix<{ session: Record<string, unknown> }>(`/api/sessions/${encodeURIComponent(pin)}`, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
    },
    cache: "no-store",
  }, "Could not load realtime session.");
}

export async function joinPhoenixSession(
  pin: string,
  payload: {
    nickname: string;
    avatar?: string | null;
  }
) {
  return postPhoenixSessionAction<{
    session?: Record<string, unknown>;
    player_token?: string;
    player_id?: string;
  }>(pin, "join", payload);
}

export async function reconnectPhoenixSession(
  pin: string,
  payload: {
    host_token?: string;
    player_id?: string;
    player_token?: string;
  }
) {
  return postPhoenixSessionAction<{ session?: Record<string, unknown> }>(
    pin,
    "reconnect",
    payload
  );
}

export async function startPhoenixSession(pin: string, hostToken: string) {
  return postPhoenixSessionAction(pin, "start", { host_token: hostToken });
}

export async function readyPhoenixSession(
  pin: string,
  payload: { player_id: string; player_token: string }
) {
  return postPhoenixSessionAction<{ session?: Record<string, unknown> }>(pin, "ready", payload);
}

export async function revealPhoenixSession(pin: string, hostToken: string) {
  return postPhoenixSessionAction(pin, "reveal", { host_token: hostToken });
}

export async function advancePhoenixSession(pin: string, hostToken: string) {
  return postPhoenixSessionAction(pin, "advance", { host_token: hostToken });
}

export async function answerPhoenixSession(
  pin: string,
  payload: {
    player_id: string;
    player_token: string;
    answer_id: string;
    response_time_ms: number;
  }
) {
  return postPhoenixSessionAction(pin, "answer", payload);
}

async function postPhoenixSessionAction<T extends Record<string, unknown> = Record<string, unknown>>(
  pin: string,
  action: string,
  payload: Record<string, unknown>
): Promise<T> {
  return requestPhoenix<T>(
    `/api/sessions/${encodeURIComponent(pin)}/${action}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    }, "Phoenix session action failed."
  );
}
