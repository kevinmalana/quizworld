import assert from "node:assert/strict";
import test from "node:test";

import { readFileSync } from "node:fs";

import { scorePopPoints } from "./score-pop";

test("the pop shows the points Phoenix awarded, whatever the question is worth", () => {
  // 500-point question answered at half time: server awards 375, not 750.
  assert.equal(scorePopPoints({ is_correct: true, points_awarded: 375 }), 375);
  // 2000-point question answered instantly: server awards 2000, not 1000.
  assert.equal(scorePopPoints({ is_correct: true, points_awarded: 2000 }), 2000);
});

test("no pop for wrong, unscored, missing or malformed answers", () => {
  assert.equal(scorePopPoints({ is_correct: false, points_awarded: 0 }), null);
  assert.equal(scorePopPoints({ is_correct: null, points_awarded: 0 }), null);
  assert.equal(scorePopPoints({ is_correct: true }), null);
  assert.equal(scorePopPoints({ is_correct: true, points_awarded: "900" }), null);
  assert.equal(scorePopPoints({ is_correct: true, points_awarded: 0 }), null);
  assert.equal(scorePopPoints(null), null);
});

test("score pop and right/wrong flash render on the reveal screen, where they are set", () => {
  // Both are set when the round turns to "reveal"; drawing them only on the
  // active-question screen meant players never saw them (found in a live game).
  const page = readFileSync(new URL("../../app/game/[pin]/page.tsx", import.meta.url), "utf8");
  const reveal = page.slice(page.indexOf('if (gameStatus === "reveal" && currentQuestion)'));
  const active = page.slice(page.indexOf('if (gameStatus === "active" && currentQuestion)'), page.indexOf('if (gameStatus === "reveal" && currentQuestion)'));
  assert.ok(reveal.length > 0 && active.length > 0);
  assert.match(reveal.slice(0, 1500), /game-score-pop/);
  assert.match(reveal.slice(0, 1500), /game-feedback-overlay/);
  assert.doesNotMatch(active, /game-score-pop|game-feedback-overlay/);
});

test("score pop is anchored under the header so it never covers the reveal list", () => {
  const css = readFileSync(new URL("../../styles/game.css", import.meta.url), "utf8");
  const rules = [...css.matchAll(/\.game-score-pop \{([^}]*)\}/g)].map(m => m[1]);
  const anchored = rules.findLastIndex(r => /top: calc\(var\(--nav-height/.test(r) && /bottom: auto/.test(r));
  const lastPositioned = rules.findLastIndex(r => /\b(top|bottom):/.test(r));
  assert.ok(anchored >= 0 && anchored === lastPositioned, "the last rule that positions the pop anchors it under the header");
});

test("right/wrong feedback glows at the screen edge without covering the reveal list", () => {
  const css = readFileSync(new URL("../../styles/game.css", import.meta.url), "utf8");
  const tail = css.slice(css.lastIndexOf("Right/wrong feedback"));
  assert.match(tail, /\.game-feedback-overlay \{ background: none !important;/);
  assert.match(tail, /\.game-feedback-overlay\.is-correct \{ box-shadow: inset/);
  assert.match(tail, /\.game-feedback-overlay \.game-feedback-icon \{ position: absolute; width: 1px;/);
});

test("podium keeps empty places so the winner stays centred with fewer than three players", () => {
  const panel = readFileSync(new URL("../../components/game/GameFinishedPanel.tsx", import.meta.url), "utf8");
  assert.equal(panel.match(/className="game-podium-slot is-empty" aria-hidden="true"/g)?.length, 2);
  assert.doesNotMatch(panel, /if \(!(player|team)\) return null;/);
});
