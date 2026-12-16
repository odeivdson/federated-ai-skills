import { assertSafeHttpUrl, fetchJsonWithRetry } from "@dev-context-mcps/shared";

export interface ConfluenceConfig {
  baseUrl?: string;
  email?: string;
  apiToken?: string;
  timeoutMs: number;
}

export function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export class HttpConfluenceClient {
  constructor(private readonly cfg: ConfluenceConfig) {}

  private headers(): Record<string, string> {
    if (!this.cfg.baseUrl) {
      throw new Error("CONFLUENCE_BASE_URL is not configured.");
    }
    if (!this.cfg.apiToken) {
      throw new Error("CONFLUENCE_API_TOKEN is not configured.");
    }
    const auth = this.cfg.email
      ? `Basic ${Buffer.from(`${this.cfg.email}:${this.cfg.apiToken}`).toString("base64")}`
      : `Bearer ${this.cfg.apiToken}`;
    return {
      Accept: "application/json",
      Authorization: auth,
    };
  }

  private apiRoot(): string {
    if (!this.cfg.baseUrl) {
      throw new Error("CONFLUENCE_BASE_URL is not configured.");
    }
    return assertSafeHttpUrl(this.cfg.baseUrl.replace(/\/+$/, ""));
  }

  async searchPages(cql: string, limit = 10): Promise<unknown> {
    const bounded = Math.min(Math.max(1, limit), 25);
    const root = this.apiRoot();
    const url = `${root}/wiki/rest/api/content/search?cql=${encodeURIComponent(cql)}&limit=${bounded}`;
    return fetchJsonWithRetry(url, { headers: this.headers(), timeoutMs: this.cfg.timeoutMs });
  }

  async getPage(pageId: string): Promise<unknown> {
    if (!/^\d+$/.test(pageId.trim())) {
      throw new Error(`Invalid Confluence pageId '${pageId}'. Expected numeric ID.`);
    }
    const root = this.apiRoot();
    const url = `${root}/wiki/rest/api/content/${pageId.trim()}?expand=body.storage,version,space`;
    const raw = await fetchJsonWithRetry<{
      id?: string;
      title?: string;
      space?: { key?: string; name?: string };
      version?: { number?: number; when?: string };
      body?: { storage?: { value?: string } };
    }>(url, { headers: this.headers(), timeoutMs: this.cfg.timeoutMs });

    return {
      id: raw.id,
      title: raw.title,
      space: raw.space?.key,
      version: raw.version?.number,
      updatedAt: raw.version?.when,
      contentText: stripHtmlToText(raw.body?.storage?.value ?? ""),
    };
  }
}
