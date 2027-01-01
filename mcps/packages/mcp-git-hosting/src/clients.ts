import { assertSafeHttpUrl, fetchJsonWithRetry, maskSensitiveText } from "@dev-context-mcps/shared";
import type { GitProvider } from "./git-local.js";

export type { GitProvider };

export interface GitHostingConfig {
  provider: GitProvider;
  apiUrl: string;
  token?: string;
  authHeader?: string;
  authMode?: "basic" | "bearer" | "extraheader";
  defaultRepo?: string;
  timeoutMs: number;
}

const ADO_API_VERSION = "7.1";

export function assertRepoIdentifier(repo: string, provider: GitProvider = "github"): string {
  const trimmed = repo.trim();
  if (!trimmed || trimmed.includes("..")) {
    throw new Error(`Invalid repository identifier '${repo}'.`);
  }
  if (provider === "azure-devops") {
    if (!/^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+){0,2}$/.test(trimmed)) {
      throw new Error(
        `Invalid Azure DevOps repository identifier '${repo}'. Expected 'repo', 'project/repo', or 'org/project/repo'.`,
      );
    }
    return trimmed;
  }
  if (!/^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)+$/.test(trimmed)) {
    throw new Error(`Invalid repository identifier '${repo}'. Expected 'owner/repo' or 'group/project'.`);
  }
  return trimmed;
}

export async function readBoundedTailText(resp: Response, maxBytes = 200_000): Promise<string> {
  if (!resp.body) {
    const text = await resp.text();
    return text.length > maxBytes ? text.slice(-maxBytes) : text;
  }
  const reader = resp.body.getReader();
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value || value.byteLength === 0) continue;
    const buf = Buffer.from(value);
    chunks.push(buf);
    totalBytes += buf.byteLength;
    while (totalBytes > maxBytes && chunks.length > 1) {
      const removed = chunks.shift()!;
      totalBytes -= removed.byteLength;
    }
  }
  const combined = Buffer.concat(chunks);
  const sliced = combined.byteLength > maxBytes ? combined.subarray(combined.byteLength - maxBytes) : combined;
  return sliced.toString("utf8");
}

function isJwtToken(token: string): boolean {
  return /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token);
}

export class HttpGitHostingClient {
  constructor(private readonly cfg: GitHostingConfig) {}

  get defaultRepo(): string | undefined {
    return this.cfg.defaultRepo;
  }

