import { fetchJsonWithRetry, maskSensitiveText } from "@dev-context-mcps/shared";

export interface LogEntrySummary {
  timestamp: string;
  level?: string;
  service?: string;
  correlationId?: string;
  message: string;
}

export interface GrafanaDashboardSummary {
  uid: string;
  title: string;
  url: string;
  folderTitle?: string;
}

export interface DynatraceProblemSummary {
  problemId: string;
  displayId: string;
  title: string;
  status: string;
  severityLevel: string;
  impactLevel: string;
  startTime: number;
}

export interface ObservabilityClient {
  searchLogs(params: { index: string; query: string; lastMinutes: number; size: number }): Promise<LogEntrySummary[]>;
  listGrafanaDashboards(query: string, limit: number): Promise<GrafanaDashboardSummary[]>;
  getGrafanaAlerts(): Promise<unknown[]>;
  getDynatraceProblems(from: string, status: string): Promise<DynatraceProblemSummary[]>;
  queryDynatraceMetrics(metricSelector: string, from: string): Promise<unknown>;
}

export interface ObservabilityConfig {
  esUrl?: string;
  esApiKey?: string;
  esUsername?: string;
  esPassword?: string;
  grafanaUrl?: string;
  grafanaToken?: string;
  dynatraceUrl?: string;
  dynatraceToken?: string;
  timeoutMs: number;
}

export function buildElasticsearchQuery(query: string, lastMinutes: number, size: number): Record<string, unknown> {
  const cappedSize = Math.min(Math.max(size, 1), 50);
  const cappedMinutes = Math.min(Math.max(lastMinutes, 1), 1440);
  return {
    size: cappedSize,
    sort: [{ "@timestamp": { order: "desc" } }],
    query: {
      bool: {
        must: [{ query_string: { query: query.trim() || "*" } }],
        filter: [{ range: { "@timestamp": { gte: `now-${cappedMinutes}m` } } }],
      },
    },
  };
}

export class HttpObservabilityClient implements ObservabilityClient {
  constructor(private readonly config: ObservabilityConfig) {}

  private async fetchJson<T>(url: string, init: RequestInit = {}): Promise<T> {
    return fetchJsonWithRetry<T>(url, {
      ...init,
      timeoutMs: this.config.timeoutMs,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
    });
  }

  private assertAllowedEsIndex(rawIndex: string): string {
    const trimmed = rawIndex.trim();
    if (!trimmed || trimmed === "*" || trimmed.toLowerCase() === "_all") {
      throw new Error(`Forbidden Elasticsearch index pattern: '${rawIndex}'.`);
    }
    if (trimmed.includes("/") || trimmed.includes("..")) {
      throw new Error(`Invalid Elasticsearch index path: '${rawIndex}'.`);
    }
    const parts = trimmed.split(",").map((p) => p.trim()).filter(Boolean);
    const allowedPrefixes = (process.env.ES_ALLOWED_INDEX_PREFIXES ?? "")
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);

