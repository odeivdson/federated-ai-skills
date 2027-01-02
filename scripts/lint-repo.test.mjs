import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkFileEncodings, checkScriptSizeBudgets, checkTokenBudgets, lintRepo } from "./lint-repo.mjs";

test("checkFileEncodings passes clean UTF-8 and flags UTF-8 BOM and ANSI/Latin-1 bytes", () => {
  const dir = mkdtempSync(join(tmpdir(), "lint-encoding-"));
  try {
    const cleanFile = join(dir, "clean.mjs");
    const bomFile = join(dir, "bom.mjs");
    const utf16File = join(dir, "utf16.mjs");
    const ansiFile = join(dir, "ansi.mjs");

    writeFileSync(cleanFile, Buffer.from("export const msg = 'Ação concluída';\n", "utf8"));
    writeFileSync(bomFile, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("export const x = 1;\n", "utf8")]));
    writeFileSync(utf16File, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("x", "utf16le")]));
    // 0xE7 = 'ç' in Windows-1252/Latin-1 (invalid standalone UTF-8 byte)
    writeFileSync(ansiFile, Buffer.from([0x61, 0xe7, 0x61, 0x6f, 0x0a]));

    const errors = checkFileEncodings([cleanFile, bomFile, utf16File, ansiFile], dir);
    assert.equal(errors.length, 3);
    assert.ok(errors.some((e) => e.includes("UTF-8 BOM detected in bom.mjs")));
    assert.ok(errors.some((e) => e.includes("UTF-16 BOM detected in utf16.mjs")));
    assert.ok(errors.some((e) => e.includes("non-UTF-8") && e.includes("ansi.mjs")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("checkTokenBudgets warns on oversized catalog summaries and prompt docs", () => {
  const dir = mkdtempSync(join(tmpdir(), "lint-budget-"));
  try {
    mkdirSync(join(dir, "skills", "demo"), { recursive: true });
    writeFileSync(
      join(dir, "catalog.json"),
      JSON.stringify({
        skills: [{ name: "demo", summary: "x".repeat(250) }],
        agents: [],
      }),
      "utf8",
    );
    writeFileSync(join(dir, "skills", "demo", "SKILL.md"), "line\n".repeat(260), "utf8");

    const warnings = checkTokenBudgets(dir);
    assert.equal(warnings.length, 2);
    assert.ok(warnings.some((w) => w.includes("catalog.json skills[demo].summary")));
    assert.ok(warnings.some((w) => w.includes("skills/demo/SKILL.md")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("checkScriptSizeBudgets warns on production scripts over 800 lines and ignores tests", () => {
  const dir = mkdtempSync(join(tmpdir(), "lint-size-"));
  try {
    mkdirSync(join(dir, "scripts"), { recursive: true });
    const bigProd = join(dir, "scripts", "big.mjs");
    const bigTest = join(dir, "scripts", "big.test.mjs");
    writeFileSync(bigProd, "export const x = 1;\n".repeat(810), "utf8");
    writeFileSync(bigTest, "// test\n".repeat(810), "utf8");

    const warnings = checkScriptSizeBudgets([bigProd, bigTest], dir, 800);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /scripts\/big\.mjs/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("lintRepo passes on the repository with zero errors", async () => {
  const { errors, checkedFiles } = await lintRepo();
  assert.deepEqual(errors, []);
  assert.ok(checkedFiles > 0);
});