  private resolveRepo(repo?: string): string {
    const candidate = repo?.trim() || this.cfg.defaultRepo;
    if (!candidate) {
      throw new Error("Repository identifier is required (could not be inferred from local git).");
    }
    return assertRepoIdentifier(candidate, this.cfg.provider);
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": "dev-context-mcps/mcp-git-hosting",
    };
    if (this.cfg.authHeader) {
      headers.Authorization = this.cfg.authHeader;
      return headers;
    }
    if (!this.cfg.token) {
      throw new Error("GIT_TOKEN is not configured and no local git credentials were found.");
    }
    if (this.cfg.provider === "gitlab") {
      headers["PRIVATE-TOKEN"] = this.cfg.token;
    } else if (this.cfg.provider === "azure-devops") {
      const useBearer = this.cfg.authMode === "bearer" || (this.cfg.authMode !== "basic" && isJwtToken(this.cfg.token));
      headers.Authorization = useBearer
        ? `Bearer ${this.cfg.token}`
        : `Basic ${Buffer.from(`:${this.cfg.token}`).toString("base64")}`;
    } else {
      headers.Authorization = `Bearer ${this.cfg.token}`;
    }
    return headers;
  }

  private baseUrl(): string {
    return assertSafeHttpUrl(this.cfg.apiUrl.replace(/\/+$/, ""));
  }

  private azureEndpoints(safeRepo: string): { projectBase: string; repoApiBase: string } {
    const base = this.baseUrl();
    const parts = safeRepo.split("/");
    const repoName = encodeURIComponent(parts[parts.length - 1] ?? "");

    let projectBase = base;
    if (parts.length === 3 && parts[0] !== undefined && parts[1] !== undefined) {
      const origin = new URL(base).origin;
      projectBase = `${origin}/${encodeURIComponent(parts[0])}/${encodeURIComponent(parts[1])}`;
    } else if (parts.length === 2 && parts[0] !== undefined) {
      const project = encodeURIComponent(parts[0]);
      if (!base.toLowerCase().endsWith(`/${parts[0].toLowerCase()}`)) {
        projectBase = `${base}/${project}`;
      }
    }

    return {
      projectBase,
      repoApiBase: `${projectBase}/_apis/git/repositories/${repoName}`,
    };
  }

  async getPullRequest(repo: string | undefined, prNumber: number): Promise<unknown> {
    const safeRepo = this.resolveRepo(repo);
    const base = this.baseUrl();
    let url: string;
    if (this.cfg.provider === "azure-devops") {
      const { repoApiBase } = this.azureEndpoints(safeRepo);
      url = `${repoApiBase}/pullrequests/${prNumber}?api-version=${ADO_API_VERSION}`;
    } else if (this.cfg.provider === "gitlab") {
      url = `${base}/projects/${encodeURIComponent(safeRepo)}/merge_requests/${prNumber}`;
    } else {
      url = `${base}/repos/${safeRepo}/pulls/${prNumber}`;
    }
    return fetchJsonWithRetry(url, { headers: this.headers(), timeoutMs: this.cfg.timeoutMs });
  }

  async listPrFiles(repo: string | undefined, prNumber: number, perPage = 50): Promise<unknown> {
    const safeRepo = this.resolveRepo(repo);
    const bounded = Math.min(Math.max(1, perPage), 100);
    const base = this.baseUrl();
    if (this.cfg.provider === "azure-devops") {
      const { repoApiBase } = this.azureEndpoints(safeRepo);
      const iterationsResp = (await fetchJsonWithRetry(
        `${repoApiBase}/pullrequests/${prNumber}/iterations?api-version=${ADO_API_VERSION}`,
        { headers: this.headers(), timeoutMs: this.cfg.timeoutMs },
      )) as { value?: Array<{ id?: number }> };
      const iterations = Array.isArray(iterationsResp?.value) ? iterationsResp.value : [];
      const latestId = iterations.length > 0 ? (iterations[iterations.length - 1]?.id ?? 1) : 1;
      return fetchJsonWithRetry(
        `${repoApiBase}/pullrequests/${prNumber}/iterations/${latestId}/changes?$top=${bounded}&api-version=${ADO_API_VERSION}`,
        { headers: this.headers(), timeoutMs: this.cfg.timeoutMs },
      );
    }

    const url =
      this.cfg.provider === "gitlab"
        ? `${base}/projects/${encodeURIComponent(safeRepo)}/merge_requests/${prNumber}/changes`
        : `${base}/repos/${safeRepo}/pulls/${prNumber}/files?per_page=${bounded}`;
    return fetchJsonWithRetry(url, { headers: this.headers(), timeoutMs: this.cfg.timeoutMs });
  }

  async getPrComments(repo: string | undefined, prNumber: number, perPage = 50): Promise<unknown> {
    const safeRepo = this.resolveRepo(repo);
    const bounded = Math.min(Math.max(1, perPage), 100);
    const base = this.baseUrl();
    if (this.cfg.provider === "azure-devops") {
      const { repoApiBase } = this.azureEndpoints(safeRepo);
      const threads = (await fetchJsonWithRetry(
        `${repoApiBase}/pullrequests/${prNumber}/threads?api-version=${ADO_API_VERSION}`,
        { headers: this.headers(), timeoutMs: this.cfg.timeoutMs },
      )) as { value?: unknown[] };
      if (Array.isArray(threads?.value) && threads.value.length > bounded) {
        return { ...threads, value: threads.value.slice(0, bounded), truncated: true };
      }
      return threads;
    }

    const url =
      this.cfg.provider === "gitlab"
        ? `${base}/projects/${encodeURIComponent(safeRepo)}/merge_requests/${prNumber}/notes?per_page=${bounded}`
        : `${base}/repos/${safeRepo}/issues/${prNumber}/comments?per_page=${bounded}`;
    return fetchJsonWithRetry(url, { headers: this.headers(), timeoutMs: this.cfg.timeoutMs });
  }

  async getPipelineStatus(repo: string | undefined, ref: string): Promise<unknown> {
    const safeRepo = this.resolveRepo(repo);
    const safeRef = ref.trim();
    if (!safeRef || /[\s?#]/.test(safeRef)) {
      throw new Error("Invalid git ref.");
    }
    const base = this.baseUrl();
    if (this.cfg.provider === "azure-devops") {
      const { projectBase, repoApiBase } = this.azureEndpoints(safeRepo);
      if (/^\d+$/.test(safeRef)) {
        return fetchJsonWithRetry(
          `${repoApiBase}/pullrequests/${safeRef}/statuses?api-version=${ADO_API_VERSION}`,
          { headers: this.headers(), timeoutMs: this.cfg.timeoutMs },
        );
      }
      if (/^[0-9a-f]{7,40}$/i.test(safeRef)) {
        return fetchJsonWithRetry(
          `${repoApiBase}/commits/${encodeURIComponent(safeRef)}/statuses?api-version=${ADO_API_VERSION}`,
          { headers: this.headers(), timeoutMs: this.cfg.timeoutMs },
        );
      }
      const branchName = safeRef.startsWith("refs/") ? safeRef : `refs/heads/${safeRef}`;
      return fetchJsonWithRetry(
        `${projectBase}/_apis/build/builds?branchName=${encodeURIComponent(branchName)}&$top=10&api-version=${ADO_API_VERSION}`,
        { headers: this.headers(), timeoutMs: this.cfg.timeoutMs },
      );
    }

    const url =
      this.cfg.provider === "gitlab"
        ? `${base}/projects/${encodeURIComponent(safeRepo)}/pipelines?ref=${encodeURIComponent(safeRef)}&per_page=10`
        : `${base}/repos/${safeRepo}/commits/${encodeURIComponent(safeRef)}/check-runs?per_page=30`;
    return fetchJsonWithRetry(url, { headers: this.headers(), timeoutMs: this.cfg.timeoutMs });
  }

  async getJobLogTail(repo: string | undefined, jobId: number, tailLines = 120): Promise<{ jobId: number; tail: string }> {
    const safeRepo = this.resolveRepo(repo);
    const boundedLines = Math.min(Math.max(10, tailLines), 300);
    const base = this.baseUrl();
    let url: string;
    if (this.cfg.provider === "azure-devops") {
      const { projectBase } = this.azureEndpoints(safeRepo);
      const logsResp = (await fetchJsonWithRetry(
        `${projectBase}/_apis/build/builds/${jobId}/logs?api-version=${ADO_API_VERSION}`,
        { headers: this.headers(), timeoutMs: this.cfg.timeoutMs },
      )) as { value?: Array<{ id?: number }> };
      const logs = Array.isArray(logsResp?.value) ? logsResp.value : [];
      const targetLogId = logs.length > 0 ? logs[logs.length - 1]?.id : undefined;
      if (!targetLogId) {
        throw new Error(`No logs found for Azure DevOps build ${jobId}.`);
      }
      url = `${projectBase}/_apis/build/builds/${jobId}/logs/${targetLogId}?api-version=${ADO_API_VERSION}`;
    } else {
      url =
        this.cfg.provider === "gitlab"
          ? `${base}/projects/${encodeURIComponent(safeRepo)}/jobs/${jobId}/trace`
          : `${base}/repos/${safeRepo}/actions/jobs/${jobId}/logs`;
    }

    assertSafeHttpUrl(url);
    let currentUrl = url;
    let headers: Record<string, string> = { ...this.headers() };
    let resp: Response | undefined;
    for (let redirects = 0; redirects < 3; redirects++) {
      resp = await fetch(currentUrl, {
        headers,
        redirect: "manual",
        signal: AbortSignal.timeout(this.cfg.timeoutMs),
      });
      if (resp.status >= 300 && resp.status < 400) {
        const location = resp.headers.get("location");
        if (!location) break;
        const nextUrl = new URL(location, currentUrl).toString();
        assertSafeHttpUrl(nextUrl);
        if (new URL(nextUrl).origin !== new URL(currentUrl).origin) {
          delete headers.Authorization;
          delete headers.authorization;
          delete headers["PRIVATE-TOKEN"];
        }
        currentUrl = nextUrl;
        continue;
      }
      break;
    }
    if (!resp || !resp.ok) {
      throw new Error(`HTTP ${resp?.status ?? 0} ${resp?.statusText ?? "redirect limit"} fetching job logs.`);
    }
    const text = await readBoundedTailText(resp);
    const lines = text.split(/\r?\n/);
    const tail = maskSensitiveText(lines.slice(-boundedLines).join("\n"));
    return { jobId, tail };
  }
}
