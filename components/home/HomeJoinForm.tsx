"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { compactPin } from "@/lib/game/entry-pin";

export function HomeJoinForm() {
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState("");

  function handleJoin(event: React.FormEvent) {
    event.preventDefault();
    const value = compactPin(pin);
    if (!pin.trim()) { setPinError("Enter your game PIN to continue"); return; }
    if (!value && /[^A-Za-z0-9\s-]/.test(pin)) { setPinError("Use only letters and numbers in your PIN"); return; }
    if (value?.length !== 6) { setPinError("Game PINs are 6 characters"); return; }
    setPinError("");
    router.push(`/join?pin=${encodeURIComponent(value)}`);
  }

  return (
    <form action="/join" method="get" onSubmit={handleJoin} className="home-inline-join">
      <label htmlFor="home-pin" className="field-label">Game PIN</label>
      <input
        id="home-pin"
        name="pin"
        type="text"
        autoCapitalize="characters"
        autoComplete="off"
        spellCheck={false}
        placeholder="Game PIN"
        className={`input-pin ${pinError ? "input-pin--error" : ""}`}
        value={pin}
        onChange={(event) => {
          setPin(event.target.value.replace(/[a-z]/g, (letter) => letter.toUpperCase()));
          setPinError("");
        }}
        aria-invalid={!!pinError}
        aria-describedby={pinError ? "home-pin-error" : undefined}
      />
      <button type="submit" className="btn btn-primary">Enter Game</button>
      {pinError && <p id="home-pin-error" className="home-pin-error" role="alert">{pinError}</p>}
    </form>
  );
}
