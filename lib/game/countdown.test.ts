import test from "node:test";
import assert from "node:assert/strict";
import { bestStreak, countdownFraction, currentStreak } from "./countdown";
import { answerShapeFor } from "../../components/game/AnswerShape";

test("countdown fraction clamps and tolerates missing totals", () => {
  assert.equal(countdownFraction(10, 20), 0.5);
  assert.equal(countdownFraction(25, 20), 1);
  assert.equal(countdownFraction(-2, 20), 0);
  assert.equal(countdownFraction(5, 0), 1);
  assert.equal(countdownFraction(0, undefined), 0);
  assert.equal(countdownFraction(Number.NaN, 20), 0);
});

test("streaks count consecutive correct answers", () => {
  const r = (...xs: number[]) => xs.map(correct => ({ correct }));
  assert.equal(currentStreak(r()), 0);
  assert.equal(currentStreak(r(1, 0, 1, 1)), 2);
  assert.equal(currentStreak(r(1, 1, 0)), 0);
  assert.equal(bestStreak(r(1, 1, 1, 0, 1)), 3);
  assert.equal(bestStreak(r(0, 0)), 0);
});

test("answer shapes cycle in a fixed order", () => {
  assert.deepEqual([0, 1, 2, 3, 4, -1].map(answerShapeFor), ["triangle", "diamond", "circle", "square", "triangle", "square"]);
});
