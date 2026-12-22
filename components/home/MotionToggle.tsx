"use client";

import { useState } from "react";

/** Looping motion longer than five seconds needs a visible way to stop it. */
export function MotionToggle() {
  const [paused, setPaused] = useState(false);
  return (
    <button type="button" className="motion-toggle" aria-pressed={paused} onClick={(event) => {
      const next = !paused;
      setPaused(next);
      event.currentTarget.closest(".home-root")?.toggleAttribute("data-motion-paused", next);
    }}>
      {paused ? "Play motion" : "Pause motion"}
    </button>
  );
}