    for (const part of parts) {
      if (part === "*" || part.toLowerCase() === "_all" || part.startsWith(".")) {
        throw new Error(`Forbidden Elasticsearch index or system index: '${part}'.`);
      }
      if (allowedPrefixes.length > 0 && !allowedPrefixes.some((prefix) => part.startsWith(prefix))) {
        throw new Error(`Elasticsearch index '${part}' is outside ES_ALLOWED_INDEX_PREFIXES.`);
      }
    }
    return trimmed;
  }

  async searchLogs(params: { index: string; query: string; lastMinutes: number; size: number }): Promise<LogEntrySummary[]> {
    if (!this.config.esUrl) {
      throw new Error("ES_URL is not configured.");
    }
    const safeIndex = this.assertAllowedEsIndex(params.index);
    const headers: Record<string, string> = {};
    if (this.config.esApiKey) {
      headers.Authorization = `ApiKey ${this.config.esApiKey}`;
    } else if (this.config.esUsername && this.config.esPassword) {
      headers.Authorization = `Basic ${Buffer.from(`${this.config.esUsername}:${this.config.esPassword}`).toString("base64")}`;
    }

    const baseUrl = this.config.esUrl.replace(/\/+$/, "");
    const payload = buildElasticsearchQuery(params.query, params.lastMinutes, params.size);
    const data = await this.fetchJson<{ hits?: { hits?: Array<{ _source?: Record<string, unknown> }> } }>(
      `${baseUrl}/${encodeURIComponent(safeIndex)}/_search`,
      { method: "POST", headers, body: JSON.stringify(payload) },
    );

    return (data.hits?.hits ?? []).map((h) => {
      const src = h._source ?? {};
      return {
        timestamp: String(src["@timestamp"] ?? src.timestamp ?? ""),
        level: src.level ? String(src.level) : undefined,
        service: src.service ? String(src.service) : undefined,
        correlationId: src.correlationId ? String(src.correlationId) : undefined,
        message: maskSensitiveText(String(src.message ?? JSON.stringify(src).slice(0, 300))),
      };
    });
  }

  async listGrafanaDashboards(query: string, limit: number): Promise<GrafanaDashboardSummary[]> {
    if (!this.config.grafanaUrl || !this.config.grafanaToken) {
      throw new Error("GRAFANA_URL and GRAFANA_API_TOKEN are required.");
    }
    const baseUrl = this.config.grafanaUrl.replace(/\/+$/, "");
    const qs = new URLSearchParams({ type: "dash-db", query, limit: String(Math.min(Math.max(limit, 1), 25)) });
    const items = await this.fetchJson<Array<Record<string, unknown>>>(`${baseUrl}/api/search?${qs.toString()}`, {
      headers: { Authorization: `Bearer ${this.config.grafanaToken}` },
    });

    return items.map((d) => ({
      uid: String(d.uid ?? ""),
      title: String(d.title ?? ""),
      url: String(d.url ?? ""),
      folderTitle: d.folderTitle ? String(d.folderTitle) : undefined,
    }));
  }

  async getGrafanaAlerts(): Promise<unknown[]> {
    if (!this.config.grafanaUrl || !this.config.grafanaToken) {
      throw new Error("GRAFANA_URL and GRAFANA_API_TOKEN are required.");
    }
    const baseUrl = this.config.grafanaUrl.replace(/\/+$/, "");
    const raw = await this.fetchJson<Array<Record<string, unknown>>>(
      `${baseUrl}/api/alertmanager/grafana/api/v2/alerts?active=true`,
      { headers: { Authorization: `Bearer ${this.config.grafanaToken}` } },
    );
    return (raw ?? []).slice(0, 25).map((a) => {
      const labels = (a.labels ?? {}) as Record<string, unknown>;
      const annotations = (a.annotations ?? {}) as Record<string, unknown>;
      const status = (a.status ?? {}) as Record<string, unknown>;
      return {
        alertname: String(labels.alertname ?? annotations.summary ?? "Unknown"),
        severity: labels.severity ? String(labels.severity) : undefined,
        state: String(status.state ?? "active"),
        startsAt: a.startsAt ? String(a.startsAt) : undefined,
        summary: String(annotations.summary ?? annotations.description ?? "").slice(0, 300),
      };
    });
  }

  private assertValidDynatraceFrom(from: string): string {
    const trimmed = from.trim();
    const isRelative = /^now-\d+[mhdw]$/.test(trimmed);
    const isIso = /^\d{4}-\d{2}-\d{2}(?:T[\d:.+-Z]+)?$/.test(trimmed) && !Number.isNaN(Date.parse(trimmed));
    if (!isRelative && !isIso) {
      throw new Error(`Invalid Dynatrace 'from' timeframe '${from}'. Expected 'now-<N><m|h|d|w>' or ISO-8601.`);
    }
    return trimmed;
  }

  private assertValidMetricSelector(metricSelector: string): string {
    const trimmed = metricSelector.trim();
    if (!trimmed || trimmed.length > 500 || /[\r\n;]/.test(trimmed)) {
      throw new Error("Invalid Dynatrace metricSelector.");
    }
    return trimmed;
  }

  async getDynatraceProblems(from: string, status: string): Promise<DynatraceProblemSummary[]> {
    if (!this.config.dynatraceUrl || !this.config.dynatraceToken) {
      throw new Error("DYNATRACE_URL and DYNATRACE_API_TOKEN are required.");
    }
    const safeFrom = this.assertValidDynatraceFrom(from);
    const baseUrl = this.config.dynatraceUrl.replace(/\/+$/, "");
    const qs = new URLSearchParams({ from: safeFrom, problemSelector: `status("${status}")`, pageSize: "25" });
    const data = await this.fetchJson<{ problems?: Array<Record<string, unknown>> }>(
      `${baseUrl}/api/v2/problems?${qs.toString()}`,
      { headers: { Authorization: `Api-Token ${this.config.dynatraceToken}` } },
    );

    return (data.problems ?? []).map((p) => ({
      problemId: String(p.problemId ?? ""),
      displayId: String(p.displayId ?? ""),
      title: String(p.title ?? ""),
      status: String(p.status ?? ""),
      severityLevel: String(p.severityLevel ?? ""),
      impactLevel: String(p.impactLevel ?? ""),
      startTime: Number(p.startTime ?? 0),
    }));
  }

  async queryDynatraceMetrics(metricSelector: string, from: string): Promise<unknown> {
    if (!this.config.dynatraceUrl || !this.config.dynatraceToken) {
      throw new Error("DYNATRACE_URL and DYNATRACE_API_TOKEN are required.");
    }
    const safeSelector = this.assertValidMetricSelector(metricSelector);
    const safeFrom = this.assertValidDynatraceFrom(from);
    const baseUrl = this.config.dynatraceUrl.replace(/\/+$/, "");
    const qs = new URLSearchParams({ metricSelector: safeSelector, from: safeFrom });
    const raw = await this.fetchJson<{
      result?: Array<{
        metricId?: string;
        data?: Array<{ dimensionMap?: Record<string, string>; timestamps?: number[]; values?: unknown[] }>;
      }>;
    }>(`${baseUrl}/api/v2/metrics/query?${qs.toString()}`, {
      headers: { Authorization: `Api-Token ${this.config.dynatraceToken}` },
    });
    return {
      result: (raw.result ?? []).slice(0, 10).map((r) => ({
        metricId: r.metricId,
        series: (r.data ?? []).slice(0, 10).map((s) => ({
          dimensionMap: s.dimensionMap,
          pointCount: s.values?.length ?? 0,
          recentTimestamps: (s.timestamps ?? []).slice(-10),
          recentValues: (s.values ?? []).slice(-10),
        })),
      })),
    };
  }
}
