import test from "node:test";
import assert from "node:assert/strict";
import { readIntake } from "../src/lib/documentIntake.ts";
test("valid TXT and checksum", async () => {
  const f = new File(["synthetic record"], "case.txt", { type: "text/plain" });
  const x = await readIntake(f);
  assert.equal(x.text, "synthetic record");
  assert.equal(x.checksum.length, 64);
  assert.equal(x.ext, "txt");
});
test("reject renamed PDF and binary TXT", async () => {
  await assert.rejects(
    readIntake(new File(["bad"], "case.pdf", { type: "application/pdf" })),
    /header/,
  );
  await assert.rejects(
    readIntake(
      new File([new Uint8Array([255, 254])], "case.txt", {
        type: "text/plain",
      }),
    ),
    /UTF-8/,
  );
});
test("reject empty and unsupported documents", async () => {
  await assert.rejects(readIntake(new File([], "case.txt")), /non-empty/);
  await assert.rejects(readIntake(new File(["a"], "case.exe")), /Only PDF/);
});
