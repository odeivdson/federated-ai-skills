import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkFileEncodings } from "./lint-repo.mjs";

test("checkFileEncodings passes clean UTF-8 and flags UTF-8 BOM and ANSI/Latin-1 bytes", () => {
  const dir = mkdtempSync(join(tmpdir(), "lint-encoding-"));
  try {
    const cleanFile = join(dir, "clean.mjs");
    const bomFile = join(dir, "bom.mjs");
    const ansiFile = join(dir, "ansi.mjs");

    writeFileSync(cleanFile, Buffer.from("export const msg = 'Ação concluída';\n", "utf8"));
    writeFileSync(bomFile, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("export const x = 1;\n", "utf8")]));
    // 0xE7 = 'ç' in Windows-1252/Latin-1 (invalid standalone UTF-8 byte)
    writeFileSync(ansiFile, Buffer.from([0x61, 0xe7, 0x61, 0x6f, 0x0a]));

    const errors = checkFileEncodings([cleanFile, bomFile, ansiFile], dir);
    assert.equal(errors.length, 2);
    assert.ok(errors.some((e) => e.includes("UTF-8 BOM detected in bom.mjs")));
    assert.ok(errors.some((e) => e.includes("non-UTF-8") && e.includes("ansi.mjs")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
