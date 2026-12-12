import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface ComponentVersion {
  name: string;
  previousVersion?: string;
  newVersion: string;
}

export interface ExecutiveSummaryInput {
  whatChanges: string;
  originRef?: string;
  affectedServices: string[];
  components: ComponentVersion[];
  impactNote: string;
  rollbackOneLiner: string;
}

export interface FreshserviceDefaults {
  requesterId?: number;
  groupId?: number;
  departmentId?: number;
  changeType?: number;
  priority?: number;
  impact?: number;
  risk?: number;
  customFields?: Record<string, unknown>;
}

export interface ChangeFieldSchema {
  name: string;
  label: string;
  fieldType: string;
  required: boolean;
  choices?: string[];
}

export interface AssetSummary {
  id: number;
  displayId?: number;
  name: string;
  assetTypeId?: number;
  impact?: number;
}

export interface ChangePlanningFields {
  reasonForChange?: string;
  changeImpact?: string;
  rolloutPlan?: string;
  backoutPlan?: string;
}

export interface ChangeSummary {
  id: number;
  subject: string;
  status: number;
  priority: number;
  impact: number;
  risk: number;
  changeType: number;
  plannedStartDate?: string;
  plannedEndDate?: string;
  groupId?: number;
  departmentId?: number;
  descriptionText: string;
  planningFields?: ChangePlanningFields;
  associatedAssetIds: number[];
  customFields: Record<string, unknown>;
}

export interface ChangeTaskSummary {
  id: number;
  title: string;
  status: number;
  dueDate?: string;
  groupId?: number;
  descriptionText: string;
}

export interface CreateChangeInput {
  subject: string;
  executiveSummary: ExecutiveSummaryInput;
  reasonForChange: string;
  changeImpact: string;
  rolloutPlan: string;
  backoutPlan: string;
  plannedStartDate: string;
  plannedEndDate: string;
  changeType?: number;
  priority?: number;
  impact?: number;
  risk?: number;
  requesterId?: number;
  groupId?: number;
  departmentId?: number;
  associatedAssetIds?: number[];
  customFields?: Record<string, unknown>;
}

export interface UpdateChangeInput {
  subject?: string;
  description?: string;
  plannedStartDate?: string;
  plannedEndDate?: string;
  status?: number;
  risk?: number;
  impact?: number;
  customFields?: Record<string, unknown>;
}

export interface CreateChangeTaskInput {
  title: string;
  description: string;
  dueDate?: string;
  groupId?: number;
  status?: number;
  customFields?: Record<string, unknown>;
}

export interface UpdateChangeTaskInput {
  title?: string;
  description?: string;
  dueDate?: string;
  groupId?: number;
  status?: number;
  customFields?: Record<string, unknown>;
}

export interface ChangeValidationResult {
  valid: boolean;
  missingRequiredFields: Array<{ name: string; label: string }>;
  invalidChoiceFields: Array<{ name: string; value: unknown; allowedChoices: string[] }>;
}

export interface FreshserviceConfig {
  baseUrl: string;
  apiKey: string;
  timeoutMs: number;
  defaultsPath?: string;
}

export interface FreshserviceClient {
  listChangeFields(requiredOnly?: boolean): Promise<ChangeFieldSchema[]>;
  searchAssets(query: string, limit: number): Promise<AssetSummary[]>;
  searchChanges(limit: number, filterQuery?: string): Promise<ChangeSummary[]>;
  getChange(changeId: number): Promise<ChangeSummary>;
  listChangeTasks(changeId: number): Promise<ChangeTaskSummary[]>;
  createChange(input: CreateChangeInput): Promise<{ id: number }>;
  updateChange(changeId: number, input: UpdateChangeInput): Promise<void>;
  createChangeTask(changeId: number, input: CreateChangeTaskInput): Promise<{ id: number }>;
  updateChangeTask(changeId: number, taskId: number, input: UpdateChangeTaskInput): Promise<void>;
  addChangeNote(changeId: number, body: string, isPrivate: boolean): Promise<void>;
}

