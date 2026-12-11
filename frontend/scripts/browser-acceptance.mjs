/** Run against a disposable synthetic database only. Real API, no mocks. */
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
const base = process.env.MEDAUDIT_TEST_URL || "http://127.0.0.1:8000";
const email = process.env.MEDAUDIT_TEST_ADMIN_EMAIL,
  password = process.env.MEDAUDIT_TEST_ADMIN_PASSWORD;
if (process.env.MEDAUDIT_DISPOSABLE_TEST_DB !== "yes" || !email || !password)
  throw Error(
    "Set MEDAUDIT_DISPOSABLE_TEST_DB=yes and test administrator credentials. Do not run against a real database.",
  );
const folder = "verification-browser";
await mkdir(folder, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  ...(process.env.MEDAUDIT_CHROMIUM_PATH
    ? { executablePath: process.env.MEDAUDIT_CHROMIUM_PATH }
    : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
});
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const nav = (label) =>
  page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name: label, exact: true });
async function login(email, password) {
  await page.goto(base);
  await page.getByRole("heading", { name: "Sign in to MedAudit AI" }).waitFor();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main navigation" }).waitFor();
}
async function layout() {
  const x = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    width: innerWidth,
  }));
  assert.ok(
    x.scroll <= x.width + 2,
    `Horizontal overflow ${x.scroll} > ${x.width}`,
  );
}
try {
  if (process.env.MEDAUDIT_TEST_SETUP_CODE) {
    await page.goto(base);
    await page.getByRole("heading", { name: "Create administrator" }).waitFor();
    await page
      .getByLabel("Server setup code")
      .fill(process.env.MEDAUDIT_TEST_SETUP_CODE);
    await page.getByLabel("Full name").fill("Synthetic Browser Admin");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByLabel("Confirm password").fill(password);
    await page
      .getByRole("button", { name: "Create administrator", exact: true })
      .click();
    await page
      .getByRole("heading", { name: "Save your recovery code" })
      .waitFor();
    await page.getByRole("button", { name: "I have saved the code" }).click();
  }
  await login(email, password);
  await page.screenshot({
    path: folder + "/admin-dashboard.png",
    fullPage: true,
  });
  await layout();
  for (const label of [
    "Operational Analytics",
    "Notifications",
    "Users & Roles",
    "Processing Jobs",
    "AI Model Registry",
    "AI Evaluation",
    "Audit Rules Engine",
    "System Monitoring",
    "Audit Logs",
    "Backup & Recovery",
    "Settings",
  ]) {
    await nav(label).click();
    await page
      .getByRole("heading", { name: label, exact: true, level: 1 })
      .waitFor();
    await layout();
  }
  await nav("Users & Roles").click();
  await page.reload();
  await page
    .getByRole("heading", { name: "Users & Roles", level: 1 })
    .waitFor();
  await nav("Dashboard").click();
  await page.goBack();
  await page
    .getByRole("heading", { name: "Users & Roles", level: 1 })
    .waitFor();
  await page.goto(base + "/#/review");
  await page.getByRole("heading", { name: /Welcome,/ }).waitFor();
  assert.match(page.url(), /#\/dashboard$/);
  // Register a unique reviewer through the real administrator UI.
  const stamp = Date.now(),
    reviewEmail = `release10-${stamp}@local.test`,
    reviewPassword = `Synthetic-${stamp}-test!`;
  await nav("Users & Roles").click();
  await page.getByRole("button", { name: "Register reviewer" }).click();
  const registration = page.getByRole("dialog");
  await registration.getByLabel("Full name").fill("Release 10 test reviewer");
  await registration.getByLabel("Email", { exact: true }).fill(reviewEmail);
  await registration.getByLabel("Department").fill("Synthetic QA");
  await registration.getByLabel("Temporary password").fill(reviewPassword);
  await registration.getByLabel("Confirm password").fill(reviewPassword);
  await registration.getByRole("button", { name: "Register reviewer" }).click();
  await registration
    .getByRole("heading", { name: "Save your recovery code" })
    .waitFor();
  const recovery = await registration.locator("code").textContent();
  assert.ok(recovery);
  await registration
    .getByRole("button", { name: "I have saved the code" })
    .click();
  await ctx.request.post(base + "/api/auth/logout");
  await login(reviewEmail, reviewPassword);
  await nav("Clinical Cases").click();
  await page.getByRole("button", { name: "Create synthetic case" }).click();
  await page.getByLabel("Case code").fill(`QA-${stamp}`);
  await page.getByLabel("Synthetic label").fill("Synthetic browser QA");
  await page.getByRole("button", { name: "Create local case" }).click();
  await page
    .getByRole("heading", { name: "Clinical Audit Workspace", exact: true })
    .waitFor();
  await nav("Upload Documents").click();
  await page.getByRole("button", { name: "Select document" }).click();
  await page.getByLabel("Select documents").setInputFiles([
    {
      name: "admission.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(
        "Drug A 5 mg once daily\nNo known allergies\nFollow-up next week",
      ),
    },
    {
      name: "medications.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Drug A 5 mg once daily"),
    },
    {
      name: "discharge.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(
        "Drug A 10 mg once daily\nNo known allergies\nFollow-up next week",
      ),
    },
  ]);
  const kinds = page
    .getByRole("dialog")
    .getByLabel("Document type", { exact: true });
  await kinds.nth(0).selectOption("admission_note");
  await kinds.nth(1).selectOption("medication_list");
  await kinds.nth(2).selectOption("discharge_summary");
  await page.getByRole("button", { name: "Upload 3 files" }).click();
  await page
    .getByText("Accepted; server processing queued")
    .nth(2)
    .waitFor({ timeout: 120000 });
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await nav("Document Library").click();
  await page.getByText("admission.txt", { exact: false }).first().waitFor();
  await page.screenshot({ path: folder + "/documents.png", fullPage: true });
  for (const label of [
    "Operational Analytics",
    "Notifications",
    "Clinical Cases",
    "Upload Documents",
    "Bulk Document Processing",
    "Document Library",
    "Clinical Extraction",
    "Semantic Search",
    "Medical AI Assistant",
    "Document Comparison",
    "Patient Timeline",
    "Case Summary",
    "Multi-Agent Audit",
    "Medical Knowledge Graph",
    "Documentation Rule Checks",
    "Discrepancy Findings",
    "Evidence Verification",
    "Audit Workspace",
    "Audit Reports",
  ]) {
    await nav(label).click();
    const name =
      label === "Audit Workspace" ? "Clinical Audit Workspace" : label;
    await page.getByRole("heading", { name, exact: true, level: 1 }).waitFor();
    await layout();
  }
  // Wait for the actual worker and exercise the real review UI and PDF export.
  const active = await page.locator("#active-case").inputValue();
  assert.ok(active);
  await expectJobs();
  await nav("Notifications").click();
  await page
    .getByText("Document processing completed", { exact: true })
    .first()
    .waitFor();
  await page
    .getByRole("button", { name: "Mark all read", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Notifications (0)", exact: true })
    .waitFor();
  await page.reload();
  await page
    .getByRole("button", { name: "Notifications (0)", exact: true })
    .waitFor();
  await page.getByText("Read", { exact: true }).first().waitFor();
  await nav("Bulk Document Processing").click();
  await page
    .locator("input[type=file]")
    .setInputFiles({
      name: "supplement.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(
        "Synthetic extra medication record\nMetformin 500 mg oral twice daily",
      ),
    });
  await page.getByLabel("Target case for supplement.txt").selectOption(active);
  await page
    .getByLabel("Category for supplement.txt")
    .selectOption("medication_list");
  await page.getByRole("button", { name: "Queue 1 pending files" }).click();
  await page.waitForFunction(
    async ({ active }) => {
      const r = await fetch("/api/cases/" + active + "/jobs");
      const j = await r.json();
      return j.length === 4 && j.every((x) => x.status === "completed");
    },
    { active },
    { timeout: 120000 },
  );
  await nav("Notifications").click();
  await page
    .getByRole("button", { name: "Notifications (1)", exact: true })
    .waitFor({ timeout: 15000 });
  async function expectJobs() {
    const until = Date.now() + 120000;
    while (Date.now() < until) {
      const j = await ctx.request.get(base + "/api/cases/" + active + "/jobs");
      const rows = await j.json();
      if (rows.length === 3 && rows.every((x) => x.status === "completed"))
        return;
      await page.waitForTimeout(500);
    }
    throw Error("Processing did not complete");
  }
  if (process.env.MEDAUDIT_CHAT_TEST === "yes") {
    await nav("Medical AI Assistant").click();
    const composer = page.getByRole("textbox", {
        name: "Ask a question about this case",
      }),
      feed = page.getByRole("log", { name: "Conversation history" });
    for (const question of [
      "What medications are recorded?",
      "What allergies are documented?",
      "What follow-up details are documented?",
    ]) {
      await composer.fill(question);
      const send = page.getByRole("button", { name: "Send query" });
      await send.click();
      await feed
        .locator(".chat-turn")
        .last()
        .getByText(question, { exact: true })
        .waitFor();
      await page
        .getByRole("button", { name: "Stop query" })
        .waitFor({ state: "hidden", timeout: 120000 });
      await feed
        .locator(".chat-turn")
        .last()
        .locator(".chat-answer")
        .waitFor({ timeout: 120000 });
    }
    assert.deepEqual(await feed.locator(".chat-bubble").allTextContents(), [
      "What medications are recorded?",
      "What allergies are documented?",
      "What follow-up details are documented?",
    ]);
    assert.ok(
      await feed.evaluate(
        (e) => e.scrollHeight - e.scrollTop - e.clientHeight <= 85,
      ),
      "Latest answer should be visible",
    );
    await page.reload();
    await feed.locator(".chat-bubble").nth(2).waitFor();
    assert.equal(
      await feed.locator(".chat-bubble").last().textContent(),
      "What follow-up details are documented?",
    );
    await page.screenshot({
      path: folder + "/assistant-desktop.png",
      fullPage: true,
    });
    await layout();
    await page.setViewportSize({ width: 390, height: 844 });
    await layout();
    await composer.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: folder + "/assistant-mobile.png",
      fullPage: true,
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  await nav("Discrepancy Findings").click();
  await page
    .getByRole("button", { name: "Record decision", exact: true })
    .first()
    .waitFor();
  for (
    let i = 0;
    i < 50 &&
    (await page
      .getByRole("button", { name: "Record decision", exact: true })
      .count());
    i++
  ) {
    await page
      .getByRole("button", { name: "Record decision", exact: true })
      .first()
      .click();
    const d = page.getByRole("dialog");
    await d.getByRole("radio", { name: /Expected Change/ }).check();
    await d.getByLabel("Reviewer notes").fill("Synthetic QA decision");
    await d.getByRole("button", { name: "Save decision" }).click();
    await d.waitFor({ state: "hidden" });
  }
  assert.equal(
    await page
      .getByRole("button", { name: "Record decision", exact: true })
      .count(),
    0,
    "Unreviewed findings remain",
  );
  await nav("Audit Reports").click();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Finalize case" }).click();
  await page.getByRole("button", { name: "Export final PDF" }).waitFor();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export final PDF" }).click();
  const pdf = await download;
  assert.ok(pdf.suggestedFilename().endsWith(".pdf"));
  await page.getByRole("button", { name: "Preview PDF", exact: true }).click();
  await page.getByRole("dialog").getByTitle("Audit report PDF").waitFor();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await nav("Audit Workspace").click();
  await page.screenshot({
    path: folder + "/review-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Toggle sidebar" }).click();
  await nav("Dashboard").click();
  await layout();
  await page.screenshot({
    path: folder + "/review-mobile.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await ctx.request.post(base + "/api/auth/logout");
  await page.goto(base);
  await page.getByRole("button", { name: "Forgot password?" }).click();
  await page.getByLabel("Email address").fill(reviewEmail);
  await page.getByLabel("Recovery code").fill(recovery);
  const newPassword = reviewPassword + "-new";
  await page.getByLabel("New password", { exact: true }).fill(newPassword);
  await page.getByLabel("Confirm password").fill(newPassword);
  await page
    .getByRole("button", { name: "Reset password", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Save your recovery code" })
    .waitFor();
  await page.getByRole("button", { name: "I have saved the code" }).click();
  await login(reviewEmail, newPassword);
  assert.deepEqual(errors, []);
  console.log(
    "PASS: authenticated routes, all 32 module navigation entries, setup/registration, recovery, refresh/back, case creation, upload, notification read persistence and new completion, bulk upload, review, final PDF and responsive layout smoke checks.",
  );
} finally {
  await browser.close();
}
