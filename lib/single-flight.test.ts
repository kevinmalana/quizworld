import assert from "node:assert/strict";
import test from "node:test";

import { createSingleFlight } from "./single-flight";

test("a double tap runs the write once", async () => {
  const flight = createSingleFlight();
  let writes = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const first = flight.run("create", async () => { writes += 1; await gate; return "group"; });
  const second = flight.run("create", async () => { writes += 1; return "duplicate"; });
  assert.equal(flight.isBusy("create"), true);
  assert.equal(await second, undefined);
  release();
  assert.equal(await first, "group");
  assert.equal(writes, 1);
  assert.equal(flight.isBusy("create"), false);
});

test("different keys run independently and a failure releases the key", async () => {
  const flight = createSingleFlight();
  await assert.rejects(flight.run("accept:1", async () => { throw new Error("offline"); }));
  assert.equal(flight.isBusy("accept:1"), false);
  const [a, b] = await Promise.all([
    flight.run("accept:1", async () => "a"),
    flight.run("accept:2", async () => "b"),
  ]);
  assert.deepEqual([a, b], ["a", "b"]);
});
