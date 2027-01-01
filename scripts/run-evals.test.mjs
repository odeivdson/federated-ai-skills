import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseEvalFile, runEvalSuite } from "./run-evals.mjs";

describe("run-evals", () => {
  it("parses golden eval metadata, input section, and acceptance criteria count", () => {
    const sample = [
      "# Golden Eval: sample",
      "",
      "- **Target Skill:** `skills/spec-to-plan/SKILL.md`",
      "",
      "## Input Scenario",
      "- A user requests a new endpoint.",
      "",
      "## Expected Acceptance Criteria",
      "1. Lists assumptions.",
      "2. Attacks fragile premises.",
    ].join("\n");

    const parsed = parseEvalFile(sample, "sample-eval.md");
    assert.equal(parsed.target, "skills/spec-to-plan/SKILL.md");
    assert.equal(parsed.hasInput, true);
    assert.equal(parsed.criteriaCount, 2);
  });

  it("validates every golden eval in examples/evals against catalog.json and README.md", () => {
    const suite = runEvalSuite();
    assert.equal(suite.ok, true, JSON.stringify(suite.results.filter((r) => !r.ok), null, 2));
    assert.ok(suite.total >= 28);
    assert.equal(suite.failed, 0);
    assert.ok(suite.totalCriteria >= suite.total);
  });
});
