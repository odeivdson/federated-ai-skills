import { assertSafeHttpUrl, fetchJsonWithRetry, maskSensitiveText } from "@dev-context-mcps/shared";

export type GitProvider = "github" | "gitlab";

export interface GitHostingConfig {
  provider: GitProvider;
  apiUrl: string;
  token?: string;
  timeoutMs: number;
}

export function assertRepoIdentifier(repo: string): string {
  const trimmed = repo.trim();
  if (!trimmed || !/^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)+$/.test(trimmed) || trimmed.includes("..")) {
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

export class HttpGitHostingClient {
  constructor(private readonly cfg: GitHostingConfig) {}

  private headers(): Record<string, string> {
    if (!this.cfg.token) {
      throw new Error("GIT_TOKEN is not configured.");
    }
    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": "dev-context-mcps/mcp-git-hosting",
    };
    if (this.cfg.provider === "gitlab") {
      headers["PRIVATE-TOKEN"] = this.cfg.token;
    } else {
      headers.Authorization = `Bearer ${this.cfg.token}`;
    }
    return headers;
  }

  private baseUrl(): string {
    return assertSafeHttpUrl(this.cfg.apiUrl.replace(/\/+$/, ""));
  }

  async getPullRequest(repo: string, prNumber: number): Promise<unknown> {
    const safeRepo = assertRepoIdentifier(repo);
    const base = this.baseUrl();
    const url =
      this.cfg.provider === "gitlab"
        ? `${base}/projects/${encodeURIComponent(safeRepo)}/merge_requests/${prNumber}`
        : `${base}/repos/${safeRepo}/pulls/${prNumber}`;
    return fetchJsonWithRetry(url, { headers: this.headers(), timeoutMs: this.cfg.timeoutMs });
  }

  async listPrFiles(repo: string, prNumber: number, perPage = 50): Promise<unknown> {
    const safeRepo = assertRepoIdentifier(repo);
    const bounded = Math.min(Math.max(1, perPage), 100);
    const base = this.baseUrl();
    const url =
      this.cfg.provider === "gitlab"
        ? `${base}/projects/${encodeURIComponent(safeRepo)}/merge_requests/${prNumber}/changes`
        : `${base}/repos/${safeRepo}/pulls/${prNumber}/files?per_page=${bounded}`;
    return fetchJsonWithRetry(url, { headers: this.headers(), timeoutMs: this.cfg.timeoutMs });
  }

  async getPrComments(repo: string, prNumber: number, perPage = 50): Promise<unknown> {
    const safeRepo = assertRepoIdentifier(repo);
    const bounded = Math.min(Math.max(1, perPage), 100);
    const base = this.baseUrl();
    const url =
      this.cfg.provider === "gitlab"
        ? `${base}/projects/${encodeURIComponent(safeRepo)}/merge_requests/${prNumber}/notes?per_page=${bounded}`
        : `${base}/repos/${safeRepo}/issues/${prNumber}/comments?per_page=${bounded}`;
    return fetchJsonWithRetry(url, { headers: this.headers(), timeoutMs: this.cfg.timeoutMs });
  }

  async getPipelineStatus(repo: string, ref: string): Promise<unknown> {
    const safeRepo = assertRepoIdentifier(repo);
    const safeRef = ref.trim();
    if (!safeRef || /[\s?#]/.test(safeRef)) {
      throw new Error("Invalid git ref.");
    }
    const base = this.baseUrl();
    const url =
      this.cfg.provider === "gitlab"
        ? `${base}/projects/${encodeURIComponent(safeRepo)}/pipelines?ref=${encodeURIComponent(safeRef)}&per_page=10`
        : `${base}/repos/${safeRepo}/commits/${encodeURIComponent(safeRef)}/check-runs?per_page=30`;
    return fetchJsonWithRetry(url, { headers: this.headers(), timeoutMs: this.cfg.timeoutMs });
  }

  async getJobLogTail(repo: string, jobId: number, tailLines = 120): Promise<{ jobId: number; tail: string }> {
    const safeRepo = assertRepoIdentifier(repo);
    const boundedLines = Math.min(Math.max(10, tailLines), 300);
    const base = this.baseUrl();
    const url =
      this.cfg.provider === "gitlab"
        ? `${base}/projects/${encodeURIComponent(safeRepo)}/jobs/${jobId}/trace`
        : `${base}/repos/${safeRepo}/actions/jobs/${jobId}/logs`;
    assertSafeHttpUrl(url);
    const resp = await fetch(url, {
      headers: this.headers(),
      signal: AbortSignal.timeout(this.cfg.timeoutMs),
    });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} ${resp.statusText} fetching job logs.`);
    }
    const text = await readBoundedTailText(resp);
    const lines = text.split(/\r?\n/);
    const tail = maskSensitiveText(lines.slice(-boundedLines).join("\n"));
    return { jobId, tail };
  }
}
