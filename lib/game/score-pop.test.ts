import assert from "node:assert/strict";
import test from "node:test";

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
