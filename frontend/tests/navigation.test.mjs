import { test } from "node:test";
import assert from "node:assert/strict";
import { canNavigate, navigationFor } from "../src/lib/navigation.ts";
test("all approved portal modules have unique routes", () => {
  for (const [role, count] of [
    ["administrator", 12],
    ["clinical_reviewer", 20],
  ]) {
    const items = navigationFor(role).flatMap((g) => g.items.map((i) => i[0]));
    assert.equal(items.length, count);
    assert.equal(new Set(items).size, count);
  }
});
test("demo route access is role-specific", () => {
  assert.equal(canNavigate("administrator", "review"), false);
  assert.equal(canNavigate("clinical_reviewer", "users"), false);
  assert.equal(canNavigate("administrator", "jobs"), true);
  assert.equal(canNavigate("clinical_reviewer", "evidence"), true);
  assert.equal(canNavigate("administrator", "dashboard"), true);
});
test("multi-agent audit is a reviewer-only route", () => {
  assert.equal(canNavigate("clinical_reviewer", "agents"), true);
  assert.equal(canNavigate("administrator", "agents"), false);
});

test("graph and rules enforce role navigation", () => {
  assert.equal(canNavigate("administrator", "rules_admin"), true);
  assert.equal(canNavigate("clinical_reviewer", "rules_admin"), false);
  for (const tab of ["graph", "checks"]) {
    assert.equal(canNavigate("clinical_reviewer", tab), true);
    assert.equal(canNavigate("administrator", tab), false);
  }
});

test("analytics and inbox are shared but bulk is reviewer-only", () => {
  for (const role of ["administrator", "clinical_reviewer"]) {
    assert.equal(canNavigate(role, "analytics"), true);
    assert.equal(canNavigate(role, "notifications"), true);
  }
  assert.equal(canNavigate("administrator", "bulk"), false);
  assert.equal(canNavigate("clinical_reviewer", "bulk"), true);
});
