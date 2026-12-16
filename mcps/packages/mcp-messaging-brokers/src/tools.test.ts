import assert from "node:assert/strict";
import test from "node:test";
import { assertSafeIdentifier, HttpMessagingBrokerClient } from "./clients.js";

test("assertSafeIdentifier blocks traversal and invalid characters", () => {
  assert.equal(assertSafeIdentifier("orders.dlq", "queueName"), "orders.dlq");
  assert.throws(() => assertSafeIdentifier("../admin", "queueName"), /Invalid queueName/);
  assert.throws(() => assertSafeIdentifier("queue name with spaces", "queueName"), /Invalid queueName/);
});

test("HttpMessagingBrokerClient fails gracefully when env vars are missing", async () => {
  const client = new HttpMessagingBrokerClient({ timeoutMs: 5000 });
  await assert.rejects(() => client.getKafkaConsumerLag("lkc-1", "orders-cg"), /KAFKA_REST_URL is not configured/);
  await assert.rejects(() => client.listRabbitQueues("/"), /RABBITMQ_MGMT_URL is not configured/);
  await assert.rejects(() => client.peekRabbitDlqMessages("/", "orders.dlq", 5), /RABBITMQ_MGMT_URL is not configured/);
});
