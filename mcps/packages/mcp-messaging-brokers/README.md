# `@dev-context-mcps/mcp-messaging-brokers`

Read-only MCP server for inspecting Kafka consumer group lag (via REST Proxy) and RabbitMQ queues/DLQs (via Management HTTP API) with automatic PII masking.

## Environment Variables

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `KAFKA_REST_URL` | No | — | Kafka REST Proxy base URL |
| `KAFKA_REST_TOKEN` | No | — | Optional Bearer token for Kafka REST Proxy |
| `RABBITMQ_MGMT_URL` | No | — | RabbitMQ Management API base URL |
| `RABBITMQ_USERNAME` | No | — | Optional Basic auth username |
| `RABBITMQ_PASSWORD` | No | — | Optional Basic auth password |
| `BROKER_TIMEOUT_MS` | No | `10000` | Request timeout in milliseconds |

## Tools

- `broker_get_kafka_consumer_lag` — Read consumer group lag metrics for a cluster/group.
- `broker_list_rabbit_queues` — List up to 50 queues in a vhost with optional substring filter.
- `broker_peek_rabbit_dlq` — Non-destructive peek (`ack_requeue_true`) of up to 20 DLQ messages with `maskSensitiveText`.
