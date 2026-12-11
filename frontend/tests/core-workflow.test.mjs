import { test } from "node:test";
import assert from "node:assert/strict";
import { routeFromHash, routeHash } from "../src/lib/navigation.ts";
import { tableOrder, pageWindow } from "../src/lib/tableState.ts";
import { validateUploadMeta, uploadProgress } from "../src/lib/uploadQueue.ts";
import { evidenceParts } from "../src/lib/evidence.ts";
test("browser hash route round trip, invalid and unauthorized routes", () => {
  assert.equal(
    routeFromHash("clinical_reviewer", routeHash("review")),
    "review",
  );
  assert.equal(routeFromHash("administrator", "#/users"), "users");
  assert.equal(routeFromHash("administrator", "#/review"), "dashboard");
  assert.equal(routeFromHash("clinical_reviewer", "#/users"), "dashboard");
  assert.equal(routeFromHash("administrator", "#/not-a-route"), "dashboard");
  assert.equal(routeFromHash("clinical_reviewer", ""), "dashboard");
});
test("data table filters without mutating rows and sorts numbers naturally", () => {
  const rows = [
    ["Beta", "10"],
    ["alpha", "2"],
    ["Beta", "1"],
  ];
  assert.deepEqual(tableOrder(rows, " beta ", 1, "asc"), [2, 0]);
  assert.deepEqual(tableOrder(rows, "", 1, "desc"), [0, 1, 2]);
  assert.deepEqual(tableOrder(rows, "", 0, "asc"), [1, 0, 2]);
  assert.deepEqual(tableOrder(rows, "none", null, "asc"), []);
  assert.deepEqual(rows, [
    ["Beta", "10"],
    ["alpha", "2"],
    ["Beta", "1"],
  ]);
});
test("pagination clamps when a filter reduces result count", () => {
  assert.deepEqual(pageWindow(0, 9, 10), {
    page: 0,
    last: 0,
    start: 0,
    end: 0,
  });
  assert.deepEqual(pageWindow(11, 9, 10), {
    page: 1,
    last: 1,
    start: 10,
    end: 11,
  });
  assert.deepEqual(pageWindow(101, 2, 25), {
    page: 2,
    last: 4,
    start: 50,
    end: 75,
  });
});
test("batch intake validates configured per-file size and extension", () => {
  assert.equal(validateUploadMeta({ name: "NOTE.PDF", size: 100 }, 1), "");
  assert.match(
    validateUploadMeta({ name: "bad.exe", size: 100 }, 1),
    /PDF, TXT, PNG and JPEG/,
  );
  assert.match(validateUploadMeta({ name: "empty.txt", size: 0 }, 1), /empty/);
  assert.equal(validateUploadMeta({ name: "limit.txt", size: 1048576 }, 1), "");
  assert.match(
    validateUploadMeta({ name: "large.txt", size: 1048577 }, 1),
    /1 MB/,
  );
});
test("transfer progress is bounded and unknown lengths are indeterminate", () => {
  assert.equal(uploadProgress(50, 100), 50);
  assert.equal(uploadProgress(100, 100), 100);
  assert.equal(uploadProgress(120, 100), 100);
  assert.equal(uploadProgress(5, 0), null);
});
test("exact source offset honors code points and repeated passages", () => {
  const content = "🩺 Drug A. Drug A.";
  const start = Array.from("🩺 Drug A. ").length;
  const parts = evidenceParts(content, {
    startOffset: start,
    endOffset: start + 6,
    sourceText: "Drug A",
  });
  assert.deepEqual(parts, {
    before: "🩺 Drug A. ",
    quote: "Drug A",
    after: ".",
  });
  assert.equal(
    evidenceParts(content, {
      startOffset: start - 1,
      endOffset: start + 5,
      sourceText: "Drug A",
    }),
    null,
  );
  assert.equal(
    evidenceParts(content, {
      startOffset: -1,
      endOffset: 3,
      sourceText: "Drug",
    }),
    null,
  );
  assert.equal(
    evidenceParts(content, {
      startOffset: 0,
      endOffset: 100,
      sourceText: content,
    }),
    null,
  );
});
test("upload transport sends unchanged multipart fields to real API path and reports XHR bytes", async () => {
  const { postDocument } = await import("../src/lib/uploadTransport.ts");
  const old = globalThis.XMLHttpRequest;
  let sent;
  class MockXHR {
    upload = {};
    status = 200;
    responseText = '{"id":"doc","caseId":"test","processingState":"queued"}';
    open(method, path) {
      this.method = method;
      this.path = path;
    }
    send(form) {
      sent = {
        path: this.path,
        method: this.method,
        type: form.get("type"),
        replaces: form.get("replaces"),
      };
      this.upload.onprogress({ lengthComputable: true, loaded: 3, total: 4 });
      this.onload();
    }
  }
  globalThis.XMLHttpRequest = MockXHR;
  try {
    const form = new FormData();
    form.append("type", "medication_list");
    form.append("replaces", "old-id");
    let percent;
    await postDocument("/cases/test/documents", form, (p) => (percent = p));
    assert.deepEqual(sent, {
      path: "/api/cases/test/documents",
      method: "POST",
      type: "medication_list",
      replaces: "old-id",
    });
    assert.equal(percent, 75);
  } finally {
    globalThis.XMLHttpRequest = old;
  }
});
test("upload transport exposes server rejection and does not mark it successful", async () => {
  const { postDocument } = await import("../src/lib/uploadTransport.ts");
  const old = globalThis.XMLHttpRequest;
  class MockXHR {
    upload = {};
    status = 409;
    responseText = '{"detail":"Duplicate document"}';
    open() {}
    send() {
      this.onload();
    }
  }
  globalThis.XMLHttpRequest = MockXHR;
  try {
    await assert.rejects(
      postDocument("/cases/test/documents", new FormData()),
      /Duplicate document/,
    );
  } finally {
    globalThis.XMLHttpRequest = old;
  }
});

import { replacementCandidates } from "../src/lib/uploadQueue.ts";
test("replacement picker includes active and withdrawn same-category heads only", () => {
  const docs = [
    { id: "a", type: "discharge_summary", processingState: "indexed" },
    { id: "b", type: "discharge_summary", processingState: "rejected" },
    { id: "c", type: "admission_note", processingState: "indexed" },
    { id: "d", type: "discharge_summary", processingState: "queued" },
    {
      id: "e",
      type: "discharge_summary",
      processingState: "rejected",
      supersededByDocumentId: "a",
    },
    { id: "f", type: "discharge_summary", processingState: "indexed" },
    {
      id: "g",
      type: "discharge_summary",
      processingState: "failed",
      replacesDocumentId: "f",
    },
  ];
  assert.deepEqual(
    replacementCandidates(docs, "discharge_summary").map((x) => x.id),
    ["a", "b"],
  );
  assert.deepEqual(
    replacementCandidates(docs, "discharge_summary", ["a"]).map((x) => x.id),
    ["b"],
  );
});
