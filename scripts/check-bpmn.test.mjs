import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { analyzeBpmnXml } from "./check-bpmn.mjs";

describe("check-bpmn", () => {
  it("passes clean Camunda 7 BPMN with valid references and default flow", () => {
    const xml = `
      <bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
                        xmlns:camunda="http://camunda.org/schema/1.0/bpmn"
                        xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
                        modeler:executionPlatform="Camunda Platform"
                        modeler:executionPlatformVersion="7.21.0">
        <bpmn:process id="order-proc" isExecutable="true">
          <bpmn:startEvent id="start_1" />
          <bpmn:exclusiveGateway id="gw_1" default="flow_default" />
          <bpmn:endEvent id="end_ok" />
          <bpmn:endEvent id="end_err" />
          <bpmn:sequenceFlow id="flow_1" sourceRef="start_1" targetRef="gw_1" />
          <bpmn:sequenceFlow id="flow_ok" sourceRef="gw_1" targetRef="end_ok" />
          <bpmn:sequenceFlow id="flow_default" sourceRef="gw_1" targetRef="end_err" />
        </bpmn:process>
        <bpmndi:BPMNDiagram id="diag_1">
          <bpmndi:BPMNPlane id="plane_1" bpmnElement="order-proc">
            <bpmndi:BPMNShape id="shape_start" bpmnElement="start_1" />
          </bpmndi:BPMNPlane>
        </bpmndi:BPMNDiagram>
      </bpmn:definitions>`;
    const report = analyzeBpmnXml(xml, "order.bpmn");
    assert.equal(report.platform, "camunda-7");
    assert.equal(report.executionPlatformVersion, "7.21.0");
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.warnings, []);
  });

  it("flags mixed C7/C8 namespaces, duplicate IDs, orphan refs, and missing default flow", () => {
    const xml = `
      <bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
                        xmlns:camunda="http://camunda.org/schema/1.0/bpmn"
                        xmlns:zeebe="http://camunda.org/schema/zeebe/1.0">
        <bpmn:process id="bad-proc">
          <bpmn:startEvent id="dup_1" />
          <bpmn:endEvent id="dup_1" />
          <bpmn:exclusiveGateway id="gw_bad" />
          <bpmn:sequenceFlow id="f1" sourceRef="dup_1" targetRef="missing_node" />
          <bpmn:sequenceFlow id="f2" sourceRef="gw_bad" targetRef="dup_1" />
          <bpmn:sequenceFlow id="f3" sourceRef="gw_bad" targetRef="dup_1" />
        </bpmn:process>
        <bpmndi:BPMNShape id="s1" bpmnElement="ghost_shape" />
      </bpmn:definitions>`;
    const report = analyzeBpmnXml(xml, "bad.bpmn");
    assert.equal(report.platform, "mixed-c7-c8");
    assert.ok(report.errors.some((e) => e.includes("Mixed Camunda 7")));
    assert.ok(report.errors.some((e) => e.includes("Duplicate id 'dup_1'")));
    assert.ok(report.errors.some((e) => e.includes("missing targetRef 'missing_node'")));
    assert.ok(report.errors.some((e) => e.includes("missing bpmnElement 'ghost_shape'")));
    assert.ok(report.warnings.some((w) => w.includes("ExclusiveGateway 'gw_bad'")));
  });
});
