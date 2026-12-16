import { assertSafeHttpUrl, fetchJsonWithRetry, maskSensitiveText } from "@dev-context-mcps/shared";

export interface BrokerConfig {
  kafkaRestUrl?: string;
  kafkaBearerToken?: string;
  rabbitMgmtUrl?: string;
  rabbitUsername?: string;
  rabbitPassword?: string;
  timeoutMs: number;
}

export function assertSafeIdentifier(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed || !/^[A-Za-z0-9._:/-]+$/.test(trimmed) || trimmed.includes("..")) {
    throw new Error(`Invalid ${label} '${value}'.`);
  }
  return trimmed;
}

export class HttpMessagingBrokerClient {
  constructor(private readonly cfg: BrokerConfig) {}

  private rabbitHeaders(): Record<string, string> {
    if (!this.cfg.rabbitMgmtUrl) {
      throw new Error("RABBITMQ_MGMT_URL is not configured.");
    }
    const headers: Record<string, string> = { Accept: "application/json", "Content-Type": "application/json" };
    if (this.cfg.rabbitUsername && this.cfg.rabbitPassword) {
      headers.Authorization = `Basic ${Buffer.from(`${this.cfg.rabbitUsername}:${this.cfg.rabbitPassword}`).toString("base64")}`;
    }
    return headers;
  }

  private kafkaHeaders(): Record<string, string> {
    if (!this.cfg.kafkaRestUrl) {
      throw new Error("KAFKA_REST_URL is not configured.");
    }
    const headers: Record<string, string> = { Accept: "application/json" };
    if (this.cfg.kafkaBearerToken) {
      headers.Authorization = `Bearer ${this.cfg.kafkaBearerToken}`;
    }
    return headers;
  }

  async getKafkaConsumerLag(clusterId: string, groupId: string): Promise<unknown> {
    const safeCluster = assertSafeIdentifier(clusterId, "clusterId");
    const safeGroup = assertSafeIdentifier(groupId, "groupId");
    const headers = this.kafkaHeaders();
    const base = assertSafeHttpUrl(this.cfg.kafkaRestUrl!.replace(/\/+$/, ""));
    const url = `${base}/v3/clusters/${encodeURIComponent(safeCluster)}/consumer-groups/${encodeURIComponent(safeGroup)}/lags`;
    return fetchJsonWithRetry(url, { headers, timeoutMs: this.cfg.timeoutMs });
  }

  async listRabbitQueues(vhost = "/", nameFilter?: string): Promise<unknown> {
    const headers = this.rabbitHeaders();
    const base = assertSafeHttpUrl(this.cfg.rabbitMgmtUrl!.replace(/\/+$/, ""));
    const url = `${base}/api/queues/${encodeURIComponent(vhost)}`;
    const queues = (await fetchJsonWithRetry<Array<{ name?: string; messages?: number; messages_ready?: number; consumers?: number }>>(
      url,
      { headers, timeoutMs: this.cfg.timeoutMs },
    )) ?? [];
    const filtered = nameFilter
      ? queues.filter((q) => (q.name ?? "").toLowerCase().includes(nameFilter.toLowerCase()))
      : queues;
    return filtered.slice(0, 50).map((q) => ({
      name: q.name,
      messages: q.messages,
      messagesReady: q.messages_ready,
      consumers: q.consumers,
    }));
  }

  async peekRabbitDlqMessages(vhost: string, queueName: string, count = 5): Promise<unknown> {
    const safeQueue = assertSafeIdentifier(queueName, "queueName");
    const bounded = Math.min(Math.max(1, count), 20);
    const headers = this.rabbitHeaders();
    const base = assertSafeHttpUrl(this.cfg.rabbitMgmtUrl!.replace(/\/+$/, ""));
    const url = `${base}/api/queues/${encodeURIComponent(vhost)}/${encodeURIComponent(safeQueue)}/get`;
    const messages = await fetchJsonWithRetry<Array<{ payload?: string; properties?: Record<string, unknown>; redelivered?: boolean }>>(
      url,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          count: bounded,
          ackmode: "ack_requeue_true",
          encoding: "auto",
          truncate: 4000,
        }),
        timeoutMs: this.cfg.timeoutMs,
      },
    );

    return (messages ?? []).map((m) => ({
      redelivered: m.redelivered,
      properties: m.properties,
      payload: typeof m.payload === "string" ? maskSensitiveText(m.payload) : m.payload,
    }));
  }
}
