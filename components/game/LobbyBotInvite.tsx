"use client";

import { useEffect, useRef, useState } from "react";
import {
  createBotConnectionSpec,
  mintBotInvite,
  type BotRole,
} from "@/lib/agent-sdk/bot-client";
import { getGameServiceBaseUrl } from "@/lib/game-engine/client";

type Props = {
  pin: string;
  hostToken: string;
  roomPolicy: string;
};

type MintedSpec = {
  role: BotRole;
  token: string;
  websocketUrl: string;
  topic: string;
};

export function LobbyBotInvite({ pin, hostToken, roomPolicy }: Props) {
  const botsAllowed = roomPolicy === "bots_allowed" || roomPolicy === "bot_arena";
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<BotRole>(botsAllowed ? "bot_player" : "co_host");
  const [label, setLabel] = useState("");
  const [model, setModel] = useState("");
  const [minting, setMinting] = useState(false);
  const [error, setError] = useState("");
  const [minted, setMinted] = useState<MintedSpec | null>(null);
  const [copiedField, setCopiedField] = useState<"url" | "token" | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  async function handleMint(e: React.FormEvent) {
    e.preventDefault();
    if (minting) return;
    setMinting(true);
    setError("");
    try {
      const serviceUrl = getGameServiceBaseUrl();
      if (!serviceUrl) throw new Error("Realtime game service URL is not configured.");
      const invite = await mintBotInvite({
        serviceUrl,
        pin,
        hostToken,
        role,
        label: label.trim() || (role === "co_host" ? "AI Co-Host" : "AI Bot"),
        model: model.trim() || undefined,
      });
      const spec = createBotConnectionSpec({
        serviceUrl,
        pin,
        botToken: invite.bot_token,
        role: invite.role,
      });
      setMinted({
        role: invite.role,
        token: invite.bot_token,
        websocketUrl: spec.websocketUrl,
        topic: spec.topic,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not mint bot invite.");
    } finally {
      setMinting(false);
    }
  }

  function copyValue(value: string, kind: "url" | "token") {
    if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) return;
    navigator.clipboard
      .writeText(value)
      .then(() => {
        setCopiedField(kind);
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => setCopiedField(null), 2000);
      })
      .catch(() => {});
  }

  return (
    <div className="lobby-bot-invite">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="btn btn-secondary btn-compact lobby-bot-invite__toggle"
      >
        {open ? "Hide AI Bot / Co-Host Invite" : "🤖 Invite AI Bot or Co-Host"}
      </button>

      {open && (
        <form onSubmit={(e) => void handleMint(e)} className="lobby-bot-invite__panel">
          <div className="lobby-bot-invite__roles" role="group" aria-label="Invite role">
            <button
              type="button"
              disabled={!botsAllowed}
              aria-pressed={role === "bot_player"}
              onClick={() => setRole("bot_player")}
              className={`lobby-bot-invite__role${role === "bot_player" ? " is-selected" : ""}`}
            >
              🤖 AI Player {!botsAllowed && "(Room is No Bots)"}
            </button>
            <button
              type="button"
              aria-pressed={role === "co_host"}
              onClick={() => setRole("co_host")}
              className={`lobby-bot-invite__role${role === "co_host" ? " is-selected" : ""}`}
            >
              🎙️ PII-Free Co-Host
            </button>
          </div>

          <div className="lobby-bot-invite__inputs">
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={role === "co_host" ? "Co-host label (e.g. StageAI)" : "Bot name (e.g. ClaudeBot)"}
              maxLength={20}
              className="lobby-bot-invite__input"
              aria-label="Bot label"
            />
            <input
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="Model (optional, e.g. claude-sonnet)"
              maxLength={60}
              className="lobby-bot-invite__input"
              aria-label="Bot model"
            />
          </div>

          <button type="submit" disabled={minting} className="btn btn-primary btn-compact">
            {minting ? "Minting Invite…" : "Generate 2-Hour Bot Invite"}
          </button>

          {error && <p className="lobby-bot-invite__error" role="alert">{error}</p>}

          {minted && (
            <div className="lobby-bot-invite__result" role="status">
              <p className="lobby-bot-invite__hint">
                Topic: <code>{minted.topic}</code> · Role: <code>{minted.role}</code>
              </p>
              <div className="lobby-bot-invite__actions">
                <button
                  type="button"
                  onClick={() => copyValue(minted.websocketUrl, "url")}
                  className="btn btn-secondary btn-compact"
                >
                  {copiedField === "url" ? "✅ WSS URL Copied" : "📋 Copy WebSocket URL"}
                </button>
                <button
                  type="button"
                  onClick={() => copyValue(minted.token, "token")}
                  className="btn btn-secondary btn-compact"
                >
                  {copiedField === "token" ? "✅ Token Copied" : "🔑 Copy Bot Token"}
                </button>
              </div>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
