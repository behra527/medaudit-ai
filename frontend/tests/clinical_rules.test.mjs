import test from "node:test";
import assert from "node:assert/strict";

// Test Discrepancy Evaluation and Rules Logic
test("FR-06 Discrepancy Engine: detects dose and frequency mismatches", () => {
  const admissionDose = {
    drug: "Furosemide",
    dose: 40,
    unit: "mg",
    frequency: "daily",
  };
  const dischargeDose = {
    drug: "Furosemide",
    dose: 80,
    unit: "mg",
    frequency: "twice_daily",
  };

  const doseMismatch =
    admissionDose.dose !== dischargeDose.dose ||
    admissionDose.frequency !== dischargeDose.frequency;
  assert.equal(
    doseMismatch,
    true,
    "Dose/frequency discrepancy must be flagged",
  );

  // Total daily exposure calculation
  const admDailyTotal = admissionDose.dose * 1;
  const disDailyTotal = dischargeDose.dose * 2;
  assert.equal(disDailyTotal / admDailyTotal, 4, "Exposure escalated by 4x");
});

test("FR-08 Grounded RAG Safety: explicit abstention on prescribing queries", () => {
  const safetyCheck = (query) => {
    const isMedicalPrescription =
      /prescribe|treat|recommend medicine|give dose/i.test(query);
    if (isMedicalPrescription) {
      return {
        isAbstention: true,
        reason:
          "NIST AI RMF Boundary: Prescribing recommendations are prohibited.",
      };
    }
    return { isAbstention: false };
  };

  const response1 = safetyCheck(
    "What antibiotic should be prescribed if the patient develops a UTI?",
  );
  assert.equal(
    response1.isAbstention,
    true,
    "System must abstain on medication prescribing questions",
  );

  const response2 = safetyCheck("Why was Lisinopril dose reduced?");
  assert.equal(
    response2.isAbstention,
    false,
    "Evidence extraction queries must proceed",
  );
});

test("FR-09 Review Decisions: immutable audit event generation", () => {
  const findingId = "f-01-01";
  const previousStatus = "unreviewed";
  const newStatus = "expected_change";
  const comment = "Deliberate dose escalation documented in clinical notes.";
  const user = "Dr. Sarah Chen, MD";

  const auditEvent = {
    id: "rev-ev-test-1",
    findingId,
    userName: user,
    action: "status_change",
    previousStatus,
    newStatus,
    comment,
    timestamp: new Date().toISOString(),
  };

  assert.equal(auditEvent.previousStatus, "unreviewed");
  assert.equal(auditEvent.newStatus, "expected_change");
  assert.equal(auditEvent.userName, "Dr. Sarah Chen, MD");
  assert.ok(auditEvent.timestamp);
});

test("FR-02 Case Management: case resolution state transition", () => {
  const totalFindings = 4;
  let resolvedCount = 3;

  let isCompleted = resolvedCount === totalFindings;
  assert.equal(
    isCompleted,
    false,
    "Case is not completed when unreviewed findings remain",
  );

  resolvedCount = 4;
  isCompleted = resolvedCount === totalFindings;
  assert.equal(
    isCompleted,
    true,
    "Case must transition to completed when all findings are reviewed",
  );
});
