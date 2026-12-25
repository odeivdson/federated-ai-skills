import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { summarizeBpmnDiff } from "./diff-bpmn-summary.mjs";

describe("diff-bpmn-summary", () => {
  it("reports visualOnly=true when only BPMNDI layout changes", () => {
    const before = `<bpmn:process id="p1"><bpmn:serviceTask id="t1" name="Pay" /></bpmn:process><bpmndi:BPMNShape id="s1" bpmnElement="t1" x="10" y="10" />`;
    const after = `<bpmn:process id="p1"><bpmn:serviceTask id="t1" name="Pay" /></bpmn:process><bpmndi:BPMNShape id="s1" bpmnElement="t1" x="100" y="80" />`;
    const res = summarizeBpmnDiff(before, after);
    assert.equal(res.visualOnly, true);
    assert.equal(res.visualChangeCount, 1);
  });

  it("reports execution changes separately from visual changes", () => {
    const before = `<bpmn:process id="p1"><bpmn:serviceTask id="t1" name="Pay" /></bpmn:process><bpmndi:BPMNShape id="s1" bpmnElement="t1" x="10" y="10" />`;
    const after = `<bpmn:process id="p1"><bpmn:serviceTask id="t1" name="Charge" /><bpmn:boundaryEvent id="b1" /></bpmn:process><bpmndi:BPMNShape id="s1" bpmnElement="t1" x="100" y="80" />`;
    const res = summarizeBpmnDiff(before, after);
    assert.equal(res.visualOnly, false);
    assert.deepEqual(res.executionChanges.added, ["bpmn:boundaryEvent:b1"]);
    assert.deepEqual(res.executionChanges.modified, ["bpmn:serviceTask:t1"]);
    assert.equal(res.visualChangeCount, 1);
  });
});
