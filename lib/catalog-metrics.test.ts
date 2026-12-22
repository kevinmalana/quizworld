import assert from "node:assert/strict";
import test from "node:test";

import { FEATURED_SORT_HINT, PLAY_COUNTER_PROVENANCE } from "./catalog-metrics";

test("play counters are described with their seeded and unverified provenance", () => {
  assert.match(PLAY_COUNTER_PROVENANCE, /seed/i);
  assert.match(PLAY_COUNTER_PROVENANCE, /anonym/i);
  assert.match(PLAY_COUNTER_PROVENANCE, /not.{0,40}verified/i);
  assert.ok(PLAY_COUNTER_PROVENANCE.length > 40 && PLAY_COUNTER_PROVENANCE.length < 300);
});

test("the default order admits it is not verified popularity", () => {
  assert.match(FEATURED_SORT_HINT, /seeded/i);
  assert.match(FEATURED_SORT_HINT, /not on verified popularity/i);
});
