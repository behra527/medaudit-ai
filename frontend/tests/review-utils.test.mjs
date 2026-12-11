import test from "node:test";
import assert from "node:assert/strict";
import {
  searchEvidence,
  csvCell,
  filterFindings,
} from "../src/lib/review-utils.mjs";
const doc = {
  id: "case-a-doc",
  title: "Admission",
  spans: [
    {
      id: "a",
      page: 1,
      section: "Medication",
      sourceText: "Sample medication record",
    },
    {
      id: "b",
      page: 2,
      section: "Follow up",
      sourceText: "Appointment date missing",
    },
  ],
};
test("search uses real query and returns only matching supplied spans", () => {
  assert.deepEqual(
    searchEvidence([doc], "appointment").map((x) => x.spanId),
    ["b"],
  );
  assert.equal(searchEvidence([doc], "unrelated").length, 0);
  assert.equal(searchEvidence([doc], "").length, 0);
});
test("case-scoped search cannot return omitted case documents", () => {
  assert.equal(searchEvidence([doc], "foreign case").length, 0);
  assert.deepEqual(searchEvidence([], "medication"), []);
});
test("review filters combine status and search", () => {
  const f = [
    {
      title: "Dose difference",
      description: "A",
      ruleId: "1",
      reviewStatus: "unreviewed",
    },
    {
      title: "Allergy",
      description: "B",
      ruleId: "2",
      reviewStatus: "expected_change",
    },
  ];
  assert.equal(filterFindings(f, "unreviewed", "dose").length, 1);
  assert.equal(filterFindings(f, "resolved", "dose").length, 0);
  assert.equal(filterFindings(f, "all", "").length, 2);
});
test("CSV export quotes newlines and blocks spreadsheet formula prefixes", () => {
  assert.equal(csvCell('a,"b"'), '"a,""b"""');
  assert.equal(csvCell("=1+2"), '"\'=1+2"');
  assert.equal(csvCell("first\nsecond"), '"first\nsecond"');
});

test("clarification stays pending and is never counted resolved", () => {
  const f = [
    {
      title: "Clarification",
      description: "A",
      ruleId: "v2",
      reviewStatus: "requires_clarification",
    },
  ];
  assert.equal(filterFindings(f, "unreviewed", "").length, 1);
  assert.equal(filterFindings(f, "resolved", "").length, 0);
});
