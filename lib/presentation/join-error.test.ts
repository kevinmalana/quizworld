import assert from "node:assert/strict";
import test from "node:test";

import { presentationJoinErrorMessage } from "./join-error";

const OFFLINE = "We couldn't reach QuizWorld. Check your connection and try again.";

test("browser network failures never show raw text", () => {
  assert.equal(presentationJoinErrorMessage(new TypeError("Failed to fetch")), OFFLINE);
  assert.equal(presentationJoinErrorMessage(new TypeError("Load failed")), OFFLINE);
  assert.equal(presentationJoinErrorMessage(new Error("NetworkError when attempting to fetch resource.")), OFFLINE);
});

test("unknown or inactive codes explain the code problem", () => {
  assert.match(presentationJoinErrorMessage(new Error("Presentation not found")), /doesn't match an active presentation/);
  assert.match(presentationJoinErrorMessage(new Error("Presentation is not live")), /doesn't match an active presentation/);
});

test("technical parse failures get a generic retry, server sentences pass through", () => {
  assert.equal(presentationJoinErrorMessage(new SyntaxError("Unexpected token < in JSON")), "Could not join the presentation. Please try again.");
  assert.equal(presentationJoinErrorMessage(new Error("Presentation join response was incomplete.")), "Could not join the presentation. Please try again.");
  assert.equal(presentationJoinErrorMessage("boom"), "Could not join the presentation. Please try again.");
  assert.equal(presentationJoinErrorMessage(new Error("This room is full.")), "This room is full.");
});
