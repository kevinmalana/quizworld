"use client";

import { useState, useRef, useEffect, Suspense } from "react";
import { compactPin, pastePin } from "@/lib/game/entry-pin";
import { PlayerIdentityForm } from "@/components/game/PlayerIdentityForm";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { writePlayerSession, readPlayerSession } from "@/lib/player-session";
import { fetchPhoenixSession, joinPhoenixSession } from "@/lib/game-engine/client";
import { gameErrorReason, hasGameErrorReason } from "@/lib/game/command-errors";
import {
  legacySupabaseGameEngine,
  liveGameEngineMisconfigured,
} from "@/lib/game-engine/config";

const INVALID_PASTE = "Paste a 6-character PIN using letters and numbers.";
const AVATARS = ["🦁", "🐯", "🐺", "🦊", "🐸", "🦄", "🐉", "🦋", "🦅", "🐬", "🦝", "🐱"];
function JoinRoute() {
  const rawPin = useSearchParams().get("pin") ?? "";
  return <JoinForm key={rawPin} rawPin={rawPin} />;
}

function JoinForm({ rawPin }: { rawPin: string }) {
  const router = useRouter();
  const initialPin = compactPin(rawPin) ?? "";

  const [step, setStep] = useState<"pin" | "nickname">("pin");
  const [pin, setPin] = useState("");
  const [nickname, setNickname] = useState("");
  const [avatar, setAvatar] = useState(AVATARS[0]);
  const [error, setError] = useState(rawPin && !initialPin ? "Check the PIN in your link or enter it below." : "");
  const [joining, setJoining] = useState(false);

  const [digits, setDigits] = useState<string[]>(
    () => Array.from({ length: 6 }, (_, i) => initialPin[i] ?? "")
  );
  const digitRefs = useRef<(HTMLInputElement | null)[]>([]);

  const lookup = useRef<symbol | null>(null);
  const submitting = useRef(false);
  const [slow, setSlow] = useState(false);
  const editingPin = useRef(false);
  const lookupPin = useRef<(() => void) | null>(null);
  const autoLookup = useRef(false);

  useEffect(() => {
    if (step === "pin" && editingPin.current) {
      editingPin.current = false;
      digitRefs.current[0]?.select();
    }
  }, [step]);

  useEffect(() => {
    if (!joining || step !== "pin" || !lookup.current) return;
    const timer = setTimeout(() => setSlow(true), 3000);
    return () => clearTimeout(timer);
  }, [joining, step]);

  // Re-join: if player already has a valid session for this PIN, go straight to game
  useEffect(() => {
    if (initialPin.length !== 6) return;
    const existing = readPlayerSession(initialPin);
    if (existing?.playerId && existing?.playerToken) {
      setJoining(true); // show spinner during redirect
      router.replace(`/game/${initialPin}`);
      return;
    }
    // A PIN from the home page or a shared link is checked straight away, so the
    // player lands on the nickname step instead of confirming the same PIN again.
    if (!autoLookup.current) {
      autoLookup.current = true;
      lookupPin.current?.();
    }
  }, [initialPin, router]);

  if (liveGameEngineMisconfigured) {
    return (
      <div className="container game-status-panel">
        <div className="card game-status-card">
          <div className="game-status-icon">⚙️</div>
          <h2 className="font-display game-status-title">Live Games Unavailable</h2>
          <p className="game-status-text">The live game service isn't reachable right now. Please try again shortly or contact support.</p>
        </div>
      </div>
    );
  }

  if (legacySupabaseGameEngine) {
    return (
      <div className="container game-status-panel">
        <div className="card game-status-card">
          <div className="game-status-icon">🛑</div>
          <h2 className="font-display game-status-title">Live Games Unavailable</h2>
          <p className="game-status-text">Live multiplayer games are temporarily unavailable. Please check back shortly.</p>
        </div>
      </div>
    );
  }

  // A changed draft invalidates both successful and failed reads for the previous PIN.
  const editDigits = (next: string[]) => {
    if (lookup.current) {
      lookup.current = null;
      setJoining(false);
      setSlow(false);
    }
    setDigits(next);
    setError("");
  };

  const handleDigitChange = (idx: number, val: string) => {
    // Keep exactly one sanitized character per controlled input. Taking the first
    // character avoids mobile/iOS keystroke bursts duplicating the final character.
    const char = val.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 1);
    const newDigits = [...digits];
    newDigits[idx] = char;
    editDigits(newDigits);
    if (char && idx < 5) {
      digitRefs.current[idx + 1]?.focus();
    }
  };

  const handleDigitKeyDown = (idx: number, e: React.KeyboardEvent) => {
    if (e.key === "Backspace" && !digits[idx] && idx > 0) {
      digitRefs.current[idx - 1]?.focus();
    }
    if (e.key === "Enter" && digits.join("").length === 6) handlePinSubmit();
  };

  const handlePinSubmit = async () => {
    if (joining || lookup.current || error === INVALID_PASTE) return;
    const p = digits.join("").toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(p)) { setError("Enter the full 6-character PIN"); return; }

    // An explicit game link stays a game, even for a legacy all-letter PIN.
    const isPresentation = p !== initialPin && /^[A-Z]{6}$/.test(p);
    if (isPresentation) {
      router.push(`/present/join?code=${p}`);
      return;
    }
    
    const request = Symbol();
    lookup.current = request;
    setError("");
    setJoining(true);
    try {
      const { session } = await fetchPhoenixSession(p);
      if (lookup.current !== request) return;
      if (session.status !== "waiting") {
        setError("This game has already started.");
        return;
      }
      setPin(p);
      setStep("nickname");
    } catch (error) {
      if (lookup.current !== request) return;
      setError(hasGameErrorReason(error, "not_found")
        ? "Game not found. Check the PIN with your host and try again."
        : "Could not reach the game service. Your PIN is still here. Check your connection and try again.");
    } finally {
      if (lookup.current === request) {
        lookup.current = null;
        setJoining(false);
        setSlow(false);
      }
    }
  };

  lookupPin.current = handlePinSubmit;

  const handleJoinSubmit = async () => {
    if (submitting.current || joining) return;
    if (!nickname.trim()) { setError("Enter a nickname"); return; }

    submitting.current = true;
    setError("");
    setJoining(true);

    try {
      const response = await joinPhoenixSession(pin, {
        nickname: nickname.trim(),
        avatar,
      });

      if (response?.player_id && response?.player_token) {
        writePlayerSession(pin, {
          playerId: response.player_id,
          playerToken: response.player_token,
        });
        router.push(`/game/${pin}`);
        return;
      }

      // joinPhoenixSession throws on non-2xx — if we get here the response was
      // a 2xx but missing player credentials (shouldn't happen, treat as error)
      setError("Could not join this game right now. Please try again.");
    } catch (error: unknown) {
      console.error("Join game error:", error);
      const msg = error instanceof Error ? error.message : "";
      const reason = gameErrorReason(error);
      setError(
        reason === "session_closed" || reason === "not_found"
          ? "This game is no longer accepting new players."
          : reason === "invalid_player"
            ? "Enter a nickname."
            : reason === "nickname_taken"
              ? "That nickname is already taken. Choose a different one."
              : reason === "game_full"
                ? "This game is full. Ask the host to start a new session."
                : msg
                  ? msg  // show actual Phoenix error message
                  : "Could not join this game right now. Please try again."
      );
    }

    submitting.current = false;
    setJoining(false);
  };

  if (step === "nickname") {
    return (
      <div className="container join-shell">
        <PlayerIdentityForm pin={pin} nickname={nickname} avatar={avatar} error={error} joining={joining}
          onChangePin={() => {
            editingPin.current = true;
            setError("");
            setStep("pin");
          }}
          onNicknameChange={setNickname} onAvatarChange={setAvatar} onSubmit={handleJoinSubmit} />
      </div>
    );
  }

  return (
    <div className="container join-shell">
      <div className="card join-card">
        <p className="entry-eyebrow">Step 1 of 2 · Game PIN</p>
        <h1 className="font-display join-title">Join a Game</h1>
        <p className="join-subtitle" id="join-pin-help">Enter the 6-character PIN from your host. You’ll choose your nickname next.</p>

        <div className="join-pin-row">
          {digits.map((d, i) => (
            <input
              key={i}
              ref={(el) => { digitRefs.current[i] = el; }}
              type="text"
              inputMode="text"
              // 2026-08-13: explicit autoComplete/autocorrect/capitalize off on mobile.
                // iOS Safari will otherwise suggest autocorrected "B8" instead of "B" etc.
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="characters"
                spellCheck={false}
                pattern="[A-Z0-9]*"
                maxLength={1}
                value={d}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => handleDigitChange(i, e.target.value)}
                onKeyDown={(e) => handleDigitKeyDown(i, e)}
                onPaste={(e) => {
                  e.preventDefault();
                  const update = pastePin(digits, i, e.clipboardData.getData("text/plain"));
                  if (!update) {
                    editDigits(digits);
                    setError(INVALID_PASTE);
                    return;
                  }
                  editDigits(update.cells);
                  digitRefs.current[update.focus]?.focus();
                }}
                className="input-pin join-digit-input"
                aria-label={`PIN character ${i + 1}`}
                aria-describedby={error ? "join-pin-help join-pin-error" : "join-pin-help"}
                aria-invalid={error === INVALID_PASTE || error.startsWith("Game not found") || error === "Enter the full 6-character PIN"}
              />
          ))}
        </div>

        {error && (
          <div className="error-message" id="join-pin-error" role="alert">
            {error}
          </div>
        )}

        {slow && <p className="join-footnote" role="status">Still looking for your game. You can edit the PIN while you wait.</p>}
        <button onClick={handlePinSubmit} disabled={joining || error === INVALID_PASTE || digits.join("").length !== 6} className="btn btn-primary btn-lg join-submit-btn">
          {joining ? "Finding..." : "Enter Game"}
        </button>
        <div className="entry-help">
          <span>No account needed</span>
          <Link href="/present/join">Join a presentation</Link>
        </div>
      </div>
    </div>
  );
}

export default function JoinPage() {
  return (
    <Suspense fallback={<div className="container report-status">Loading...</div>}>
      <JoinRoute />
    </Suspense>
  );
}
