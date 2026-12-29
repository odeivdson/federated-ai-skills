import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatServiceFlowSummary, traceServiceFlow } from "./trace-service-flow.mjs";

function writeFile(root, relPath, content) {
  const full = join(root, relPath);
  mkdirSync(join(full, ".."), { recursive: true });
  writeFileSync(full, content, "utf8");
}

describe("trace-service-flow", () => {
  it("maps HTTP, Kafka, RabbitMQ, batch jobs, cycles, and mixed .NET TFMs across NestJS + .NET 8 + .NET 10 repos", () => {
    const root = mkdtempSync(join(tmpdir(), "svc-flow-"));
    try {
      const bff = join(root, "orders-bff");
      const apiNet8 = join(root, "pricing-api");
      const apiNet10 = join(root, "billing-api");
      const worker = join(root, "settlement-worker");

      // 1. NestJS BFF
      writeFile(
        bff,
        "package.json",
        JSON.stringify({ dependencies: { "@nestjs/core": "^11.0.0", "@nestjs/schedule": "^5.0.0", kafkajs: "^2.2.4" } }),
      );
      writeFile(
        bff,
        "src/orders.controller.ts",
        `
        @Controller('orders')
        export class OrdersController {
          @Get(':id')
          async getOrder() {
            await this.httpService.get('https://pricing-api/api/pricing/calc');
            await this.httpService.post('https://billing-api/v2/invoices');
            await this.httpService.get(process.env.UNKNOWN_GATEWAY_URL);
            this.kafkaClient.emit('order.created', {});
          }
          @Cron('0 * * * *')
          syncPending() {}
        }
        `,
      );

      // 2. .NET 8 API (Controller + Refit calling .NET 10 + RabbitMQ producer + BackgroundService)
      writeFile(
        apiNet8,
        "PricingApi.csproj",
        `<Project><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup><ItemGroup><PackageReference Include="RabbitMQ.Client" Version="6.8.1" /></ItemGroup></Project>`,
      );
      writeFile(
        apiNet8,
        "Controllers/PricingController.cs",
        `
        [Route("api/[controller]")]
        public class PricingController {
          [HttpGet("calc")]
          public IActionResult Calc() => Ok();
        }
        public interface IBillingClient {
          [Post("/v2/invoices")]
          Task CreateInvoiceAsync();
        }
        `,
      );
      writeFile(
        apiNet8,
        "Workers/ReconcileJob.cs",
        `
        public class ReconcileJob : BackgroundService {
          void Run() {
            channel.BasicPublish(exchange: "billing", routingKey: "settled", null, body);
          }
        }
        `,
      );

      // 3. .NET 10 API (Minimal API + HttpClient cycle back to pricing-api + orphan Kafka producer)
      writeFile(
        apiNet10,
        "BillingApi.csproj",
        `<Project><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup><ItemGroup><PackageReference Include="Confluent.Kafka" Version="2.6.0" /></ItemGroup></Project>`,
      );
      writeFile(
        apiNet10,
        "Program.cs",
        `
        app.MapPost("/v2/invoices", async (HttpClient pricingClient) => {
          await pricingClient.GetAsync("https://pricing-api/api/pricing/calc");
          await producer.ProduceAsync("invoice.audit", msg);
        });
        `,
      );

      // 4. Worker consuming Kafka + RabbitMQ
      writeFile(
        worker,
        "package.json",
        JSON.stringify({ dependencies: { kafkajs: "^2.2.4", amqplib: "^0.10.4" } }),
      );
      writeFile(
        worker,
        "src/consumer.ts",
        `
        await consumer.subscribe({ topic: 'order.created' });
        await channel.consume('billing:settled', (msg) => {});
        `,
      );

      const report = traceServiceFlow([bff, apiNet8, apiNet10, worker], { entry: "orders-bff" });
      assert.equal(report.services.length, 4);

      const bffSvc = report.services.find((s) => s.name === "orders-bff");
      assert.ok(bffSvc.stacks.includes("NestJS"));
      assert.equal(bffSvc.endpoints.length, 1);
      assert.equal(bffSvc.endpoints[0].path, "/orders/:id");
      assert.equal(bffSvc.outboundHttp.length, 3);
      assert.equal(bffSvc.jobs.length, 1);

      const net8Svc = report.services.find((s) => s.name === "pricing-api");
      assert.deepEqual(net8Svc.targetFrameworks, ["net8.0"]);
      assert.equal(net8Svc.endpoints[0].path, "/api/pricing/calc");
      assert.equal(net8Svc.outboundHttp[0].kind, "Refit");
      assert.equal(net8Svc.jobs[0].kind, "BackgroundService");

      const net10Svc = report.services.find((s) => s.name === "billing-api");
      assert.deepEqual(net10Svc.targetFrameworks, ["net10.0"]);
      assert.equal(net10Svc.endpoints[0].framework, "Minimal API");

      // Cross-service HTTP + Kafka + RabbitMQ edges
      assert.ok(report.edges.some((e) => e.kind === "http" && e.from === "orders-bff" && e.to === "pricing-api"));
      assert.ok(report.edges.some((e) => e.kind === "http" && e.from === "orders-bff" && e.to === "billing-api"));
      assert.ok(report.edges.some((e) => e.kind === "http" && e.from === "pricing-api" && e.to === "billing-api"));
      assert.ok(report.edges.some((e) => e.kind === "http" && e.from === "billing-api" && e.to === "pricing-api"));
      assert.ok(report.edges.some((e) => e.kind === "kafka" && e.from === "orders-bff" && e.to === "settlement-worker"));
      assert.ok(report.edges.some((e) => e.kind === "rabbitmq" && e.from === "pricing-api" && e.to === "settlement-worker"));

      // Cycle pricing-api <-> billing-api
      assert.ok(report.cycles.some((c) => c.includes("pricing-api") && c.includes("billing-api")));
      // Orphan Kafka producer invoice.audit
      assert.ok(report.orphanChannels.some((ch) => ch.channel === "invoice.audit" && ch.role === "producer-only"));
      // Unresolved env-based URL
      assert.ok(report.unresolvedHttp.some((u) => u.target.includes("UNKNOWN_GATEWAY_URL")));

      const md = formatServiceFlowSummary(report);
      assert.match(md, /# Multi-Service Flow Summary \(4 repos\)/);
      assert.match(md, /Mixed \.NET TargetFrameworks detected \(net10\.0, net8\.0\)/);
      assert.match(md, /High outbound HTTP fan-out in orders-bff \(3\)/);
      assert.match(md, /## Cycles \/ Ping-Pong \(1\)/);
      assert.match(md, /## Orphan Messaging Channels \(1\)/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("handles MapGroup prefixes, configUrls, template literals, MassTransit, eventEmitter exclusion, resilience/headers, and --detail", () => {
    const root = mkdtempSync(join(tmpdir(), "svc-flow-adv-"));
    try {
      const bff = join(root, "portal-bff");
      const api = join(root, "invoice-api");
      const worker = join(root, "audit-worker");

      writeFile(
        bff,
        "package.json",
        JSON.stringify({ dependencies: { "@nestjs/core": "^11.0.0" } }),
      );
      writeFile(
        bff,
        "src/portal.controller.ts",
        `
        @Controller('first')
        export class FirstController {
          @Get('a')
          async callA() {
            this.eventEmitter.emit('local.only', {});
            await this.httpService.get(\`\${this.invoiceUrl}/v2/invoices/list\`);
          }
        }
        @Controller('second')
        export class SecondController {
          @Post('b')
          b() {}
        }
        `,
      );

      writeFile(
        api,
        "InvoiceApi.csproj",
        `<Project><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup><ItemGroup><PackageReference Include="MassTransit" Version="8.2.0" /></ItemGroup></Project>`,
      );
      writeFile(
        api,
        "appsettings.json",
        JSON.stringify({ Services: { PortalBff: { BaseUrl: "https://portal-bff.example" } } }),
      );
      writeFile(
        api,
        "Program.cs",
        `
        builder.Services.AddHttpClient("portal").AddStandardResilienceHandler();
        var v2 = app.MapGroup("/v2");
        var inv = v2.MapGroup("/invoices");
        inv.MapGet("/list", async (IPublishEndpoint pub) => {
          await pub.Publish(new InvoiceListed());
        });
        // Relative call resolved via appsettings configUrls + x-correlation-id header signal
        app.MapPost("/sync", async (HttpClient client) => {
          client.DefaultRequestHeaders.Add("x-correlation-id", "abc");
          await client.GetAsync("/first/a");
        });
        `,
      );

      writeFile(
        worker,
        "AuditWorker.csproj",
        `<Project><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup><ItemGroup><PackageReference Include="MassTransit" Version="8.2.0" /></ItemGroup></Project>`,
      );
      writeFile(
        worker,
        "Consumers/InvoiceListedConsumer.cs",
        `public class InvoiceListedConsumer : IConsumer<InvoiceListed> {}`,
      );

      const report = traceServiceFlow([bff, api, worker], { entry: "portal-bff" });

      const bffSvc = report.services.find((s) => s.name === "portal-bff");
      assert.equal(bffSvc.endpoints.length, 2);
      assert.equal(bffSvc.messaging.length, 0, "eventEmitter.emit must not be flagged as Kafka");

      const apiSvc = report.services.find((s) => s.name === "invoice-api");
      assert.ok(apiSvc.endpoints.some((e) => e.path === "/v2/invoices/list"));
      assert.equal(apiSvc.signals.resilience, true);
      assert.equal(apiSvc.signals.correlation, true);

      assert.ok(report.edges.some((e) => e.kind === "http" && e.from === "portal-bff" && e.to === "invoice-api"));
      assert.ok(report.edges.some((e) => e.kind === "http" && e.from === "invoice-api" && e.to === "portal-bff" && e.detail.includes("config:Services:PortalBff:BaseUrl")));
      assert.ok(report.edges.some((e) => e.kind === "masstransit" && e.from === "invoice-api" && e.to === "audit-worker"));

      const detailedMd = formatServiceFlowSummary(report, { detail: true });
      assert.match(detailedMd, /## Service Details/);
      assert.match(detailedMd, /`GET \/v2\/invoices\/list`/);
      assert.match(detailedMd, /No timeout\/retry\/DLQ\/circuit-breaker signal detected in portal-bff/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("detects OpenAPI/Swagger route drift and cross-service DTO casing/field mismatches", () => {
    const root = mkdtempSync(join(tmpdir(), "svc-flow-openapi-"));
    try {
      const bff = join(root, "orders-bff");
      const api = join(root, "orders-api");

      writeFile(
        bff,
        "package.json",
        JSON.stringify({ dependencies: { "@nestjs/core": "^11.0.0" } }),
      );
      writeFile(
        bff,
        "src/order.dto.ts",
        `
        export interface OrderResponseDto {
          orderId: string;
          extraClientField?: boolean;
        }
        `,
      );

      writeFile(
        api,
        "OrdersApi.csproj",
        `<Project><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup></Project>`,
      );
      writeFile(
        api,
        "Program.cs",
        `
        app.MapGet("/api/orders/{id}", () => Results.Ok());
        app.MapPost("/api/orders/internal-only", () => Results.Ok());
        `,
      );
      writeFile(
        api,
        "openapi.json",
        JSON.stringify({
          openapi: "3.0.3",
          paths: {
            "/api/orders/{id}": { get: { responses: { "200": {} } } },
            "/api/orders/deprecated": { delete: { responses: { "204": {} } } },
          },
          components: {
            schemas: {
              OrderResponseDto: {
                properties: {
                  OrderId: { type: "string" },
                  totalAmount: { type: "number" },
                },
              },
            },
          },
        }),
      );

      const report = traceServiceFlow([bff, api]);
      assert.equal(report.openApiParity.routeDrift.length, 2);
      assert.ok(report.openApiParity.routeDrift.some((r) => r.kind === "spec-only" && r.endpoint === "DELETE /api/orders/deprecated"));
      assert.ok(report.openApiParity.routeDrift.some((r) => r.kind === "code-only" && r.endpoint === "POST /api/orders/internal-only"));
      assert.equal(report.openApiParity.dtoDrift.length, 1);
      assert.deepEqual(report.openApiParity.dtoDrift[0].casingMismatches, ["orderId vs OrderId"]);
      assert.deepEqual(report.openApiParity.dtoDrift[0].missingInSpec, ["extraClientField"]);
      assert.deepEqual(report.openApiParity.dtoDrift[0].missingInDto, ["totalAmount"]);

      const md = formatServiceFlowSummary(report, { openapi: true });
      assert.match(md, /## OpenAPI \/ DTO Contract Parity \(2 route, 1 DTO\)/);
      assert.match(md, /casing: orderId vs OrderId/);
      assert.match(md, /dto-only: extraClientField/);
      assert.match(md, /spec-only: totalAmount/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("resolves localhost:<port> via launchSettings.json and hostnames via docker-compose.yml aliases", () => {
    const root = mkdtempSync(join(tmpdir(), "svc-flow-compose-"));
    try {
      const bff = join(root, "edge-bff");
      const apiA = join(root, "payments-api");
      const apiB = join(root, "ledger-api");

      writeFile(bff, "package.json", JSON.stringify({ dependencies: { "@nestjs/core": "^11.0.0" } }));
      writeFile(
        bff,
        "docker-compose.yml",
        [
          "services:",
          "  pay-svc:",
          "    build: ../payments-api",
          "    container_name: payments-container",
          "    ports:",
          '      - "5080:8080"',
        ].join("\n"),
      );
      writeFile(
        bff,
        "src/edge.controller.ts",
        `
        @Controller('checkout')
        export class EdgeController {
          @Post()
          async checkout() {
            await this.httpService.post('http://pay-svc:8080/v1/charge');
            await this.httpService.get('http://localhost:7145/v1/balance');
          }
        }
        `,
      );

      writeFile(apiA, "PaymentsApi.csproj", `<Project><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup></Project>`);
      writeFile(apiA, "Program.cs", `app.MapPost("/v1/charge", () => Results.Ok());`);

      writeFile(apiB, "LedgerApi.csproj", `<Project><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup></Project>`);
      writeFile(
        apiB,
        "Properties/launchSettings.json",
        JSON.stringify({
          profiles: {
            http: { applicationUrl: "http://localhost:5145;https://localhost:7145" },
          },
        }),
      );
      writeFile(apiB, "Program.cs", `app.MapGet("/v1/balance", () => Results.Ok());`);

      const report = traceServiceFlow([bff, apiA, apiB]);
      assert.ok(report.edges.some((e) => e.from === "edge-bff" && e.to === "payments-api" && e.detail.includes("alias:pay-svc")));
      assert.ok(report.edges.some((e) => e.from === "edge-bff" && e.to === "ledger-api" && e.detail.includes("port:7145")));
      assert.equal(report.unresolvedHttp.length, 0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("extracts non-secret URLs from Helm values and .env.example, ignores real .env, and flags external secret stores", () => {
    const root = mkdtempSync(join(tmpdir(), "svc-flow-extcfg-"));
    try {
      const bff = join(root, "gateway-bff");
      const api = join(root, "accounts-api");

      writeFile(bff, "package.json", JSON.stringify({ dependencies: { "@nestjs/core": "^11.0.0" } }));
      writeFile(
        bff,
        ".env.example",
        [
          "ACCOUNTS_BASE_URL=https://accounts-api.example",
          "ACCOUNTS_API_TOKEN=https://should-be-ignored.example",
        ].join("\n"),
      );
      writeFile(
        bff,
        ".env",
        "REAL_SECRET_URL=https://real-env-must-not-be-read.example\n",
      );
      writeFile(
        bff,
        "src/gateway.controller.ts",
        `
        @Controller('me')
        export class GatewayController {
          @Get()
          async getMe() {
            await this.httpService.get('/api/accounts/profile');
          }
        }
        `,
      );

      writeFile(
        api,
        "AccountsApi.csproj",
        `<Project><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup><ItemGroup><PackageReference Include="AWSSDK.SecretsManager" Version="3.7.400" /></ItemGroup></Project>`,
      );
      writeFile(
        api,
        "deploy/values.prod.yaml",
        [
          "env:",
          "  GatewayUrl: https://gateway-bff.example",
          "  ApiKeyUrl: https://secret-key-ignored.example",
        ].join("\n"),
      );
      writeFile(api, "Program.cs", `app.MapGet("/api/accounts/profile", () => Results.Ok());`);

      const report = traceServiceFlow([bff, api]);
      const bffSvc = report.services.find((s) => s.name === "gateway-bff");
      const apiSvc = report.services.find((s) => s.name === "accounts-api");

      // .env.example URL extracted; sensitive key and real .env ignored
      assert.ok(bffSvc.configUrls.some((u) => u.key.includes("ACCOUNTS_BASE_URL")));
      assert.ok(!bffSvc.configUrls.some((u) => u.key.includes("ACCOUNTS_API_TOKEN")));
      assert.ok(!bffSvc.configUrls.some((u) => u.origin.includes("real-env-must-not-be-read")));

      // Helm values URL extracted; sensitive key ignored
      assert.ok(apiSvc.configUrls.some((u) => u.key.includes("GatewayUrl")));
      assert.ok(!apiSvc.configUrls.some((u) => u.key.includes("ApiKeyUrl")));

      // Edge resolved via .env.example config URL
      assert.ok(report.edges.some((e) => e.from === "gateway-bff" && e.to === "accounts-api" && e.detail.includes("config:.env.example:ACCOUNTS_BASE_URL")));

      // External secret store detected & surfaced in capabilities + opportunities
      assert.equal(apiSvc.signals.externalSecrets, true);
      assert.ok(apiSvc.capabilities.includes("ExternalSecrets"));
      assert.ok(report.opportunities.some((o) => o.includes("External secret store detected in accounts-api") && o.includes("UNVERIFIED (external secret store)")));

      // Generic custom config wrapper pattern (org-agnostic)
      const wrapperApi = join(root, "wrapper-api");
      writeFile(
        wrapperApi,
        "WrapperApi.csproj",
        `<Project><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup><ItemGroup><PackageReference Include="Acme.Platform.ConfigLoader" Version="1.0.0" /></ItemGroup></Project>`,
      );
      const withoutPattern = traceServiceFlow([wrapperApi]);
      assert.equal(withoutPattern.services[0].signals.externalSecrets, false);
      const withPattern = traceServiceFlow([wrapperApi], { externalConfigPattern: "Acme\\.Platform\\.ConfigLoader" });
      assert.equal(withPattern.services[0].signals.externalSecrets, true);
      assert.ok(withPattern.services[0].capabilities.includes("ExternalSecrets"));

      // Automatic stubbed/empty endpoint config heuristic (zero dev setup required)
      writeFile(
        wrapperApi,
        "appsettings.json",
        JSON.stringify({
          Services: {
            Billing: { BaseUrl: "REPLACE_ME", ApiToken: "" },
            Ledger: { Endpoint: "" },
          },
        }),
      );
      const stubReport = traceServiceFlow([wrapperApi]);
      assert.deepEqual(stubReport.services[0].stubConfigKeys, [
        "Services:Billing:BaseUrl",
        "Services:Ledger:Endpoint",
      ]);
      assert.ok(stubReport.opportunities.some((o) => o.includes("Stubbed/empty endpoint config keys detected in wrapper-api")));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
