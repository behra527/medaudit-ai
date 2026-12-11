import test from "node:test";
import assert from "node:assert/strict";
import { requestId } from "../src/lib/requestId.ts";
import { postDocument } from "../src/lib/uploadTransport.ts";
test("request identifiers are valid v4 UUIDs without randomUUID", () => {
  const ids = Array.from({ length: 100 }, requestId);
  assert.equal(new Set(ids).size, 100);
  assert.ok(
    ids.every((s) =>
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
        s,
      ),
    ),
  );
});
test("upload rejects HTML success responses and accepts actual queue receipt", async () => {
  let response = "<!doctype html>";
  const prior = globalThis.XMLHttpRequest;
  globalThis.XMLHttpRequest = class {
    upload = {};
    status = 200;
    open() {}
    send() {
      this.responseText = response;
      this.onload();
    }
  };
  try {
    await assert.rejects(
      postDocument("/cases/test/documents", new FormData()),
      /Unexpected upload response/,
    );
    response = JSON.stringify({
      id: "doc",
      caseId: "test",
      processingState: "queued",
    });
    await postDocument("/cases/test/documents", new FormData());
  } finally {
    globalThis.XMLHttpRequest = prior;
  }
});
