import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { toToolErrorResult, toToolTextResult } from "@dev-context-mcps/shared";
import { z } from "zod";
import {
  buildCreateChangePayload,
  findWindowConflicts,
  FreshserviceClient,
  loadFreshserviceDefaults,
  validateChangePayloadAgainstSchema,
} from "./freshservice-client.js";

function assertValidChangeWindow(plannedStartDate: string, plannedEndDate: string): void {
  const startMs = Date.parse(plannedStartDate);
  const endMs = Date.parse(plannedEndDate);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    throw new Error("plannedStartDate and plannedEndDate must be valid ISO-8601 timestamps.");
  }
  if (startMs >= endMs) {
    throw new Error("plannedStartDate must be strictly earlier than plannedEndDate.");
  }
}

export interface FreshserviceToolOptions {
  allowWrites: boolean;
  defaultsPath?: string;
}

const executiveSummarySchema = z.object({
  whatChanges: z.string().min(5).max(500),
  originRef: z.string().optional(),
  affectedServices: z.array(z.string()).default([]),
  components: z
    .array(
      z.object({
        name: z.string().min(1),
        previousVersion: z.string().optional(),
        newVersion: z.string().min(1),
      }),
    )
    .default([]),
  impactNote: z.string().min(3).max(300),
  rollbackOneLiner: z.string().min(3).max(300),
});