export function loadFreshserviceDefaults(
  defaultsPath: string = resolve(process.cwd(), ".ai", "freshservice-defaults.json"),
): FreshserviceDefaults {
  if (!existsSync(defaultsPath)) return {};
  try {
    const raw = JSON.parse(readFileSync(defaultsPath, "utf8")) as Record<string, unknown>;
    return {
      requesterId: typeof raw.requesterId === "number" ? raw.requesterId : undefined,
      groupId: typeof raw.groupId === "number" ? raw.groupId : undefined,
      departmentId: typeof raw.departmentId === "number" ? raw.departmentId : undefined,
      changeType: typeof raw.changeType === "number" ? raw.changeType : undefined,
      priority: typeof raw.priority === "number" ? raw.priority : undefined,
      impact: typeof raw.impact === "number" ? raw.impact : undefined,
      risk: typeof raw.risk === "number" ? raw.risk : undefined,
      customFields:
        raw.customFields && typeof raw.customFields === "object" && !Array.isArray(raw.customFields)
          ? (raw.customFields as Record<string, unknown>)
          : undefined,
    };
  } catch {
    return {};
  }
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function buildExecutiveSummaryDescription(input: ExecutiveSummaryInput): string {
  const compSummary =
    input.components.length > 0
      ? input.components
          .map((c) => `${c.name} (${c.previousVersion ? `${c.previousVersion} -> ` : ""}${c.newVersion})`)
          .join(", ")
      : "N/A";

  const lines = [
    "### Executive Summary",
    `- **What changes:** ${input.whatChanges.trim()}`,
    `- **Origin:** ${input.originRef?.trim() || "N/A"}`,
    `- **Affected apps/services:** ${input.affectedServices.join(", ") || "N/A"}`,
    `- **Components & versions:** ${compSummary}`,
    `- **Impact & rollback:** ${input.impactNote.trim()} | Rollback: ${input.rollbackOneLiner.trim()}`,
  ];

  if (input.components.length > 0) {
    lines.push("", "### Components", "| Component | Previous | New |", "| :--- | :--- | :--- |");
    for (const c of input.components) {
      lines.push(`| ${c.name} | ${c.previousVersion ?? "-"} | ${c.newVersion} |`);
    }
  }

  return lines.join("\n");
}

export function buildExecutiveSummaryHtml(input: ExecutiveSummaryInput): string {
  const compSummary =
    input.components.length > 0
      ? input.components
          .map((c) => `${c.name} (${c.previousVersion ? `${c.previousVersion} -> ` : ""}${c.newVersion})`)
          .join(", ")
      : "N/A";

  const bullets = [
    `<li><strong>What changes:</strong> ${escapeHtml(input.whatChanges.trim())}</li>`,
    `<li><strong>Origin:</strong> ${escapeHtml(input.originRef?.trim() || "N/A")}</li>`,
    `<li><strong>Affected apps/services:</strong> ${escapeHtml(input.affectedServices.join(", ") || "N/A")}</li>`,
    `<li><strong>Components &amp; versions:</strong> ${escapeHtml(compSummary)}</li>`,
    `<li><strong>Impact &amp; rollback:</strong> ${escapeHtml(input.impactNote.trim())} | Rollback: ${escapeHtml(input.rollbackOneLiner.trim())}</li>`,
  ];

  const parts = ["<h3>Executive Summary</h3>", `<ul>${bullets.join("")}</ul>`];

  if (input.components.length > 0) {
    const rows = input.components
      .map(
        (c) =>
          `<tr><td>${escapeHtml(c.name)}</td><td>${escapeHtml(c.previousVersion ?? "-")}</td><td>${escapeHtml(c.newVersion)}</td></tr>`,
      )
      .join("");
    parts.push(
      "<h3>Components</h3>",
      `<table><thead><tr><th>Component</th><th>Previous</th><th>New</th></tr></thead><tbody>${rows}</tbody></table>`,
    );
  }

  return parts.join("\n");
}

export function buildCreateChangePayload(
  input: CreateChangeInput,
  defaults: FreshserviceDefaults = {},
): Record<string, unknown> {
  const mergedCustomFields = {
    ...(defaults.customFields ?? {}),
    ...(input.customFields ?? {}),
  };

  const payload: Record<string, unknown> = {
    subject: input.subject.trim(),
    description: buildExecutiveSummaryHtml(input.executiveSummary),
    planned_start_date: input.plannedStartDate,
    planned_end_date: input.plannedEndDate,
    change_type: input.changeType ?? defaults.changeType ?? 1,
    priority: input.priority ?? defaults.priority ?? 1,
    impact: input.impact ?? defaults.impact ?? 1,
    risk: input.risk ?? defaults.risk ?? 1,
    planning_fields: {
      reason_for_change: { description: `<p>${escapeHtml(input.reasonForChange.trim())}</p>` },
      change_impact: { description: `<p>${escapeHtml(input.changeImpact.trim())}</p>` },
      rollout_plan: { description: `<p>${escapeHtml(input.rolloutPlan.trim())}</p>` },
      backout_plan: { description: `<p>${escapeHtml(input.backoutPlan.trim())}</p>` },
    },
  };

  const requesterId = input.requesterId ?? defaults.requesterId;
  const groupId = input.groupId ?? defaults.groupId;
  const departmentId = input.departmentId ?? defaults.departmentId;

  if (requesterId !== undefined) payload.requester_id = requesterId;
  if (groupId !== undefined) payload.group_id = groupId;
  if (departmentId !== undefined) payload.department_id = departmentId;
  if (input.associatedAssetIds && input.associatedAssetIds.length > 0) {
    payload.associated_assets = input.associatedAssetIds.map((id) => ({ display_id: id }));
  }
  if (Object.keys(mergedCustomFields).length > 0) {
    payload.custom_fields = mergedCustomFields;
  }

  return payload;
}

export function validateChangePayloadAgainstSchema(
  payload: Record<string, unknown>,
  fields: ChangeFieldSchema[],
): ChangeValidationResult {
  const customFields = (payload.custom_fields ?? {}) as Record<string, unknown>;
  const missingRequiredFields: Array<{ name: string; label: string }> = [];
  const invalidChoiceFields: Array<{ name: string; value: unknown; allowedChoices: string[] }> = [];

  for (const field of fields) {
    const val = field.name in payload ? payload[field.name] : customFields[field.name];
    const isEmpty = val === undefined || val === null || String(val).trim() === "";

    if (field.required && isEmpty) {
      missingRequiredFields.push({ name: field.name, label: field.label });
    }
    if (!isEmpty && field.choices && field.choices.length > 0) {
      const strVal = String(val);
      if (!field.choices.includes(strVal)) {
        invalidChoiceFields.push({ name: field.name, value: val, allowedChoices: field.choices });
      }
    }
  }

  return {
    valid: missingRequiredFields.length === 0 && invalidChoiceFields.length === 0,
    missingRequiredFields,
    invalidChoiceFields,
  };
}

export interface WindowConflict {
  id: number;
  subject: string;
  plannedStartDate: string;
  plannedEndDate: string;
  groupId?: number;
  reason: string;
}

export function findWindowConflicts(
  changes: ChangeSummary[],
  plannedStartDate: string,
  plannedEndDate: string,
  groupId?: number,
  assetIds?: number[],
): WindowConflict[] {
  const reqStart = Date.parse(plannedStartDate);
  const reqEnd = Date.parse(plannedEndDate);
  if (!Number.isFinite(reqStart) || !Number.isFinite(reqEnd) || reqStart >= reqEnd) {
    return [];
  }

  const assetSet = new Set(assetIds ?? []);
  const conflicts: WindowConflict[] = [];

  for (const ch of changes) {
    if (!ch.plannedStartDate || !ch.plannedEndDate) continue;
    const chStart = Date.parse(ch.plannedStartDate);
    const chEnd = Date.parse(ch.plannedEndDate);
    if (!Number.isFinite(chStart) || !Number.isFinite(chEnd)) continue;

    if (reqStart < chEnd && chStart < reqEnd) {
      const sameGroup = groupId !== undefined && ch.groupId === groupId;
      const sharedAssets = assetSet.size > 0 && ch.associatedAssetIds.some((id) => assetSet.has(id));
      if (groupId !== undefined || assetSet.size > 0) {
        if (!sameGroup && !sharedAssets) continue;
      }
      const reasons: string[] = [];
      if (sameGroup) reasons.push(`same group (${groupId})`);
      if (sharedAssets) reasons.push("shared affected asset");
      if (reasons.length === 0) reasons.push("overlapping time window");

      conflicts.push({
        id: ch.id,
        subject: ch.subject,
        plannedStartDate: ch.plannedStartDate,
        plannedEndDate: ch.plannedEndDate,
        groupId: ch.groupId,
        reason: reasons.join(" & "),
      });
    }
  }

  return conflicts;
}

function stripHtml(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

export class HttpFreshserviceClient implements FreshserviceClient {
  private readonly baseUrl: string;
  private readonly authHeader: string;
  private readonly timeoutMs: number;
  private readonly defaultsPath?: string;

  constructor(config: FreshserviceConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    this.timeoutMs = config.timeoutMs;
    this.defaultsPath = config.defaultsPath;
    const encoded = Buffer.from(`${config.apiKey}:X`).toString("base64");
    this.authHeader = `Basic ${encoded}`;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const url = `${this.baseUrl}/api/v2${path}`;
    const response = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(this.timeoutMs),
      headers: {
        Authorization: this.authHeader,
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      throw new Error(`Freshservice API ${response.status} ${response.statusText}: ${errText.slice(0, 300)}`);
    }
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  private mapChange(raw: Record<string, unknown>, compact = false): ChangeSummary {
    const desc = stripHtml(raw.description_text ?? raw.description);
    const descriptionText = compact && desc.length > 300 ? `${desc.slice(0, 300)}...` : desc;
    const assetsRaw = Array.isArray(raw.associated_assets) ? raw.associated_assets : [];
    const pf = (raw.planning_fields ?? {}) as Record<string, Record<string, unknown>>;

    return {
      id: Number(raw.id ?? 0),
      subject: String(raw.subject ?? ""),
      status: Number(raw.status ?? 0),
      priority: Number(raw.priority ?? 0),
      impact: Number(raw.impact ?? 0),
      risk: Number(raw.risk ?? 0),
      changeType: Number(raw.change_type ?? 0),
      plannedStartDate: typeof raw.planned_start_date === "string" ? raw.planned_start_date : undefined,
      plannedEndDate: typeof raw.planned_end_date === "string" ? raw.planned_end_date : undefined,
      groupId: typeof raw.group_id === "number" ? raw.group_id : undefined,
      departmentId: typeof raw.department_id === "number" ? raw.department_id : undefined,
      descriptionText,
      planningFields: compact
        ? undefined
        : {
            reasonForChange: stripHtml(pf.reason_for_change?.description),
            changeImpact: stripHtml(pf.change_impact?.description),
            rolloutPlan: stripHtml(pf.rollout_plan?.description),
            backoutPlan: stripHtml(pf.backout_plan?.description),
          },
      associatedAssetIds: assetsRaw
        .map((a) => Number((a as Record<string, unknown>).display_id ?? (a as Record<string, unknown>).id ?? 0))
        .filter((n) => n > 0),
      customFields:
        raw.custom_fields && typeof raw.custom_fields === "object"
          ? (raw.custom_fields as Record<string, unknown>)
          : {},
    };
  }

  async listChangeFields(requiredOnly = false): Promise<ChangeFieldSchema[]> {
    const data = await this.request<{ change_fields?: Array<Record<string, unknown>> }>("/change_form_fields");
    const mapped = (data.change_fields ?? []).map((f) => ({
      name: String(f.name ?? ""),
      label: String(f.label ?? ""),
      fieldType: String(f.field_type ?? ""),
      required: Boolean(f.required_for_agents ?? f.required ?? false),
      choices: Array.isArray(f.choices)
        ? f.choices.slice(0, 20).map((c) => (typeof c === "string" ? c : String((c as Record<string, unknown>).value ?? "")))
        : undefined,
    }));
    return requiredOnly ? mapped.filter((f) => f.required) : mapped;
  }

  async searchAssets(query: string, limit: number): Promise<AssetSummary[]> {
    const perPage = Math.min(Math.max(limit, 1), 25);
    const qs = new URLSearchParams({ per_page: String(perPage) });
    if (query.trim()) {
      qs.set("query", `"name:'${query.trim().replace(/"/g, "")}'"`);
    }
    const data = await this.request<{ assets?: Array<Record<string, unknown>> }>(`/assets?${qs.toString()}`);
    return (data.assets ?? []).map((a) => ({
      id: Number(a.id ?? 0),
      displayId: typeof a.display_id === "number" ? a.display_id : undefined,
      name: String(a.name ?? ""),
      assetTypeId: typeof a.asset_type_id === "number" ? a.asset_type_id : undefined,
      impact: typeof a.impact === "number" ? a.impact : undefined,
    }));
  }

  async searchChanges(limit: number, filterQuery?: string): Promise<ChangeSummary[]> {
    const perPage = Math.min(Math.max(limit, 1), 20);
    const qs = new URLSearchParams({ per_page: String(perPage) });
    if (filterQuery?.trim()) {
      qs.set("query", `"${filterQuery.trim().replace(/"/g, "")}"`);
    }
    const data = await this.request<{ changes?: Array<Record<string, unknown>> }>(`/changes?${qs.toString()}`);
    return (data.changes ?? []).map((c) => this.mapChange(c, true));
  }

  async getChange(changeId: number): Promise<ChangeSummary> {
    const data = await this.request<{ change: Record<string, unknown> }>(`/changes/${changeId}`);
    return this.mapChange(data.change ?? {}, false);
  }

  async listChangeTasks(changeId: number): Promise<ChangeTaskSummary[]> {
    const data = await this.request<{ tasks?: Array<Record<string, unknown>> }>(`/changes/${changeId}/tasks`);
    return (data.tasks ?? []).map((t) => ({
      id: Number(t.id ?? 0),
      title: String(t.title ?? ""),
      status: Number(t.status ?? 0),
      dueDate: typeof t.due_date === "string" ? t.due_date : undefined,
      groupId: typeof t.group_id === "number" ? t.group_id : undefined,
      descriptionText: stripHtml(t.description),
    }));
  }

  async createChange(input: CreateChangeInput): Promise<{ id: number }> {
    const defaults = loadFreshserviceDefaults(this.defaultsPath);
    const payload = buildCreateChangePayload(input, defaults);
    const data = await this.request<{ change: { id: number } }>("/changes", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return { id: data.change.id };
  }

  async updateChange(changeId: number, input: UpdateChangeInput): Promise<void> {
    const payload: Record<string, unknown> = {};
    if (input.subject !== undefined) payload.subject = input.subject;
    if (input.description !== undefined) payload.description = input.description;
    if (input.plannedStartDate !== undefined) payload.planned_start_date = input.plannedStartDate;
    if (input.plannedEndDate !== undefined) payload.planned_end_date = input.plannedEndDate;
    if (input.status !== undefined) payload.status = input.status;
    if (input.risk !== undefined) payload.risk = input.risk;
    if (input.impact !== undefined) payload.impact = input.impact;
    if (input.customFields !== undefined) payload.custom_fields = input.customFields;

    await this.request(`/changes/${changeId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  }

  async createChangeTask(changeId: number, input: CreateChangeTaskInput): Promise<{ id: number }> {
    const payload: Record<string, unknown> = {
      title: input.title.trim(),
      description: input.description.trim(),
      status: input.status ?? 1,
    };
    if (input.dueDate) payload.due_date = input.dueDate;
    if (input.groupId !== undefined) payload.group_id = input.groupId;
    if (input.customFields) payload.custom_fields = input.customFields;

    const data = await this.request<{ task: { id: number } }>(`/changes/${changeId}/tasks`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return { id: data.task.id };
  }

  async updateChangeTask(changeId: number, taskId: number, input: UpdateChangeTaskInput): Promise<void> {
    const payload: Record<string, unknown> = {};
    if (input.title !== undefined) payload.title = input.title.trim();
    if (input.description !== undefined) payload.description = input.description.trim();
    if (input.dueDate !== undefined) payload.due_date = input.dueDate;
    if (input.groupId !== undefined) payload.group_id = input.groupId;
    if (input.status !== undefined) payload.status = input.status;
    if (input.customFields !== undefined) payload.custom_fields = input.customFields;

    await this.request(`/changes/${changeId}/tasks/${taskId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  }

  async addChangeNote(changeId: number, body: string, isPrivate: boolean): Promise<void> {
    await this.request(`/changes/${changeId}/notes`, {
      method: "POST",
      body: JSON.stringify({ body, private: isPrivate }),
    });
  }
}
