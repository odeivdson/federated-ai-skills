import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { toToolErrorResult, toToolTextResult } from "@dev-context-mcps/shared";
import { z } from "zod";
import { HttpMessagingBrokerClient } from "./clients.js";

export function registerMessagingBrokerTools(server: McpServer, client: HttpMessagingBrokerClient): void {
  server.tool(
    "broker_get_kafka_consumer_lag",
    "Read consumer group lag per partition via Kafka REST Proxy (read-only).",
    {
      clusterId: z.string().min(1),
      groupId: z.string().min(1),
    },
    async ({ clusterId, groupId }) => {
      try {
        return toToolTextResult(await client.getKafkaConsumerLag(clusterId, groupId));
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "broker_list_rabbit_queues",
    "List RabbitMQ queues (including DLQs) with message depth and consumer counts (read-only).",
    {
      vhost: z.string().default("/"),
      nameFilter: z.string().optional(),
    },
    async ({ vhost, nameFilter }) => {
      try {
        return toToolTextResult(await client.listRabbitQueues(vhost, nameFilter));
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.tool(
    "broker_peek_rabbit_dlq",
    "Safely peek bounded messages from a RabbitMQ queue/DLQ with ack_requeue_true and PII masking.",
    {
      vhost: z.string().default("/"),
      queueName: z.string().min(1),
      count: z.number().int().min(1).max(20).default(5),
    },
    async ({ vhost, queueName, count }) => {
      try {
        return toToolTextResult(await client.peekRabbitDlqMessages(vhost, queueName, count));
      } catch (err) {
        return toToolErrorResult(err instanceof Error ? err.message : String(err));
      }
    },
  );
}
