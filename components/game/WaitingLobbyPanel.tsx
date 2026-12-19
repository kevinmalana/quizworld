import Link from "next/link";
import { QrCode } from "@/components/shared/qr-code";
import { GameNotice } from "./GameNotice";
import { LobbyBotInvite } from "./LobbyBotInvite";
import type { GamePlayer } from "@/lib/game/session-normalizers";

export function WaitingLobbyPanel({
  pin,
  joinUrl,
  notice,
  players,
  readyPlayers,
  readyCount,
  isHost,
  hostToken = null,
  currentPlayer,
  playerSessionReady,
  amReady,
  onReady,
  onStart,
  gameMode = "classic",
  roomPolicy = "no_bots",
}: {
  pin: string;
  joinUrl: string;
  notice: string | null;
  players: GamePlayer[];
  readyPlayers: Set<string>;
  readyCount: number;
  isHost: boolean;
  hostToken?: string | null;
  currentPlayer: GamePlayer | null;
  playerSessionReady: boolean;
  amReady: boolean;
  onReady: () => void;
  onStart: () => void;
  gameMode?: string;
  roomPolicy?: string;
}) {
  return (
    <div className="container game-lobby">
      <GameNotice notice={notice} maxWidth={640} />
      <div className="card game-lobby-card">
        <header className="game-lobby-heading">
        <p className="game-lobby-role">{isHost ? currentPlayer ? "Hosting and playing" : "Hosting only" : currentPlayer ? "Playing" : "Viewing lobby"}</p>
        <h1 className="font-display game-lobby-title">{isHost ? "Waiting for players…" : "Waiting for host…"}</h1>
        {gameMode !== "classic" && (
          <div className="game-lobby-mode-pill">
            {gameMode === "survival" ? "💀 Survival Mode" : "👥 Team Battle"}
          </div>
        )}
        {roomPolicy !== "no_bots" && (
          <div className="game-lobby-mode-pill">
            {roomPolicy === "bot_arena" ? "⚔️ Bot Arena" : "🤖 AI Bots Allowed"}
          </div>
        )}

        </header>
        <div className="game-lobby-pin-area lobby-pin-qr">
          <div>
            <div className="game-lobby-pin-label">Game PIN</div>
            <div className="game-lobby-pin-value">{pin}</div>
            <p className="game-lobby-address">quizworld.xyz/join</p>
          </div>
          <div className="game-lobby-divider" />
          <div>
            <QrCode value={joinUrl} size={160} label="Scan to join" className="qr-code qr-code-sm" />
            <div className="game-lobby-qr-label">Scan to join</div>
          </div>
        </div>

        <section className="game-lobby-roster" aria-label="Players and game controls">
        <p className="game-lobby-ready-count" role="status">{readyCount}/{players.length} players ready</p>
        {players.length === 0 && <p className="game-lobby-empty">Share the PIN to bring everyone together.</p>}
        {players.length > 0 && (
          <>
            <div className="game-lobby-players">
              {players.map((player) => (
                <div
                  key={player.id}
                  className={`game-lobby-player${readyPlayers.has(player.id) ? " is-ready" : ""}`}
                >
                  <span>{player.avatar || "🎮"}</span>
                  <span className="game-lobby-player-name">
                    {player.nickname}
                    {player.is_bot && <span className="game-lobby-bot-badge">BOT</span>}
                    {player.id === currentPlayer?.id && <small className="game-lobby-you"> You</small>}
                  </span>
                  {readyPlayers.has(player.id) && (
                    <span className="game-lobby-ready-badge">✅ Ready</span>
                  )}
                </div>
              ))}
            </div>
          </>
        )}

        {currentPlayer && !amReady && (
          <button onClick={onReady} className="btn btn-primary" style={{ width: "100%", marginBottom: "0.75rem" }}>
            Ready ✅
          </button>
        )}
        {currentPlayer && amReady && (
          <div className="game-lobby-you-ready">✅ You&apos;re ready!</div>
        )}
        {isHost && (
          <div className="game-lobby-host-controls">
            <p className="eyebrow">Host controls</p>
            {gameMode === "survival" && players.length < 2 && players.length > 0 && (
              <div className="game-lobby-warning">⚠️ Survival needs at least 2 players</div>
            )}
            {gameMode === "team" && players.length < 2 && players.length > 0 && (
              <div className="game-lobby-warning">⚠️ Team Battle needs at least 2 players</div>
            )}
            <button
              onClick={onStart}
              disabled={players.length === 0 || (gameMode === "team" && players.length < 2) || (gameMode === "survival" && players.length < 2)}
              className="btn btn-primary btn-lg"
              style={{ width: "100%" }}
            >
              {players.length === 0 ? "Waiting for players..."
                : gameMode === "team" && players.length < 2 ? "Need 2+ players for Team Battle"
                : gameMode === "survival" && players.length < 2 ? "Need 2+ players for Survival"
                : "Start Game 🚀"}
            </button>
            {hostToken && <LobbyBotInvite pin={pin} hostToken={hostToken} roomPolicy={roomPolicy} />}
          </div>
        )}
        {!isHost && !currentPlayer && playerSessionReady && (
          <Link href={`/join?pin=${pin}`} className="btn btn-secondary">
            Join this game
          </Link>
        )}
        </section>
      </div>
    </div>
  );
}
