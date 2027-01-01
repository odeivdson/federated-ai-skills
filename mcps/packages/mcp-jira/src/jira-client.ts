import { fetchJsonWithRetry } from "@dev-context-mcps/shared";

export interface JiraIssueSummary {
  key: string;
  summary: string;
  issueType: string;
  status: string;
  labels: string[];
  parentKey?: string;
  descriptionText: string;
  rawDescription?: unknown;
  subtasks: Array<{ key: string; summary: string; status: string }>;
  recentComments: Array<{ author: string; created: string; bodyText: string }>;
}

export interface CreateIssueInput {
  projectKey: string;
  issueType: string;
  summary: string;
  description: string;
  parentKey?: string;
  labels?: string[];
}

export interface UpdateIssueInput {
  summary?: string;
  labels?: string[];
  transitionName?: string;
}

export interface XrayExecutionTestResult {
  testKey: string;
  status: "PASS" | "FAIL" | "TODO" | "EXECUTING";
  comment?: string;
}

export interface JiraClient {
  getApiVersion(): "2" | "3";
  getIssue(issueKey: string): Promise<JiraIssueSummary>;
  searchIssues(jql: string, maxResults: number): Promise<JiraIssueSummary[]>;
  createIssue(input: CreateIssueInput): Promise<{ key: string }>;
  updateIssue(issueKey: string, input: UpdateIssueInput): Promise<void>;
  linkIssues(inwardIssueKey: string, outwardIssueKey: string, linkTypeName: string): Promise<void>;
  addComment(issueKey: string, body: string): Promise<void>;
  updateDescription(issueKey: string, newDescription: string, rawExistingAdf?: unknown): Promise<void>;
  importXrayExecution(payload: Record<string, unknown>): Promise<unknown>;
}

export interface JiraConfig {
  baseUrl: string;
  authMode: "cloud" | "bearer";
  email?: string;
  apiToken: string;
  timeoutMs: number;
  xrayCloudBaseUrl?: string;
  xrayClientId?: string;
  xrayClientSecret?: string;
}

function parseInlineAdf(text: string): Array<Record<string, unknown>> {
  const nodes: Array<Record<string, unknown>> = [];
  const tokenRe = /(\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g;
  let lastIndex = 0;
  for (const match of text.matchAll(tokenRe)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      nodes.push({ type: "text", text: text.slice(lastIndex, idx) });
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push({ type: "text", text: token.slice(2, -2), marks: [{ type: "strong" }] });
    } else {
      const linkMatch = token.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
      if (linkMatch) {
        nodes.push({
          type: "text",
          text: linkMatch[1],
          marks: [{ type: "link", attrs: { href: linkMatch[2] } }],
        });
      }
    }
    lastIndex = idx + token.length;
  }
  if (lastIndex < text.length) {
    nodes.push({ type: "text", text: text.slice(lastIndex) });
  }
  return nodes.length > 0 ? nodes : [{ type: "text", text: "" }];
}

