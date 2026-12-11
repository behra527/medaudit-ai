import { test } from "node:test";
import assert from "node:assert/strict";
import { runBulk } from "../src/lib/bulkProcessing.ts";
test("bulk independently submits pending rows, preserves accepted and failed rows", async () => {
  const called = [],
    updates = [];
  const rows = [
    { id: "old", state: "accepted" },
    { id: "bad-old", state: "failed" },
    { id: "a", state: "pending" },
    { id: "b", state: "pending" },
    { id: "c", state: "pending" },
  ];
  await runBulk(
    rows,
    async (r) => {
      called.push(r.id);
      if (r.id === "b") throw Error("duplicate");
    },
    (...args) => updates.push(args),
    () => false,
  );
  assert.deepEqual(called, ["a", "b", "c"]);
  assert.deepEqual(
    updates.filter((x) => x[1] !== "sending"),
    [
      ["a", "accepted"],
      ["b", "failed", "duplicate"],
      ["c", "accepted"],
    ],
  );
});
test("bulk stop prevents additional submissions", async () => {
  let stop = false;
  const called = [];
  await runBulk(
    [
      { id: "a", state: "pending" },
      { id: "b", state: "pending" },
    ],
    async (r) => {
      called.push(r.id);
      stop = true;
    },
    () => {},
    () => stop,
  );
  assert.deepEqual(called, ["a"]);
});
