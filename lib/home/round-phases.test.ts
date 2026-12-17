import assert from "node:assert/strict";
import test from "node:test";

import { nextRoundPhase, ROUND_PHASES } from "./round-phases";

test("the example round cycles gather → play → reveal and loops", () => {
  assert.equal(nextRoundPhase("join"), "play");
  assert.equal(nextRoundPhase("play"), "reveal");
  assert.equal(nextRoundPhase("reveal"), "join");
});

test("phase labels keep their numbered order for the controls", () => {
  assert.deepEqual(ROUND_PHASES.map((p) => p.label), ["1. Gather", "2. Play", "3. Reveal"]);
});
