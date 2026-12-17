import test from "node:test";
import assert from "node:assert/strict";
import { subjectFor } from "../components/shared/subject-icon";
import { CATEGORY_EMOJIS } from "./shared";

test("common subjects get their own icon and tone", () => {
  assert.deepEqual(subjectFor("Geography"), { icon: "globe", tone: "teal" });
  assert.deepEqual(subjectFor("Space & Astronomy"), { icon: "rocket", tone: "blue" });
  assert.deepEqual(subjectFor("Science & Nature"), { icon: "flask", tone: "teal" });
  assert.equal(subjectFor("Music").icon, "note");
  assert.equal(subjectFor("Musicals & Theatre").icon, "mask");
  assert.equal(subjectFor("Cars & Automotive").icon, "car");
});

test("unknown or empty subjects fall back to a neutral pin", () => {
  assert.deepEqual(subjectFor(""), { icon: "pin", tone: "slate" });
  assert.deepEqual(subjectFor(null), { icon: "pin", tone: "slate" });
  assert.deepEqual(subjectFor("Underwater Basket Weaving"), { icon: "pin", tone: "slate" });
});

test("every catalogue category except Other has a real icon", () => {
  const missing = Object.keys(CATEGORY_EMOJIS).filter(c => c !== "Other" && subjectFor(c).icon === "pin");
  assert.deepEqual(missing, []);
});