export function registerFreshserviceTools(
  server: McpServer,
  client: FreshserviceClient,
  options: FreshserviceToolOptions,
): void {
  server.tool(
    "freshservice_list_change_fields",
    "Discover standard and custom_fields schemas (required flags and dropdown choices) for Freshservice Changes.",
    { requiredOnly: z.boolean().default(false) },
    async ({ requiredOnly }) => {
      try {
        const fields = await client.listChangeFields(requiredOnly);
        return toToolTextResult({ count: fields.length, fields });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "freshservice_search_assets",
    "Search CMDB assets/applications/services in Freshservice to get display_id values for affected services.",
    {
      query: z.string().default(""),
      limit: z.number().int().min(1).max(25).default(10),
    },
    async ({ query, limit }) => {
      try {
        const assets = await client.searchAssets(query, limit);
        return toToolTextResult({ count: assets.length, assets });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "freshservice_search_changes",
    "List recent Freshservice Changes (compact summary) with optional Freshservice query filter (e.g. group_id:50).",
    {
      limit: z.number().int().min(1).max(20).default(10),
      filterQuery: z.string().optional(),
    },
    async ({ limit, filterQuery }) => {
      try {
        const changes = await client.searchChanges(limit, filterQuery);
        return toToolTextResult({ count: changes.length, changes });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "freshservice_get_change",
    "Read full details (including planning_fields and custom_fields) of a Freshservice Change by numeric ID.",
    { changeId: z.number().int().positive() },
    async ({ changeId }) => {
      try {
        const change = await client.getChange(changeId);
        return toToolTextResult(change);
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "freshservice_clone_template_from_change",
    "Read a reference Change and its tasks to extract reusable groupId, departmentId, associatedAssetIds, customFields keys, and task structure.",
    { referenceChangeId: z.number().int().positive() },
    async ({ referenceChangeId }) => {
      try {
        const [change, tasks] = await Promise.all([
          client.getChange(referenceChangeId),
          client.listChangeTasks(referenceChangeId),
        ]);
        return toToolTextResult({
          referenceChangeId,
          templateDefaults: {
            groupId: change.groupId,
            departmentId: change.departmentId,
            changeType: change.changeType,
            priority: change.priority,
            impact: change.impact,
            risk: change.risk,
            associatedAssetIds: change.associatedAssetIds,
            customFields: change.customFields,
          },
          planningFields: change.planningFields,
          taskTemplates: tasks.map((t) => ({ title: t.title, groupId: t.groupId, descriptionText: t.descriptionText })),
        });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "freshservice_list_change_tasks",
    "List all Change Tasks associated with a Freshservice Change ID.",
    { changeId: z.number().int().positive() },
    async ({ changeId }) => {
      try {
        const tasks = await client.listChangeTasks(changeId);
        return toToolTextResult({ changeId, count: tasks.length, tasks });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "freshservice_check_window_conflicts",
    "Check for overlapping Freshservice Changes in the proposed maintenance window (optionally filtered by groupId or associatedAssetIds).",
    {
      plannedStartDate: z.string().min(10),
      plannedEndDate: z.string().min(10),
      groupId: z.number().int().positive().optional(),
      associatedAssetIds: z.array(z.number().int().positive()).optional(),
    },
    async ({ plannedStartDate, plannedEndDate, groupId, associatedAssetIds }) => {
      try {
        assertValidChangeWindow(plannedStartDate, plannedEndDate);
        const changes = await client.searchChanges(50);
        const conflicts = findWindowConflicts(changes, plannedStartDate, plannedEndDate, groupId, associatedAssetIds);
        return toToolTextResult({
          hasConflicts: conflicts.length > 0,
          conflictCount: conflicts.length,
          conflicts,
        });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "freshservice_validate_change_payload",
    "Pre-flight check: build the Change payload with local defaults and validate required fields and choices against Freshservice change_form_fields.",
    {
      subject: z.string().min(5).max(255),
      executiveSummary: executiveSummarySchema,
      reasonForChange: z.string().min(5).max(2000),
      changeImpact: z.string().min(3).max(2000),
      rolloutPlan: z.string().min(5).max(4000),
      backoutPlan: z.string().min(5).max(4000),
      plannedStartDate: z.string().min(10),
      plannedEndDate: z.string().min(10),
      changeType: z.number().int().min(1).max(4).optional(),
      priority: z.number().int().min(1).max(4).optional(),
      impact: z.number().int().min(1).max(3).optional(),
      risk: z.number().int().min(1).max(4).optional(),
      requesterId: z.number().int().positive().optional(),
      groupId: z.number().int().positive().optional(),
      departmentId: z.number().int().positive().optional(),
      associatedAssetIds: z.array(z.number().int().positive()).optional(),
      customFields: z.record(z.string(), z.unknown()).optional(),
    },
    async (input) => {
      try {
        assertValidChangeWindow(input.plannedStartDate, input.plannedEndDate);
        const defaults = loadFreshserviceDefaults(options.defaultsPath);
        const payload = buildCreateChangePayload(input, defaults);
        const fields = await client.listChangeFields(false);
        const validation = validateChangePayloadAgainstSchema(payload, fields);
        return toToolTextResult({ validation, payload });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "freshservice_create_change",
    "Create a Freshservice Change with a concise HTML Executive Summary, affected assets, component versions, and custom_fields (requires FRESHSERVICE_ALLOW_WRITES=true; otherwise returns dryRun preview).",
    {
      subject: z.string().min(5).max(255),
      executiveSummary: executiveSummarySchema,
      reasonForChange: z.string().min(5).max(2000),
      changeImpact: z.string().min(3).max(2000),
      rolloutPlan: z.string().min(5).max(4000),
      backoutPlan: z.string().min(5).max(4000),
      plannedStartDate: z.string().min(10),
      plannedEndDate: z.string().min(10),
      changeType: z.number().int().min(1).max(4).optional(),
      priority: z.number().int().min(1).max(4).optional(),
      impact: z.number().int().min(1).max(3).optional(),
      risk: z.number().int().min(1).max(4).optional(),
      requesterId: z.number().int().positive().optional(),
      groupId: z.number().int().positive().optional(),
      departmentId: z.number().int().positive().optional(),
      associatedAssetIds: z.array(z.number().int().positive()).optional(),
      customFields: z.record(z.string(), z.unknown()).optional(),
    },
    async (input) => {
      try {
        assertValidChangeWindow(input.plannedStartDate, input.plannedEndDate);
        if (!options.allowWrites) {
          const defaults = loadFreshserviceDefaults(options.defaultsPath);
          const previewPayload = buildCreateChangePayload(input, defaults);
          return toToolTextResult({
            dryRun: true,
            blockedBy: "FRESHSERVICE_ALLOW_WRITES=false",
            previewPayload,
          });
        }
        const created = await client.createChange(input);
        return toToolTextResult({ created: true, changeId: created.id });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "freshservice_update_change",
    "Update fields or custom_fields on an existing Freshservice Change (requires FRESHSERVICE_ALLOW_WRITES=true).",
    {
      changeId: z.number().int().positive(),
      subject: z.string().min(5).max(255).optional(),
      description: z.string().min(5).max(8000).optional(),
      plannedStartDate: z.string().optional(),
      plannedEndDate: z.string().optional(),
      status: z.number().int().positive().optional(),
      risk: z.number().int().min(1).max(4).optional(),
      impact: z.number().int().min(1).max(3).optional(),
      customFields: z.record(z.string(), z.unknown()).optional(),
    },
    async ({ changeId, ...updates }) => {
      if (!options.allowWrites) {
        return toToolTextResult({
          dryRun: true,
          blockedBy: "FRESHSERVICE_ALLOW_WRITES=false",
          previewUpdate: { changeId, ...updates },
        });
      }
      try {
        await client.updateChange(changeId, updates);
        return toToolTextResult({ updated: true, changeId });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "freshservice_create_change_task",
    "Create a Change Task (e.g., component version deployment or validation task) under a Freshservice Change (requires FRESHSERVICE_ALLOW_WRITES=true).",
    {
      changeId: z.number().int().positive(),
      title: z.string().min(3).max(255),
      description: z.string().min(3).max(4000),
      dueDate: z.string().optional(),
      groupId: z.number().int().positive().optional(),
      status: z.number().int().min(1).max(3).optional(),
      customFields: z.record(z.string(), z.unknown()).optional(),
    },
    async ({ changeId, ...task }) => {
      if (!options.allowWrites) {
        return toToolTextResult({
          dryRun: true,
          blockedBy: "FRESHSERVICE_ALLOW_WRITES=false",
          previewTask: { changeId, ...task },
        });
      }
      try {
        const created = await client.createChangeTask(changeId, task);
        return toToolTextResult({ created: true, changeId, taskId: created.id });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "freshservice_update_change_task",
    "Update an existing or auto-created Change Task (e.g., fill component versions, dueDate, or custom_fields) under a Freshservice Change (requires FRESHSERVICE_ALLOW_WRITES=true).",
    {
      changeId: z.number().int().positive(),
      taskId: z.number().int().positive(),
      title: z.string().min(3).max(255).optional(),
      description: z.string().min(3).max(4000).optional(),
      dueDate: z.string().optional(),
      groupId: z.number().int().positive().optional(),
      status: z.number().int().min(1).max(3).optional(),
      customFields: z.record(z.string(), z.unknown()).optional(),
    },
    async ({ changeId, taskId, ...updates }) => {
      if (!options.allowWrites) {
        return toToolTextResult({
          dryRun: true,
          blockedBy: "FRESHSERVICE_ALLOW_WRITES=false",
          previewTaskUpdate: { changeId, taskId, ...updates },
        });
      }
      try {
        await client.updateChangeTask(changeId, taskId, updates);
        return toToolTextResult({ updated: true, changeId, taskId });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "freshservice_add_change_note",
    "Add an implementation or validation note to a Freshservice Change (requires FRESHSERVICE_ALLOW_WRITES=true).",
    {
      changeId: z.number().int().positive(),
      body: z.string().min(1).max(4000),
      isPrivate: z.boolean().default(true),
    },
    async ({ changeId, body, isPrivate }) => {
      if (!options.allowWrites) {
        return toToolTextResult({
          dryRun: true,
          blockedBy: "FRESHSERVICE_ALLOW_WRITES=false",
          previewNote: { changeId, isPrivate, bodyLength: body.length },
        });
      }
      try {
        await client.addChangeNote(changeId, body, isPrivate);
        return toToolTextResult({ noted: true, changeId });
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );
}
