import { createPhoenixSession } from "@/lib/game-engine/client";
import { gameCommandError } from "@/lib/game/command-errors";
import { writeHostSession } from "@/lib/host-session";
import { writePlayerSession } from "@/lib/player-session";

type LaunchHostedSessionArgs = {
  payload: Record<string, unknown>;
  authToken: string;
  hostId: string;
  playAsHost: boolean;
  isCurrent: () => boolean;
};

export async function launchHostedSession({
  payload,
  authToken,
  hostId,
  playAsHost,
  isCurrent,
}: LaunchHostedSessionArgs) {
  const response = await createPhoenixSession(payload, authToken);
  if (!isCurrent()) throw new Error("Host account changed.");
  const pin = response?.session?.pin;
  const hostToken = response?.host_token;
  const player = response?.host_player;

  if (typeof pin !== "string" || !/^[A-Za-z0-9]{6}$/.test(pin) ||
      typeof hostToken !== "string" || !hostToken.trim() ||
      (playAsHost && (typeof player?.player_id !== "string" || !player.player_id.trim() ||
        typeof player.player_token !== "string" || !player.player_token.trim()))) {
    throw gameCommandError({ reason: "unavailable" });
  }

  writeHostSession(pin, { hostId, hostToken });
  if (playAsHost && player?.player_id && player.player_token) {
    writePlayerSession(pin, {
      playerId: player.player_id,
      playerToken: player.player_token,
    });
  }

  return pin;
}
