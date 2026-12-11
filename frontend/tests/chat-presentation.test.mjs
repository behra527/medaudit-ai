import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chronologicalAnswers,
  nearChatBottom,
} from "../src/lib/chatPresentation.ts";
test("newest-first API history renders oldest-to-newest without mutation", () => {
  const newest = [{ query: "third" }, { query: "second" }, { query: "first" }];
  assert.deepEqual(
    chronologicalAnswers(newest).map((a) => a.query),
    ["first", "second", "third"],
  );
  assert.equal(newest[0].query, "third");
});
test("new answers append visually below previous turns", () => {
  const before = [{ query: "second" }, { query: "first" }];
  assert.deepEqual(
    chronologicalAnswers([{ query: "third" }, ...before]).map((a) => a.query),
    ["first", "second", "third"],
  );
  assert.deepEqual(chronologicalAnswers([]), []);
});
test("autofollow only near the bottom, including a short transcript", () => {
  assert.equal(nearChatBottom(1200, 700, 500), true);
  assert.equal(nearChatBottom(1200, 620, 500), true);
  assert.equal(nearChatBottom(1200, 619, 500), false);
  assert.equal(nearChatBottom(200, 0, 500), true);
});
