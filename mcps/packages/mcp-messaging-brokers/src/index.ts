#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadDotEnvIfPresent, logError, logInfo, optionalInt, registerGracefulShutdown } from "@dev-context-mcps/shared";
import { HttpMessagingBrokerClient } from "./clients.js";
import { registerMessagingBrokerTools } from "./tools.js";

async function main(): Promise<void> {
  loadDotEnvIfPresent();
  const client = new HttpMessagingBrokerClient({
    kafkaRestUrl: process.env.KAFKA_REST_URL?.trim(),
    kafkaBearerToken: process.env.KAFKA_REST_TOKEN?.trim(),
    rabbitMgmtUrl: process.env.RABBITMQ_MGMT_URL?.trim(),
    rabbitUsername: process.env.RABBITMQ_USERNAME?.trim(),
    rabbitPassword: process.env.RABBITMQ_PASSWORD?.trim(),
    timeoutMs: optionalInt("BROKER_TIMEOUT_MS", 10000),
  });

  const server = new McpServer({
    name: "mcp-messaging-brokers",
    version: "0.1.0",
  });

  registerMessagingBrokerTools(server, client);

  const transport = new StdioServerTransport();
  await server.connect(transport);
  registerGracefulShutdown("mcp-messaging-brokers", () => server.close());
  logInfo("mcp-messaging-brokers", "Messaging Brokers MCP server connected over stdio", {
    hasKafkaRest: Boolean(process.env.KAFKA_REST_URL),
    hasRabbitMgmt: Boolean(process.env.RABBITMQ_MGMT_URL),
  });
}

main().catch((err) => {
  logError("mcp-messaging-brokers", "Fatal startup error", err);
  process.exit(1);
});
