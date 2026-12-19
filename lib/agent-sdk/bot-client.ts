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

export function buildBotSocketUrl(serviceHttpUrl: string, botToken: string): string {
  const parsed = new URL(serviceHttpUrl);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Game service URL must use http or https.");
  }
  const wsProtocol = parsed.protocol === "https:" ? "wss:" : "ws:";
  const basePath = parsed.pathname.replace(/\/+$/, "");
  const query = new URLSearchParams({ token: botToken, vsn: "2.0.0" }).toString();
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
  if (!params.botToken.trim()) {
    throw new Error("botToken is required.");
  }
  return {
    websocketUrl: buildBotSocketUrl(params.serviceUrl, params.botToken.trim()),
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
  const base = params.serviceUrl.replace(/\/+$/, "");
  const res = await fetcher(`${base}/api/sessions/${encodeURIComponent(pin)}/bots/invite`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      host_token: params.hostToken,
      role: params.role,
      label: params.label,
      model: params.model,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<BotInviteResponse> & { error?: string };
  if (!res.ok || !data.bot_token || !data.game_instance_id || !data.role) {
    throw new Error(data.error || `Could not mint bot invite (HTTP ${res.status}).`);
  }
  return {
    bot_token: data.bot_token,
    role: data.role,
    game_instance_id: data.game_instance_id,
  };
}
