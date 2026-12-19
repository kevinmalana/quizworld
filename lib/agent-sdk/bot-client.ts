export type BotRole = "bot_player" | "co_host";

export type BotInviteResponse = {
  bot_token: string;
  role: BotRole;
  game_instance_id: string;
};

export type BotSocketConnectionSpec = {
  websocketUrl: string;
  topic: string;
  pin: string;
  role: BotRole;
};

const PIN_RE = /^[A-Z0-9]{4,12}$/i;

function parseHttpServiceBase(serviceHttpUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(serviceHttpUrl.trim());
  } catch {
    throw new Error("Game service URL must be a valid http or https URL.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Game service URL must use http or https.");
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error("Game service URL must not contain credentials, query strings, or fragments.");
  }
  return parsed;
}

export function buildBotSocketUrl(serviceHttpUrl: string, botToken: string): string {
  const token = botToken.trim();
  if (!token) {
    throw new Error("botToken is required.");
  }
  const parsed = parseHttpServiceBase(serviceHttpUrl);
  const wsProtocol = parsed.protocol === "https:" ? "wss:" : "ws:";
  const basePath = parsed.pathname.replace(/\/+$/, "");
  const query = new URLSearchParams({ token, vsn: "2.0.0" }).toString();
  return `${wsProtocol}//${parsed.host}${basePath}/bot_socket/websocket?${query}`;
}

export function buildBotChannelTopic(pin: string): string {
  const normalized = pin.trim().toUpperCase();
  if (!PIN_RE.test(normalized)) {
    throw new Error("Invalid game PIN.");
  }
  return `bot_game:${normalized}`;
}

export function createBotConnectionSpec(params: {
  serviceUrl: string;
  pin: string;
  botToken: string;
  role: BotRole;
}): BotSocketConnectionSpec {
  const pin = params.pin.trim().toUpperCase();
  return {
    websocketUrl: buildBotSocketUrl(params.serviceUrl, params.botToken),
    topic: buildBotChannelTopic(pin),
    pin,
    role: params.role,
  };
}

/**
 * Host helper to mint an instance-scoped BotToken for a live Phoenix room.
 */
export async function mintBotInvite(
  params: {
    serviceUrl: string;
    pin: string;
    hostToken: string;
    role: BotRole;
    label?: string;
    model?: string;
  },
  fetcher: typeof fetch = fetch,
): Promise<BotInviteResponse> {
  const pin = params.pin.trim().toUpperCase();
  if (!PIN_RE.test(pin)) throw new Error("Invalid game PIN.");
  const hostToken = params.hostToken.trim();
  if (!hostToken) throw new Error("hostToken is required.");

  const parsed = parseHttpServiceBase(params.serviceUrl);
  const base = `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;

  const res = await fetcher(`${base}/api/sessions/${encodeURIComponent(pin)}/bots/invite`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      host_token: hostToken,
      role: params.role,
      label: params.label,
      model: params.model,
    }),
    signal: AbortSignal.timeout(15_000),
  });

  const data = (await res.json().catch(() => ({}))) as Partial<BotInviteResponse> & { error?: string };
  const validRole = data.role === "bot_player" || data.role === "co_host";
  if (
    !res.ok ||
    typeof data.bot_token !== "string" ||
    !data.bot_token ||
    typeof data.game_instance_id !== "string" ||
    !data.game_instance_id ||
    !validRole
  ) {
    throw new Error(data.error || `Could not mint bot invite (HTTP ${res.status}).`);
  }

  return {
    bot_token: data.bot_token,
    role: data.role as BotRole,
    game_instance_id: data.game_instance_id,
  };
}