export function textToAdfDocument(text: string): Record<string, unknown> {
  const blocks = text
    .split(/\r?\n\r?\n/)
    .map((b) => b.trim())
    .filter(Boolean);

  const content = blocks.map((block) => {
    const codeMatch = block.match(/^```([A-Za-z0-9_-]*)\r?\n([\s\S]*?)\r?\n?```$/);
    if (codeMatch) {
      return {
        type: "codeBlock",
        ...(codeMatch[1] ? { attrs: { language: codeMatch[1] } } : {}),
        content: [{ type: "text", text: codeMatch[2] }],
      };
    }

    const lines = block.split(/\r?\n/).map((l) => l.trimEnd());
    const isBlockquote = lines.every((l) => /^>\s?/.test(l.trim()));
    if (isBlockquote) {
      const quoteText = lines.map((l) => l.trim().replace(/^>\s?/, "")).join("\n");
      return {
        type: "blockquote",
        content: [{ type: "paragraph", content: parseInlineAdf(quoteText) }],
      };
    }

    const isBulletList = lines.every((l) => /^[-*•]\s+/.test(l.trim()));
    if (isBulletList) {
      return {
        type: "bulletList",
        content: lines.map((l) => ({
          type: "listItem",
          content: [{ type: "paragraph", content: parseInlineAdf(l.trim().replace(/^[-*•]\s+/, "")) }],
        })),
      };
    }

    const isOrderedList = lines.every((l) => /^\d+\.\s+/.test(l.trim()));
    if (isOrderedList) {
      return {
        type: "orderedList",
        content: lines.map((l) => ({
          type: "listItem",
          content: [{ type: "paragraph", content: parseInlineAdf(l.trim().replace(/^\d+\.\s+/, "")) }],
        })),
      };
    }

    const headingMatch = lines.length === 1 && lines[0] !== undefined ? lines[0].match(/^(#{1,6})\s+(.+)$/) : null;
    if (headingMatch && headingMatch[1] !== undefined && headingMatch[2] !== undefined) {
      return {
        type: "heading",
        attrs: { level: headingMatch[1].length },
        content: parseInlineAdf(headingMatch[2]),
      };
    }

    return {
      type: "paragraph",
      content: parseInlineAdf(lines.join("\n")),
    };
  });

  return {
    type: "doc",
    version: 1,
    content: content.length > 0 ? content : [{ type: "paragraph", content: [{ type: "text", text: "" }] }],
  };
}

export function buildCreateIssuePayload(
  input: CreateIssueInput,
  apiVersion: "2" | "3",
): Record<string, unknown> {
  const descriptionField = apiVersion === "3" ? textToAdfDocument(input.description) : input.description;

  const fields: Record<string, unknown> = {
    project: { key: input.projectKey },
    issuetype: { name: input.issueType },
    summary: input.summary,
    description: descriptionField,
  };
  if (input.parentKey) {
    fields.parent = { key: input.parentKey };
  }
  if (input.labels && input.labels.length > 0) {
    fields.labels = input.labels;
  }
  return { fields };
}

export function buildXrayExecutionPayload(
  summary: string,
  testPlanKey: string | undefined,
  tests: XrayExecutionTestResult[],
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    info: {
      summary,
      ...(testPlanKey ? { testPlanKey } : {}),
    },
    tests: tests.map((t) => ({
      testKey: t.testKey,
      status: t.status,
      ...(t.comment ? { comment: t.comment } : {}),
    })),
  };
  return payload;
}

export function extractTextFromDescription(raw: unknown): string {
  if (!raw) return "";
  if (typeof raw === "string") return raw.trim();
  if (typeof raw === "object") {
    // Handle Atlassian Document Format (ADF) recursively
    const parts: string[] = [];
    const walk = (node: unknown): void => {
      if (!node || typeof node !== "object") return;
      const obj = node as Record<string, unknown>;
      if (typeof obj.text === "string") {
        parts.push(obj.text);
      }
      if (Array.isArray(obj.content)) {
        for (const child of obj.content) {
          walk(child);
        }
        if (obj.type === "paragraph" || obj.type === "listItem" || obj.type === "heading") {
          parts.push("\n");
        }
      }
    };
    walk(raw);
    return parts.join("").replace(/\n{3,}/g, "\n\n").trim();
  }
  return "";
}

export class HttpJiraClient implements JiraClient {
  private readonly baseUrl: string;
  private readonly apiVersion: "2" | "3";
  private readonly authHeader: string;
  private readonly timeoutMs: number;
  private readonly xrayCloudBaseUrl?: string;
  private readonly xrayClientId?: string;
  private readonly xrayClientSecret?: string;
  private xrayTokenCache?: { token: string; expiresAt: number };

  constructor(config: JiraConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    this.apiVersion = config.authMode === "cloud" ? "3" : "2";
    this.timeoutMs = config.timeoutMs;
    this.xrayCloudBaseUrl = config.xrayCloudBaseUrl?.replace(/\/+$/, "");
    this.xrayClientId = config.xrayClientId;
    this.xrayClientSecret = config.xrayClientSecret;

    if (config.authMode === "cloud") {
      if (!config.email) {
        throw new Error("JIRA_EMAIL is required when JIRA_AUTH_MODE=cloud.");
      }
      const encoded = Buffer.from(`${config.email}:${config.apiToken}`).toString("base64");
      this.authHeader = `Basic ${encoded}`;
    } else {
      this.authHeader = `Bearer ${config.apiToken}`;
    }
  }

  getApiVersion(): "2" | "3" {
    return this.apiVersion;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const url = `${this.baseUrl}/rest/api/${this.apiVersion}${path}`;
    return fetchJsonWithRetry<T>(url, {
      ...init,
      timeoutMs: this.timeoutMs,
      headers: {
        Authorization: this.authHeader,
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
    });
  }

  private mapIssue(raw: Record<string, unknown>, compact = false): JiraIssueSummary {
    const fields = (raw.fields ?? {}) as Record<string, unknown>;
    const issueTypeObj = (fields.issuetype ?? {}) as Record<string, unknown>;
    const statusObj = (fields.status ?? {}) as Record<string, unknown>;
    const parentObj = (fields.parent ?? {}) as Record<string, unknown>;
    const rawSubtasks = Array.isArray(fields.subtasks) ? fields.subtasks : [];
    const commentObj = (fields.comment ?? {}) as Record<string, unknown>;
    const rawComments = Array.isArray(commentObj.comments) ? commentObj.comments : [];
    const fullDescription = extractTextFromDescription(fields.description);
    const descriptionText =
      compact && fullDescription.length > 300
        ? `${fullDescription.slice(0, 300)}... [truncated; use jira_get_issue for full description]`
        : fullDescription;

    return {
      key: String(raw.key ?? ""),
      summary: String(fields.summary ?? ""),
      issueType: String(issueTypeObj.name ?? "Unknown"),
      status: String(statusObj.name ?? "Unknown"),
      labels: Array.isArray(fields.labels) ? fields.labels.map(String) : [],
      parentKey: typeof parentObj.key === "string" ? parentObj.key : undefined,
      descriptionText,
      ...(compact ? {} : { rawDescription: fields.description }),
      subtasks: compact
        ? []
        : rawSubtasks.map((st) => {
            const s = st as Record<string, unknown>;
            const sf = (s.fields ?? {}) as Record<string, unknown>;
            const ss = (sf.status ?? {}) as Record<string, unknown>;
            return {
              key: String(s.key ?? ""),
              summary: String(sf.summary ?? ""),
              status: String(ss.name ?? "Unknown"),
            };
          }),
      recentComments: compact
        ? []
        : rawComments.slice(-10).map((c) => {
            const cm = c as Record<string, unknown>;
            const authorObj = (cm.author ?? {}) as Record<string, unknown>;
            const bodyText = extractTextFromDescription(cm.body);
            return {
              author: String(authorObj.displayName ?? "Unknown"),
              created: String(cm.created ?? ""),
              bodyText: bodyText.length > 800 ? `${bodyText.slice(0, 800)}...` : bodyText,
            };
          }),
    };
  }

  async getIssue(issueKey: string): Promise<JiraIssueSummary> {
    const fields = "summary,issuetype,status,labels,parent,description,subtasks,comment";
    const raw = await this.request<Record<string, unknown>>(
      `/issue/${encodeURIComponent(issueKey)}?fields=${fields}`,
    );
    return this.mapIssue(raw);
  }

  async searchIssues(jql: string, maxResults: number): Promise<JiraIssueSummary[]> {
    const capped = Math.min(Math.max(maxResults, 1), 25);
    const params = new URLSearchParams({
      jql,
      maxResults: String(capped),
      fields: "summary,issuetype,status,labels,parent,description",
    });
    const path = this.apiVersion === "3" ? `/search/jql?${params.toString()}` : `/search?${params.toString()}`;
    const raw = await this.request<{ issues?: Array<Record<string, unknown>> }>(path);
    return (raw.issues ?? []).map((issue) => this.mapIssue(issue, true));
  }

  async createIssue(input: CreateIssueInput): Promise<{ key: string }> {
    const payload = buildCreateIssuePayload(input, this.apiVersion);
    const created = await this.request<{ key: string }>("/issue", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return { key: created.key };
  }

  async updateIssue(issueKey: string, input: UpdateIssueInput): Promise<void> {
    const fields: Record<string, unknown> = {};
    if (input.summary !== undefined) fields.summary = input.summary;
    if (input.labels !== undefined) fields.labels = input.labels;

    if (Object.keys(fields).length > 0) {
      await this.request(`/issue/${encodeURIComponent(issueKey)}`, {
        method: "PUT",
        body: JSON.stringify({ fields }),
      });
    }

    if (input.transitionName) {
      const transitionsRes = await this.request<{
        transitions?: Array<{ id: string; name: string }>;
      }>(`/issue/${encodeURIComponent(issueKey)}/transitions`);
      const target = (transitionsRes.transitions ?? []).find(
        (t) => t.name.toLowerCase() === input.transitionName!.toLowerCase(),
      );
      if (!target) {
        throw new Error(`Transition '${input.transitionName}' not available for ${issueKey}.`);
      }
      await this.request(`/issue/${encodeURIComponent(issueKey)}/transitions`, {
        method: "POST",
        body: JSON.stringify({ transition: { id: target.id } }),
      });
    }
  }

  async linkIssues(inwardIssueKey: string, outwardIssueKey: string, linkTypeName: string): Promise<void> {
    await this.request("/issueLink", {
      method: "POST",
      body: JSON.stringify({
        type: { name: linkTypeName },
        inwardIssue: { key: inwardIssueKey },
        outwardIssue: { key: outwardIssueKey },
      }),
    });
  }

  async importXrayExecution(payload: Record<string, unknown>): Promise<unknown> {
    if (this.xrayClientId && this.xrayClientSecret) {
      const xrayBase = this.xrayCloudBaseUrl || "https://xray.cloud.getxray.app";
      let token =
        this.xrayTokenCache && this.xrayTokenCache.expiresAt > Date.now() ? this.xrayTokenCache.token : undefined;
      if (!token) {
        token = await fetchJsonWithRetry<string>(`${xrayBase}/api/v2/authenticate`, {
          method: "POST",
          timeoutMs: this.timeoutMs,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ client_id: this.xrayClientId, client_secret: this.xrayClientSecret }),
        });
        this.xrayTokenCache = { token, expiresAt: Date.now() + 50 * 60 * 1000 };
      }
      return fetchJsonWithRetry<unknown>(`${xrayBase}/api/v2/import/execution`, {
        method: "POST",
        timeoutMs: this.timeoutMs,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
      });
    }

    // Jira Server / Data Center Xray REST endpoint
    return fetchJsonWithRetry<unknown>(`${this.baseUrl}/rest/raven/1.0/import/execution`, {
      method: "POST",
      timeoutMs: this.timeoutMs,
      headers: {
        Authorization: this.authHeader,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
  }

  async addComment(issueKey: string, body: string): Promise<void> {
    const payload =
      this.apiVersion === "3"
        ? { body: textToAdfDocument(body) }
        : { body };

    await this.request(`/issue/${encodeURIComponent(issueKey)}/comment`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async updateDescription(issueKey: string, newDescription: string, rawExistingAdf?: unknown): Promise<void> {
    const marker = "--- Technical Notes (AI-Assisted) ---";
    let body: unknown;
    if (
      this.apiVersion === "3" &&
      rawExistingAdf &&
      typeof rawExistingAdf === "object" &&
      Array.isArray((rawExistingAdf as { content?: unknown[] }).content) &&
      newDescription.includes(marker)
    ) {
      const existingContent = (rawExistingAdf as { content: Array<Record<string, unknown>> }).content;
      const markerIdx = existingContent.findIndex((node) => JSON.stringify(node).includes(marker));
      const preserved = markerIdx >= 0 ? existingContent.slice(0, markerIdx) : existingContent;
      const notesStart = newDescription.indexOf(marker);
      const notesAdf = textToAdfDocument(newDescription.slice(notesStart));
      body = {
        type: "doc",
        version: 1,
        content: [...preserved, ...((notesAdf.content as Array<Record<string, unknown>>) ?? [])],
      };
    } else {
      body = this.apiVersion === "3" ? textToAdfDocument(newDescription) : newDescription;
    }

    await this.request(`/issue/${encodeURIComponent(issueKey)}`, {
      method: "PUT",
      body: JSON.stringify({ fields: { description: body } }),
    });
  }
}
