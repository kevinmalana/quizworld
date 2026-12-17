import assert from "node:assert/strict";
import test from "node:test";

import { pickHostReport } from "./report-lookup";

test("a reused PIN still returns the caller's own report", () => {
  const rows = [
    { id: "other-later", host_id: "host-b", finished_at: "2026-12-10T10:00:00Z" },
    { id: "mine", host_id: "host-a", finished_at: "2026-11-01T10:00:00Z" },
  ];
  assert.deepEqual(pickHostReport(rows, "host-a"), { kind: "found", row: rows[1] });
  assert.deepEqual(pickHostReport(rows, "host-b"), { kind: "found", row: rows[0] });
});

test("a host who reused their own PIN gets the newest game", () => {
  const rows = [
    { id: "old", host_id: "host-a", finished_at: "2026-10-01T10:00:00Z" },
    { id: "new", host_id: "host-a", finished_at: "2026-12-01T10:00:00Z" },
  ];
  const pick = pickHostReport(rows, "host-a");
  assert.equal(pick.kind, "found");
  assert.equal(pick.kind === "found" && pick.row.id, "new");
});

test("someone else's PIN is forbidden and an unknown PIN is missing", () => {
  assert.deepEqual(pickHostReport([{ host_id: "host-b", finished_at: null }], "host-a"), { kind: "forbidden" });
  assert.deepEqual(pickHostReport([], "host-a"), { kind: "missing" });
  assert.deepEqual(pickHostReport(null, "host-a"), { kind: "missing" });
});
