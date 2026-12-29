#!/usr/bin/env node
/**
 * Multi-repo deterministic service flow tracer (zero external dependencies).
 *
 * Scans one or more microservice repositories (NestJS, Node, .NET 8/10 Controllers & Minimal APIs,
 * MapGroup prefixes, Refit, Kafka, RabbitMQ, MassTransit, and Batch/Worker jobs) and produces a
 * compact Markdown summary (or JSON) of exposed endpoints, outbound HTTP calls, messaging
 * producers/consumers, scheduled jobs, cross-service edges, ping-pong cycles, orphan topics/queues,
 * unresolved targets, resilience signals, and header propagation hints.
 *
 * Usage:
 *   node scripts/trace-service-flow.mjs --repo <dir> [--repo <dir2>...] [--entry <name>] [--detail] [--summary] [--json]
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "bin",
  "obj",
  "dist",
  "build",
  "coverage",
  ".next",
  ".vs",
  "out",
  "target",
  "packages",
  "__pycache__",
]);

const SOURCE_EXTS = new Set([".ts", ".js", ".mts", ".mjs", ".cts", ".cjs", ".cs", ".vb"]);
const MAX_FILE_BYTES = 512 * 1024;

const RESILIENCE_RE = /\b(?:AddStandardResilienceHandler|AddResilienceHandler|Polly|WaitAndRetry|CircuitBreaker|circuitBreaker|dead[-_]?letter|x-dead-letter|dlq|axios-retry|retryAttempts|timeout\s*[:=])\b/i;
const CORRELATION_RE = /\b(?:x-correlation-id|correlation[-_]?id|traceparent|x-request-id)\b/i;
const AUTH_HEADER_RE = /\b(?:authorization|bearer\s+|x-api-key)\b/i;
const IDEMPOTENCY_RE = /\b(?:x-idempotency-key|idempotency[-_]?key)\b/i;
const EXTERNAL_SECRETS_RE = /\b(?:SecretsManager|AWSSDK\.SecretsManager|secretsmanager|SystemsManager|ExternalSecret|SecretStore|KeyVault|Azure\.Security\.KeyVault|VaultSharp|HashiCorp\.Vault|ssm:GetParameter)\b/i;
const SENSITIVE_KEY_RE = /secret|token|password|passwd|apikey|api_key|connectionstring|credential|privatekey|private_key/i;

function compileExternalConfigRegex(pattern) {
  const raw = String(pattern ?? process.env.TRACE_EXTERNAL_CONFIG_PATTERN ?? "").trim();
  if (!raw) return null;
  try {
    return new RegExp(raw, "i");
  } catch {
    return new RegExp(raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  }
}

function matchesExternalSecret(text, externalConfigRe = null) {
  return EXTERNAL_SECRETS_RE.test(text) || Boolean(externalConfigRe?.test(text));
}

function toPosix(p) {
  return p.replaceAll("\\", "/");
}

function normalizeRoute(prefix, sub) {
  const clean = (s) => String(s || "").trim().replace(/^\/+|\/+$/g, "");
  const parts = [clean(prefix), clean(sub)].filter(Boolean);
  return parts.length === 0 ? "/" : `/${parts.join("/")}`;
}

function getLineNumber(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function stripCommentsPreserveLines(code) {
  // Replace block comments with newlines to preserve line numbers, and strip line comments
  // without breaking http:// or https:// inside strings.
  return code
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

function walkRepo(rootDir) {
  const files = [];
  const visit = (dir) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(full);
        continue;
      }
      if (!entry.isFile()) continue;
      const lower = entry.name.toLowerCase();
      const ext = extname(lower);
      const isInteresting =
        SOURCE_EXTS.has(ext) ||
        lower === "package.json" ||
        lower.endsWith(".csproj") ||
        lower.endsWith(".vbproj") ||
        lower === "launchsettings.json" ||
        /^(?:docker-)?compose(?:\.[\w-]+)?\.ya?ml$/i.test(lower) ||
        /^(?:values|configmap|externalsecret)(?:[._-][\w-]+)?\.ya?ml$/i.test(lower) ||
        lower === ".env.example" ||
        lower === ".env.template" ||
        (lower.startsWith("appsettings") && lower.endsWith(".json")) ||
        ((lower.includes("openapi") || lower.includes("swagger")) && lower.endsWith(".json"));
      if (!isInteresting) continue;
      try {
        if (statSync(full).size > MAX_FILE_BYTES) continue;
      } catch {
        continue;
      }
      files.push({ full, rel: toPosix(relative(rootDir, full)), name: lower, ext });
    }
  };
  visit(rootDir);
  return files;
}

const ENDPOINT_KEY_RE = /(?:url|uri|endpoint|baseaddress|host|broker|queue|topic)/i;
const STUB_VALUE_RE = /^(?:|REPLACE_ME|CHANGE_ME|CHANGEME|TODO|TBD|PLACEHOLDER|__[A-Z0-9_]+__|\{\{[^}]+\}\}|<[^>]+>)$/i;

function extractConfigUrls(jsonObj, prefix = "", out = [], stubKeys = null) {
  if (!jsonObj || typeof jsonObj !== "object") return out;
  for (const [k, v] of Object.entries(jsonObj)) {
    const keyPath = prefix ? `${prefix}:${k}` : k;
    if (SENSITIVE_KEY_RE.test(k)) continue;
    if (typeof v === "string") {
      const trimmed = v.trim();
      if (/^https?:\/\//i.test(trimmed)) {
        try {
          const parsed = new URL(trimmed);
          out.push({ key: keyPath, origin: parsed.origin, host: parsed.host.toLowerCase() });
        } catch {
          // Ignore malformed URLs
        }
      } else if (stubKeys && ENDPOINT_KEY_RE.test(k) && STUB_VALUE_RE.test(trimmed)) {
        stubKeys.push(keyPath);
      }
    } else if (v && typeof v === "object" && !Array.isArray(v)) {
      extractConfigUrls(v, keyPath, out, stubKeys);
    }
  }
  return out;
}

function scanPackageJson(text, info) {
  let pkg;
  try {
    pkg = JSON.parse(text);
  } catch {
    return;
  }
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  if (deps["@nestjs/core"]) info.stacks.add("NestJS");
  else if (deps.express) info.stacks.add("Express");
  else if (deps.fastify) info.stacks.add("Fastify");
  else if (deps.typescript || deps["ts-node"]) info.stacks.add("Node/TS");

  if (deps.kafkajs || deps["@confluentinc/kafka-javascript"] || deps["@nestjs/microservices"]) {
    info.capabilities.add("Kafka");
  }
  if (deps.amqplib || deps["amqp-connection-manager"] || deps["@golevelup/nestjs-rabbitmq"]) {
    info.capabilities.add("RabbitMQ");
  }
  if (deps["@nestjs/schedule"] || deps["node-cron"] || deps.bullmq || deps.cron) {
    info.capabilities.add("Batch/Worker");
  }
}

function scanCsproj(text, info) {
  info.stacks.add(".NET");
  for (const m of text.matchAll(/<TargetFrameworks?>([^<]+)<\/TargetFrameworks?>/gi)) {
    for (const tfm of m[1].split(";").map((s) => s.trim()).filter(Boolean)) {
      info.targetFrameworks.add(tfm);
    }
  }
  if (/Confluent\.Kafka|MassTransit\.Kafka/i.test(text)) info.capabilities.add("Kafka");
  if (/RabbitMQ\.Client|MassTransit\.RabbitMQ|EasyNetQ/i.test(text)) info.capabilities.add("RabbitMQ");
  if (/Quartz|Hangfire|Microsoft\.Extensions\.Hosting/i.test(text)) info.capabilities.add("Batch/Worker");
}

function scanSignals(text, result, externalConfigRe = null) {
  if (RESILIENCE_RE.test(text)) result.signals.resilience = true;
  if (CORRELATION_RE.test(text)) result.signals.correlation = true;
  if (AUTH_HEADER_RE.test(text)) result.signals.authHeader = true;
  if (IDEMPOTENCY_RE.test(text)) result.signals.idempotency = true;
  if (matchesExternalSecret(text, externalConfigRe)) {
    result.signals.externalSecrets = true;
    result.capabilities.add("ExternalSecrets");
  }
}

function extractYamlConfigUrls(text, rel, service, externalConfigRe = null) {
  if (matchesExternalSecret(text, externalConfigRe)) {
    service.signals.externalSecrets = true;
    service.capabilities.add("ExternalSecrets");
  }
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const m = line.match(/^([A-Za-z0-9_.-]+)\s*:\s*['"]?(https?:\/\/[^\s'"]+)['"]?\s*$/);
    if (!m) continue;
    if (SENSITIVE_KEY_RE.test(m[1])) continue;
    try {
      const parsed = new URL(m[2]);
      service.configUrls.push({ key: `${rel}:${m[1]}`, origin: parsed.origin, host: parsed.host.toLowerCase() });
    } catch {
      // Ignore malformed URLs
    }
  }
}

function extractEnvTemplateUrls(text, rel, service, externalConfigRe = null) {
  if (matchesExternalSecret(text, externalConfigRe)) {
    service.signals.externalSecrets = true;
    service.capabilities.add("ExternalSecrets");
  }
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const m = line.match(/^([A-Za-z0-9_.-]+)\s*=\s*['"]?(https?:\/\/[^\s'"]+)['"]?\s*$/);
    if (!m) continue;
    if (SENSITIVE_KEY_RE.test(m[1])) continue;
    try {
      const parsed = new URL(m[2]);
      service.configUrls.push({ key: `${rel}:${m[1]}`, origin: parsed.origin, host: parsed.host.toLowerCase() });
    } catch {
      // Ignore malformed URLs
    }
  }
}

function scanLaunchSettings(jsonObj, service) {
  if (!jsonObj || typeof jsonObj !== "object" || !jsonObj.profiles) return;
  for (const profile of Object.values(jsonObj.profiles)) {
    const urls = String(profile?.applicationUrl || "").split(";");
    for (const raw of urls) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      try {
        const parsed = new URL(trimmed);
        if (parsed.port) service.ports.add(parsed.port);
      } catch {
        // Ignore malformed applicationUrl entries
      }
    }
  }
}

function scanComposeYaml(text, service) {
  const lines = text.split(/\r?\n/);
  let inServices = false;
  let servicesIndent = -1;
  let currentAlias = null;
  let aliasIndent = -1;
  let inPorts = false;
  let currentEntry = null;

  const flush = () => {
    if (currentEntry) {
      service.composeServices.push(currentEntry);
      currentEntry = null;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+#.*$/, "");
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const indent = rawLine.search(/\S/);

    if (/^\s*services:\s*$/.test(line)) {
      inServices = true;
      servicesIndent = indent;
      continue;
    }
    if (!inServices) continue;
    if (indent <= servicesIndent) {
      flush();
      inServices = false;
      continue;
    }

    const svcMatch = line.match(/^(\s*)([A-Za-z0-9._-]+):\s*$/);
    if (svcMatch && (aliasIndent === -1 || indent === aliasIndent)) {
      flush();
      aliasIndent = indent;
      currentAlias = svcMatch[2];
      inPorts = false;
      currentEntry = { alias: currentAlias, ports: [], context: "", containerName: "" };
      continue;
    }
    if (!currentEntry) continue;

    if (/^\s*ports:\s*$/.test(line)) {
      inPorts = true;
      continue;
    }
    if (inPorts) {
      const portItem = line.match(/^\s*-\s*['"]?(?:[\d.]+:)?(\d+):(\d+)/);
      if (portItem) {
        currentEntry.ports.push(portItem[1], portItem[2]);
        continue;
      }
      if (!/^\s*-/.test(line)) inPorts = false;
    }
    const ctxMatch = line.match(/^\s*(?:context|build):\s*['"]?([^'"]+)['"]?\s*$/);
    if (ctxMatch && !currentEntry.context) currentEntry.context = ctxMatch[1].trim();
    const cnameMatch = line.match(/^\s*container_name:\s*['"]?([^'"]+)['"]?\s*$/);
    if (cnameMatch) currentEntry.containerName = cnameMatch[1].trim();
  }
  flush();
}

function scanOpenApi(jsonObj, rel, service) {
  if (!jsonObj || typeof jsonObj !== "object") return;
  if (!jsonObj.openapi && !jsonObj.swagger) return;
  const paths = jsonObj.paths && typeof jsonObj.paths === "object" ? jsonObj.paths : {};
  const methods = new Set(["get", "post", "put", "patch", "delete", "head", "options"]);
  for (const [rawPath, item] of Object.entries(paths)) {
    if (!item || typeof item !== "object") continue;
    for (const [method, op] of Object.entries(item)) {
      if (!methods.has(method.toLowerCase())) continue;
      service.openapiEndpoints.push({
        method: method.toUpperCase(),
        path: normalizeRoute("", rawPath),
        file: rel,
        statusCodes: Object.keys(op?.responses || {}),
      });
    }
  }
  const schemas = jsonObj.components?.schemas || jsonObj.definitions || {};
  for (const [schemaName, def] of Object.entries(schemas)) {
    if (!def || typeof def !== "object" || !def.properties || typeof def.properties !== "object") continue;
    service.openapiSchemas.push({
      name: schemaName,
      file: rel,
      properties: Object.keys(def.properties),
      required: Array.isArray(def.required) ? def.required : [],
    });
  }
}

function extractTsDtoFields(text, rel, result) {
  for (const m of text.matchAll(/\bexport\s+(?:interface|class)\s+([A-Za-z_]\w*(?:Dto|DTO|Request|Response|Model)?)\s*(?:extends\s+\w+\s*)?\{([^}]*)\}/gs)) {
    const name = m[1];
    if (!/(?:Dto|DTO|Request|Response|Model)$/i.test(name)) continue;
    const props = [];
    for (const pm of m[2].matchAll(/^\s*(?:readonly\s+)?([a-zA-Z_]\w*)\s*\??\s*:/gm)) {
      props.push(pm[1]);
    }
    if (props.length > 0) {
      result.dtoFields.push({ name, file: rel, properties: [...new Set(props)] });
    }
  }
}

function parseHttpTarget(rawArg) {
  const trimmed = rawArg.trim();
  const lit = trimmed.match(/^(['"`])([^'"`]+)\1/);
  if (!lit) {
    return { target: trimmed.slice(0, 100), isLiteral: false, dynamicPrefix: "" };
  }
  const value = lit[2];
  // Handle JS/TS template literals like `${this.billingUrl}/v2/invoices`
  const dynMatch = value.match(/^(\$\{[^}]+\})+(.*)$/);
  if (lit[1] === "`" && dynMatch) {
    return {
      target: value,
      isLiteral: Boolean(dynMatch[2] && dynMatch[2].startsWith("/")),
      dynamicPrefix: value.slice(0, value.length - (dynMatch[2]?.length || 0)),
      pathHint: dynMatch[2] || "",
    };
  }
  return { target: value, isLiteral: true, dynamicPrefix: "", pathHint: "" };
}

function scanTypeScriptOrJs(rawText, rel, result, externalConfigRe = null) {
  const text = stripCommentsPreserveLines(rawText);
  scanSignals(text, result, externalConfigRe);
  extractTsDtoFields(text, rel, result);

  // 1. NestJS controllers & endpoints (supports multiple @Controller classes per file)
  const ctrlMatches = [...text.matchAll(/@Controller\s*\(\s*(?:['"`]([^'"`]*)['"`])?\s*\)/g)];
  if (ctrlMatches.length > 0) {
    result.stacks.add("NestJS");
    for (let i = 0; i < ctrlMatches.length; i += 1) {
      const start = ctrlMatches[i].index ?? 0;
      const end = i + 1 < ctrlMatches.length ? (ctrlMatches[i + 1].index ?? text.length) : text.length;
      const segment = text.slice(start, end);
      const prefix = ctrlMatches[i][1] || "";
      const routeRe = /@(Get|Post|Put|Patch|Delete|All)\s*\(\s*(?:['"`]([^'"`]*)['"`])?\s*\)/g;
      for (const m of segment.matchAll(routeRe)) {
        result.endpoints.push({
          method: m[1].toUpperCase(),
          path: normalizeRoute(prefix, m[2] || ""),
          file: rel,
          line: getLineNumber(text, start + (m.index ?? 0)),
          framework: "NestJS",
        });
      }
    }
  }

  // 2. Outbound HTTP (HttpService / axios / fetch)
  const httpRe = /\b(?:this\.httpService|httpService|this\.http|axios)\s*\.\s*(get|post|put|patch|delete|request)\s*(?:<[^>]*>)?\s*\(\s*([^,\n)]+)/g;
  for (const m of text.matchAll(httpRe)) {
    const parsed = parseHttpTarget(m[2]);
    result.outboundHttp.push({
      method: m[1].toUpperCase(),
      ...parsed,
      file: rel,
      line: getLineNumber(text, m.index ?? 0),
      kind: "axios/httpService",
    });
  }
  const fetchRe = /\bfetch\s*\(\s*([^,\n)]+)/g;
  for (const m of text.matchAll(fetchRe)) {
    const parsed = parseHttpTarget(m[1]);
    result.outboundHttp.push({
      method: "FETCH",
      ...parsed,
      file: rel,
      line: getLineNumber(text, m.index ?? 0),
      kind: "fetch",
    });
  }

  // 3. Kafka consumers & producers
  for (const m of text.matchAll(/@(?:EventPattern|MessagePattern)\s*\(\s*['"`]([^'"`]+)['"`]/g)) {
    result.capabilities.add("Kafka");
    result.messaging.push({ broker: "kafka", role: "consumer", channel: m[1], file: rel, line: getLineNumber(text, m.index ?? 0) });
  }
  for (const m of text.matchAll(/\.subscribe\s*\(\s*\{[^}]*topics?\s*:\s*(?:\[\s*)?['"`]([^'"`]+)['"`]/gs)) {
    result.capabilities.add("Kafka");
    result.messaging.push({ broker: "kafka", role: "consumer", channel: m[1], file: rel, line: getLineNumber(text, m.index ?? 0) });
  }
  for (const m of text.matchAll(/\.send\s*\(\s*\{[^}]*topic\s*:\s*['"`]([^'"`]+)['"`]/gs)) {
    result.capabilities.add("Kafka");
    result.messaging.push({ broker: "kafka", role: "producer", channel: m[1], file: rel, line: getLineNumber(text, m.index ?? 0) });
  }
  // Ignore in-process EventEmitter2 / EventBus emits (e.g. this.eventEmitter.emit('order.created'))
  for (const m of text.matchAll(/([A-Za-z0-9_$.]+)\.(emit|send)\s*\(\s*['"`]([a-zA-Z0-9._:-]+)['"`]/g)) {
    const receiver = m[1];
    const topic = m[3];
    if (/(?:eventEmitter|emitter|eventBus|events)$/i.test(receiver)) continue;
    if (/[.:-]/.test(topic) && !topic.startsWith("http") && !topic.startsWith("/")) {
      result.capabilities.add("Kafka");
      result.messaging.push({ broker: "kafka", role: "producer", channel: topic, file: rel, line: getLineNumber(text, m.index ?? 0) });
    }
  }

  // 4. RabbitMQ consumers & producers
  for (const m of text.matchAll(/@RabbitSubscribe\s*\(\s*\{([^}]*)\}/gs)) {
    result.capabilities.add("RabbitMQ");
    const q = m[1].match(/queue\s*:\s*['"`]([^'"`]+)['"`]/);
    const ex = m[1].match(/exchange\s*:\s*['"`]([^'"`]+)['"`]/);
    const rk = m[1].match(/routingKey\s*:\s*['"`]([^'"`]+)['"`]/);
    const channel = q?.[1] || (ex ? `${ex[1]}${rk ? `:${rk[1]}` : ""}` : "unknown-rabbit");
    result.messaging.push({ broker: "rabbitmq", role: "consumer", channel, file: rel, line: getLineNumber(text, m.index ?? 0) });
  }
  for (const m of text.matchAll(/\.consume\s*\(\s*['"`]([^'"`]+)['"`]/g)) {
    result.capabilities.add("RabbitMQ");
    result.messaging.push({ broker: "rabbitmq", role: "consumer", channel: m[1], file: rel, line: getLineNumber(text, m.index ?? 0) });
  }
  for (const m of text.matchAll(/\.sendToQueue\s*\(\s*['"`]([^'"`]+)['"`]/g)) {
    result.capabilities.add("RabbitMQ");
    result.messaging.push({ broker: "rabbitmq", role: "producer", channel: m[1], file: rel, line: getLineNumber(text, m.index ?? 0) });
  }
  for (const m of text.matchAll(/\.publish\s*\(\s*['"`]([^'"`]+)['"`]\s*,\s*['"`]([^'"`]+)['"`]/g)) {
    result.capabilities.add("RabbitMQ");
    result.messaging.push({ broker: "rabbitmq", role: "producer", channel: `${m[1]}:${m[2]}`, file: rel, line: getLineNumber(text, m.index ?? 0) });
  }

  // 5. Batch / Cron / Queue Jobs
  for (const m of text.matchAll(/@(Cron|Interval|Timeout)\s*\(\s*([^)]*)\)/g)) {
    result.capabilities.add("Batch/Worker");
    result.jobs.push({ kind: m[1], name: m[2].trim() || m[1], file: rel, line: getLineNumber(text, m.index ?? 0) });
  }
  for (const m of text.matchAll(/@Processor\s*\(\s*['"`]([^'"`]+)['"`]/g)) {
    result.capabilities.add("Batch/Worker");
    result.jobs.push({ kind: "BullMQ", name: m[1], file: rel, line: getLineNumber(text, m.index ?? 0) });
  }
}

function scanDotNet(rawText, rel, result, externalConfigRe = null) {
  const text = stripCommentsPreserveLines(rawText);
  scanSignals(text, result, externalConfigRe);

  // 1. Refit interfaces (multiple per file supported)
  for (const ifaceMatch of text.matchAll(/\binterface\s+(I[A-Z]\w*)[^{]*\{([^}]*)\}/gs)) {
    const body = ifaceMatch[2];
    const bodyStart = (ifaceMatch.index ?? 0) + ifaceMatch[0].indexOf(body);
    for (const m of body.matchAll(/\[(Get|Post|Put|Patch|Delete)\s*\(\s*"([^"]+)"\s*\)\]/g)) {
      result.outboundHttp.push({
        method: m[1].toUpperCase(),
        target: m[2],
        isLiteral: true,
        dynamicPrefix: "",
        pathHint: "",
        file: rel,
        line: getLineNumber(text, bodyStart + (m.index ?? 0)),
        kind: "Refit",
      });
    }
  }

  // 2. ASP.NET Controllers (supports multiple Controller classes per file)
  const ctrlMatches = [...text.matchAll(/class\s+(\w+)Controller\b/g)];
  for (let i = 0; i < ctrlMatches.length; i += 1) {
    const start = ctrlMatches[i].index ?? 0;
    const prevStart = i > 0 ? (ctrlMatches[i - 1].index ?? 0) : 0;
    const attrWindow = text.slice(Math.max(prevStart, start - 300), start);
    const end = i + 1 < ctrlMatches.length ? (ctrlMatches[i + 1].index ?? text.length) : text.length;
    const body = text.slice(start, end);
    const ctrlName = ctrlMatches[i][1].toLowerCase();
    const classRouteMatch = [...attrWindow.matchAll(/\[Route\s*\(\s*"([^"]+)"\s*\)\]/g)].pop();
    const prefix = (classRouteMatch ? classRouteMatch[1] : "").replace(/\[controller\]/gi, ctrlName);
    for (const m of body.matchAll(/\[Http(Get|Post|Put|Patch|Delete)(?:\s*\(\s*"([^"]*)"\s*\))?\]/g)) {
      result.endpoints.push({
        method: m[1].toUpperCase(),
        path: normalizeRoute(prefix, m[2] || ""),
        file: rel,
        line: getLineNumber(text, start + (m.index ?? 0)),
        framework: "ASP.NET Controller",
      });
    }
  }

  // 3. ASP.NET Minimal APIs (.NET 8 / .NET 10) with MapGroup prefix tracking
  const groupPrefixes = new Map();
  for (const gm of text.matchAll(/\b(?:var|RouteGroupBuilder)\s+(\w+)\s*=\s*(\w+)\s*\.\s*MapGroup\s*\(\s*"([^"]+)"/g)) {
    const varName = gm[1];
    const parentName = gm[2];
    const parentPrefix = groupPrefixes.get(parentName) || "";
    groupPrefixes.set(varName, normalizeRoute(parentPrefix, gm[3]));
  }
  for (const m of text.matchAll(/\b(\w+)\s*\.\s*Map(Get|Post|Put|Patch|Delete)\s*\(\s*"([^"]+)"/g)) {
    const receiver = m[1];
    const groupPrefix = groupPrefixes.get(receiver) || "";
    result.endpoints.push({
      method: m[2].toUpperCase(),
      path: normalizeRoute(groupPrefix, m[3]),
      file: rel,
      line: getLineNumber(text, m.index ?? 0),
      framework: "Minimal API",
    });
  }

  // 4. Outbound HttpClient calls
  const clientRe = /\b(?:\w*[Cc]lient|_http\w*)\s*\.\s*(Get|Post|Put|Patch|Delete|Send)(?:Async|FromJsonAsync|AsJsonAsync)?\s*(?:<[^>]*>)?\s*\(\s*([^,\n)]+)/g;
  for (const m of text.matchAll(clientRe)) {
    const rawArg = m[2].trim();
    const lit = rawArg.match(/^\$?"([^"]+)"/);
    result.outboundHttp.push({
      method: m[1].toUpperCase(),
      target: lit ? lit[1] : rawArg.slice(0, 100),
      isLiteral: Boolean(lit),
      dynamicPrefix: "",
      pathHint: "",
      file: rel,
      line: getLineNumber(text, m.index ?? 0),
      kind: "HttpClient",
    });
  }

  // 5. Kafka (.NET Confluent.Kafka & MassTransit string topics)
  for (const m of text.matchAll(/\.Subscribe\s*\(\s*"([^"]+)"/g)) {
    result.capabilities.add("Kafka");
    result.messaging.push({ broker: "kafka", role: "consumer", channel: m[1], file: rel, line: getLineNumber(text, m.index ?? 0) });
  }
  for (const m of text.matchAll(/\.Produce(?:Async)?\s*(?:<[^>]*>)?\s*\(\s*"([^"]+)"/g)) {
    result.capabilities.add("Kafka");
    result.messaging.push({ broker: "kafka", role: "producer", channel: m[1], file: rel, line: getLineNumber(text, m.index ?? 0) });
  }
  for (const m of text.matchAll(/\.TopicEndpoint\s*(?:<[^>]*>)?\s*\(\s*"([^"]+)"/g)) {
    result.capabilities.add("Kafka");
    result.messaging.push({ broker: "kafka", role: "consumer", channel: m[1], file: rel, line: getLineNumber(text, m.index ?? 0) });
  }

  // 6. RabbitMQ (.NET RabbitMQ.Client & MassTransit string queues)
  for (const m of text.matchAll(/\.BasicConsume\s*\(\s*(?:queue:\s*)?"([^"]+)"/g)) {
    result.capabilities.add("RabbitMQ");
    result.messaging.push({ broker: "rabbitmq", role: "consumer", channel: m[1], file: rel, line: getLineNumber(text, m.index ?? 0) });
  }
  for (const m of text.matchAll(/\.ReceiveEndpoint\s*\(\s*"([^"]+)"/g)) {
    result.capabilities.add("RabbitMQ");
    result.messaging.push({ broker: "rabbitmq", role: "consumer", channel: m[1], file: rel, line: getLineNumber(text, m.index ?? 0) });
  }
  for (const m of text.matchAll(/\.BasicPublish\s*\(\s*(?:exchange:\s*)?"([^"]*)"\s*,\s*(?:routingKey:\s*)?"([^"]+)"/g)) {
    result.capabilities.add("RabbitMQ");
    const channel = m[1] ? `${m[1]}:${m[2]}` : m[2];
    result.messaging.push({ broker: "rabbitmq", role: "producer", channel, file: rel, line: getLineNumber(text, m.index ?? 0) });
  }

  // 7. MassTransit convention-based messaging (IConsumer<T> & Publish<T> / Publish(new T(...)))
  for (const m of text.matchAll(/\bIConsumer\s*<\s*([A-Za-z_]\w*)\s*>/g)) {
    result.capabilities.add("MassTransit");
    result.messaging.push({ broker: "masstransit", role: "consumer", channel: m[1], file: rel, line: getLineNumber(text, m.index ?? 0) });
  }
  for (const m of text.matchAll(/\.\s*Publish\s*<\s*([A-Za-z_]\w*)\s*>/g)) {
    result.capabilities.add("MassTransit");
    result.messaging.push({ broker: "masstransit", role: "producer", channel: m[1], file: rel, line: getLineNumber(text, m.index ?? 0) });
  }
  for (const m of text.matchAll(/\.\s*Publish\s*\(\s*new\s+([A-Za-z_]\w*)\b/g)) {
    result.capabilities.add("MassTransit");
    result.messaging.push({ broker: "masstransit", role: "producer", channel: m[1], file: rel, line: getLineNumber(text, m.index ?? 0) });
  }

  // 8. Batch / Worker Services
  for (const m of text.matchAll(/class\s+(\w+)\s*:\s*[^{]*\b(BackgroundService|IHostedService|IJob)\b/g)) {
    result.capabilities.add("Batch/Worker");
    result.jobs.push({ kind: m[2], name: m[1], file: rel, line: getLineNumber(text, m.index ?? 0) });
  }
  for (const m of text.matchAll(/RecurringJob\.AddOrUpdate\s*(?:<[^>]*>)?\s*\(\s*"([^"]+)"/g)) {
    result.capabilities.add("Batch/Worker");
    result.jobs.push({ kind: "Hangfire", name: m[1], file: rel, line: getLineNumber(text, m.index ?? 0) });
  }
}

function scanRepository(repoDir, externalConfigRe = null) {
  const absDir = resolve(repoDir);
  const name = basename(absDir);
  const files = walkRepo(absDir);
  const service = {
    name,
    dir: absDir,
    stacks: new Set(),
    targetFrameworks: new Set(),
    capabilities: new Set(),
    endpoints: [],
    outboundHttp: [],
    messaging: [],
    jobs: [],
    configUrls: [],
    stubConfigKeys: [],
    ports: new Set(),
    aliases: new Set(),
    composeServices: [],
    openapiEndpoints: [],
    openapiSchemas: [],
    dtoFields: [],
    signals: { resilience: false, correlation: false, authHeader: false, idempotency: false, externalSecrets: false },
  };

  for (const f of files) {
    let text;
    try {
      text = readFileSync(f.full, "utf8");
    } catch {
      continue;
    }
    if (f.name === "package.json") {
      if (matchesExternalSecret(text, externalConfigRe)) {
        service.signals.externalSecrets = true;
        service.capabilities.add("ExternalSecrets");
      }
      scanPackageJson(text, service);
    } else if (f.name.endsWith(".csproj") || f.name.endsWith(".vbproj")) {
      if (matchesExternalSecret(text, externalConfigRe)) {
        service.signals.externalSecrets = true;
        service.capabilities.add("ExternalSecrets");
      }
      scanCsproj(text, service);
    } else if (f.name === "launchsettings.json") {
      try {
        scanLaunchSettings(JSON.parse(text), service);
      } catch {
        // Ignore non-strict JSON
      }
    } else if (/^(?:docker-)?compose(?:\.[\w-]+)?\.ya?ml$/i.test(f.name)) {
      scanComposeYaml(text, service);
    } else if (/^(?:values|configmap|externalsecret)(?:[._-][\w-]+)?\.ya?ml$/i.test(f.name)) {
      extractYamlConfigUrls(text, f.rel, service, externalConfigRe);
    } else if (f.name === ".env.example" || f.name === ".env.template") {
      extractEnvTemplateUrls(text, f.rel, service, externalConfigRe);
    } else if (f.name.startsWith("appsettings") && f.name.endsWith(".json")) {
      try {
        extractConfigUrls(JSON.parse(text), "", service.configUrls, service.stubConfigKeys);
      } catch {
        // Ignore non-strict JSON with comments
      }
    } else if ((f.name.includes("openapi") || f.name.includes("swagger")) && f.name.endsWith(".json")) {
      try {
        scanOpenApi(JSON.parse(text), f.rel, service);
      } catch {
        // Ignore invalid JSON
      }
    } else if (f.ext === ".cs" || f.ext === ".vb") {
      scanDotNet(text, f.rel, service, externalConfigRe);
    } else {
      scanTypeScriptOrJs(text, f.rel, service, externalConfigRe);
    }
  }

  return {
    name: service.name,
    dir: service.dir,
    stacks: [...service.stacks].sort(),
    targetFrameworks: [...service.targetFrameworks].sort(),
    capabilities: [...service.capabilities].sort(),
    endpoints: service.endpoints,
    outboundHttp: service.outboundHttp,
    messaging: service.messaging,
    jobs: service.jobs,
    configUrls: service.configUrls,
    stubConfigKeys: [...new Set(service.stubConfigKeys)].sort(),
    ports: [...service.ports].sort(),
    aliases: [...service.aliases].sort(),
    composeServices: service.composeServices,
    openapiEndpoints: service.openapiEndpoints,
    openapiSchemas: service.openapiSchemas,
    dtoFields: service.dtoFields,
    signals: service.signals,
  };
}

function normalizeToken(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function resolveHttpTargetService(call, sourceService, allServices) {
  const targetPath = call.pathHint || call.target;
  const targetLower = targetPath.toLowerCase();
  const targetNorm = normalizeToken(call.target);

  // Extract explicit host/port from literal full URLs (e.g. http://localhost:5002/... or http://pricing-svc:8080/...)
  let urlHost = "";
  let urlPort = "";
  if (/^https?:\/\//i.test(call.target)) {
    try {
      const parsed = new URL(call.target);
      urlHost = parsed.hostname.toLowerCase();
      urlPort = parsed.port || "";
    } catch {
      // Ignore malformed URLs
    }
  }

  for (const other of allServices) {
    if (other.name === sourceService.name) continue;
    const otherNorm = normalizeToken(other.name);

    // Match explicit localhost/127.0.0.1:<port> against launchSettings/compose ports
    if (urlPort && (urlHost === "localhost" || urlHost === "127.0.0.1") && other.ports?.includes(urlPort)) {
      return { service: other.name, match: `port:${urlPort}` };
    }
    // Match URL hostname against docker-compose aliases / container_name
    if (urlHost && other.aliases?.some((a) => a.toLowerCase() === urlHost)) {
      return { service: other.name, match: `alias:${urlHost}` };
    }
    if (otherNorm.length >= 4 && targetNorm.includes(otherNorm)) {
      return { service: other.name, match: "name-token" };
    }
    // Check sourceService appsettings configUrls pointing to this sibling service (by name, alias, or localhost port)
    if (otherNorm.length >= 4) {
      const cfgHit = sourceService.configUrls.find((u) => {
        const hostNorm = normalizeToken(u.host);
        const keyNorm = normalizeToken(u.key);
        const hostPort = u.host.includes(":") ? u.host.split(":")[1] : "";
        const hostOnly = u.host.split(":")[0];
        return (
          hostNorm.includes(otherNorm) ||
          keyNorm.includes(otherNorm) ||
          (other.aliases?.some((a) => a.toLowerCase() === hostOnly) ?? false) ||
          (hostPort && (hostOnly === "localhost" || hostOnly === "127.0.0.1") && (other.ports?.includes(hostPort) ?? false))
        );
      });
      if (cfgHit && call.isLiteral) {
        const cleanPath = targetLower.replace(/^https?:\/\/[^/]+/, "").split("?")[0];
        if (cleanPath && cleanPath !== "/" && cleanPath.length > 3) {
          const epHit = other.endpoints.find((ep) => {
            const epBase = ep.path.toLowerCase().replace(/\/:[^/]+|\/\{[^}]+\}/g, "");
            return epBase.length > 3 && cleanPath.startsWith(epBase);
          });
          if (epHit) return { service: other.name, match: `config:${cfgHit.key}` };
        }
      }
    }
    // Match by exact endpoint path prefix when literal relative/full path (including stripped template prefix)
    if (call.isLiteral) {
      const cleanPath = targetLower.replace(/^https?:\/\/[^/]+/, "").split("?")[0];
      if (cleanPath && cleanPath !== "/" && cleanPath.length > 3) {
        const hit = other.endpoints.find((ep) => {
          const epBase = ep.path.toLowerCase().replace(/\/:[^/]+|\/\{[^}]+\}/g, "");
          return epBase.length > 3 && cleanPath.startsWith(epBase);
        });
        if (hit) return { service: other.name, match: `endpoint:${hit.method} ${hit.path}` };
      }
    }
  }
  return null;
}

function detectCycles(edges, maxDepth = 12) {
  const adj = new Map();
  for (const e of edges) {
    if (!e.to || e.to === "UNVERIFIED") continue;
    if (!adj.has(e.from)) adj.set(e.from, new Set());
    adj.get(e.from).add(e.to);
  }
  const seen = new Set();
  const cycles = [];
  const dfs = (node, stack) => {
    if (stack.length > maxDepth) return;
    const nexts = adj.get(node);
    if (!nexts) return;
    for (const next of [...nexts].sort()) {
      const idx = stack.indexOf(next);
      if (idx !== -1) {
        const cycle = [...stack.slice(idx), next];
        const ring = cycle.slice(0, -1);
        const rotations = ring.map((_, i) => [...ring.slice(i), ...ring.slice(0, i)].join(" -> "));
        const key = rotations.sort()[0];
        if (!seen.has(key)) {
          seen.add(key);
          cycles.push(cycle);
        }
        continue;
      }
      dfs(next, [...stack, next]);
    }
  };
  for (const node of [...adj.keys()].sort()) {
    dfs(node, [node]);
  }
  return cycles;
}

function normalizeEndpointKey(method, rawPath) {
  const cleanPath = String(rawPath || "").toLowerCase().replace(/\/:[^/]+/g, "/{param}").replace(/\/\{[^}]+\}/g, "/{param}");
  return `${String(method || "").toUpperCase()} ${normalizeRoute("", cleanPath)}`;
}

function computeOpenApiParity(services) {
  const routeDrift = [];
  const dtoDrift = [];

  // 1. Intra-service OpenAPI spec vs code endpoints
  for (const svc of services) {
    if (svc.openapiEndpoints.length === 0) continue;
    const codeSet = new Set(svc.endpoints.map((e) => normalizeEndpointKey(e.method, e.path)));
    const specSet = new Set(svc.openapiEndpoints.map((e) => normalizeEndpointKey(e.method, e.path)));
    for (const op of svc.openapiEndpoints) {
      const key = normalizeEndpointKey(op.method, op.path);
      if (!codeSet.has(key)) {
        routeDrift.push({ service: svc.name, kind: "spec-only", endpoint: `${op.method} ${op.path}`, file: `${svc.name}/${op.file}` });
      }
    }
    for (const ep of svc.endpoints) {
      const key = normalizeEndpointKey(ep.method, ep.path);
      if (!specSet.has(key)) {
        routeDrift.push({ service: svc.name, kind: "code-only", endpoint: `${ep.method} ${ep.path}`, file: `${svc.name}/${ep.file}:${ep.line}` });
      }
    }
  }

  // 2. Cross-service OpenAPI schema vs TS DTO fields & casing drift
  for (const consumer of services) {
    for (const dto of consumer.dtoFields) {
      const dtoNorm = normalizeToken(dto.name);
      for (const provider of services) {
        if (provider.name === consumer.name || provider.openapiSchemas.length === 0) continue;
        const schema = provider.openapiSchemas.find((s) => normalizeToken(s.name) === dtoNorm);
        if (!schema) continue;
        const schemaExact = new Set(schema.properties);
        const schemaLower = new Map(schema.properties.map((p) => [p.toLowerCase(), p]));
        const casingMismatches = [];
        const missingInSpec = [];
        for (const prop of dto.properties) {
          if (schemaExact.has(prop)) continue;
          const ci = schemaLower.get(prop.toLowerCase());
          if (ci) casingMismatches.push(`${prop} vs ${ci}`);
          else missingInSpec.push(prop);
        }
        const dtoLower = new Set(dto.properties.map((p) => p.toLowerCase()));
        const missingInDto = schema.properties.filter((p) => !dtoLower.has(p.toLowerCase()));
        if (casingMismatches.length > 0 || missingInSpec.length > 0 || missingInDto.length > 0) {
          dtoDrift.push({
            consumer: consumer.name,
            dto: dto.name,
            dtoFile: `${consumer.name}/${dto.file}`,
            provider: provider.name,
            schema: schema.name,
            schemaFile: `${provider.name}/${schema.file}`,
            casingMismatches,
            missingInSpec,
            missingInDto,
          });
        }
      }
    }
  }

  return { routeDrift, dtoDrift };
}

export function traceServiceFlow(repoDirs, { entry = null, maxDepth = 12, externalConfigPattern = null } = {}) {
  const normalizedRepos = [...new Set(
    (Array.isArray(repoDirs) ? repoDirs : [repoDirs])
      .flatMap((r) => String(r || "").split(","))
      .map((r) => r.trim())
      .filter(Boolean)
      .map((r) => resolve(r)),
  )].filter((r) => existsSync(r));

  const externalConfigRe = compileExternalConfigRegex(externalConfigPattern);
  const services = normalizedRepos.map((dir) => scanRepository(dir, externalConfigRe));
  // Reconcile docker-compose aliases and ports across all scanned repos
  for (const svc of services) {
    for (const cs of svc.composeServices) {
      const csAliasNorm = normalizeToken(cs.alias);
      const csContainerNorm = normalizeToken(cs.containerName);
      const csCtxNorm = normalizeToken(cs.context ? basename(cs.context) : "");
      for (const target of services) {
        const tNorm = normalizeToken(target.name);
        const isMatch =
          (csCtxNorm && csCtxNorm === tNorm) ||
          (csAliasNorm.length >= 4 && (csAliasNorm.includes(tNorm) || tNorm.includes(csAliasNorm))) ||
          (csContainerNorm.length >= 4 && (csContainerNorm.includes(tNorm) || tNorm.includes(csContainerNorm)));
        if (!isMatch) continue;
        if (!target.aliases.includes(cs.alias)) target.aliases.push(cs.alias);
        if (cs.containerName && !target.aliases.includes(cs.containerName)) target.aliases.push(cs.containerName);
        for (const p of cs.ports) {
          if (!target.ports.includes(p)) target.ports.push(p);
        }
      }
    }
  }
  const edges = [];
  const unresolvedHttp = [];
  const channelMap = new Map();

  for (const svc of services) {
    for (const call of svc.outboundHttp) {
      const resolved = resolveHttpTargetService(call, svc, services);
      if (resolved) {
        edges.push({
          kind: "http",
          from: svc.name,
          to: resolved.service,
          detail: `${call.method} ${call.target} (${resolved.match})`,
          file: `${svc.name}/${call.file}:${call.line}`,
        });
      } else {
        unresolvedHttp.push({
          service: svc.name,
          method: call.method,
          target: call.target,
          file: `${svc.name}/${call.file}:${call.line}`,
        });
      }
    }
    for (const msg of svc.messaging) {
      const key = `${msg.broker}:${msg.channel}`;
      if (!channelMap.has(key)) channelMap.set(key, { broker: msg.broker, channel: msg.channel, producers: [], consumers: [] });
      const entryObj = channelMap.get(key);
      if (msg.role === "producer") entryObj.producers.push({ service: svc.name, file: `${svc.name}/${msg.file}:${msg.line}` });
      else entryObj.consumers.push({ service: svc.name, file: `${svc.name}/${msg.file}:${msg.line}` });
    }
  }

  const orphanChannels = [];
  for (const ch of channelMap.values()) {
    if (ch.producers.length > 0 && ch.consumers.length > 0) {
      for (const p of ch.producers) {
        for (const c of ch.consumers) {
          edges.push({
            kind: ch.broker,
            from: p.service,
            to: c.service,
            detail: `${ch.broker}:${ch.channel}`,
            file: `${p.file} -> ${c.file}`,
          });
        }
      }
    } else if (ch.producers.length > 0) {
      orphanChannels.push({ broker: ch.broker, channel: ch.channel, role: "producer-only", services: [...new Set(ch.producers.map((p) => p.service))] });
    } else if (ch.consumers.length > 0) {
      orphanChannels.push({ broker: ch.broker, channel: ch.channel, role: "consumer-only", services: [...new Set(ch.consumers.map((c) => c.service))] });
    }
  }

  const cycles = detectCycles(edges, maxDepth);
  const openApiParity = computeOpenApiParity(services);
  const opportunities = [];

  const allTfms = [...new Set(services.flatMap((s) => s.targetFrameworks))].sort();
  if (allTfms.length > 1) {
    opportunities.push(`Mixed .NET TargetFrameworks detected (${allTfms.join(", ")}): verify OpenAPI/serialization/DTO parity across versions.`);
  }
  if (cycles.length > 0) {
    opportunities.push(`Detected ${cycles.length} cross-service cycle(s) / ping-pong path(s): inspect for circular dependency, latency amplification, and loop guards.`);
  }
  const fanOutSvcs = services.filter((s) => s.outboundHttp.length >= 3).map((s) => `${s.name} (${s.outboundHttp.length})`);
  if (fanOutSvcs.length > 0) {
    opportunities.push(`High outbound HTTP fan-out in ${fanOutSvcs.join(", ")}: evaluate parallelization (Promise.allSettled / Task.WhenAll), caching, timeouts, and circuit breakers.`);
  }
  const noResilience = services
    .filter((s) => (s.outboundHttp.length > 0 || s.messaging.some((m) => m.role === "consumer")) && !s.signals.resilience)
    .map((s) => s.name);
  if (noResilience.length > 0) {
    opportunities.push(`No timeout/retry/DLQ/circuit-breaker signal detected in ${noResilience.join(", ")}: verify resilience policies (Polly / AddStandardResilienceHandler / DLQ).`);
  }
  const noCorrelation = services
    .filter((s) => s.outboundHttp.length >= 2 && !s.signals.correlation)
    .map((s) => s.name);
  if (noCorrelation.length > 0) {
    opportunities.push(`No correlation/trace header signal (x-correlation-id / traceparent) detected in ${noCorrelation.join(", ")}: verify distributed tracing propagation.`);
  }
  if (orphanChannels.length > 0) {
    opportunities.push(`${orphanChannels.length} messaging channel(s) have only producer or only consumer in scanned repos: check sibling repos or mark UNVERIFIED (not in scope).`);
  }
  if (openApiParity.routeDrift.length > 0 || openApiParity.dtoDrift.length > 0) {
    opportunities.push(`OpenAPI/DTO parity drift detected (${openApiParity.routeDrift.length} route mismatch(es), ${openApiParity.dtoDrift.length} DTO/schema mismatch(es)): align contracts before release.`);
  }
  const extSecretSvcs = services.filter((s) => s.signals.externalSecrets).map((s) => s.name);
  if (extSecretSvcs.length > 0) {
    opportunities.push(`External secret store detected in ${extSecretSvcs.join(", ")}: local appsettings*.json / .env.example may be stubbed or stale — verify runtime config in the dedicated config repo or mark secret-backed values UNVERIFIED (external secret store).`);
  }
  const stubbedSvcs = services.filter((s) => (s.stubConfigKeys?.length ?? 0) > 0);
  if (stubbedSvcs.length > 0) {
    const details = stubbedSvcs.map((s) => `${s.name} (${s.stubConfigKeys.slice(0, 3).join(", ")}${s.stubConfigKeys.length > 3 ? ", ..." : ""})`).join("; ");
    opportunities.push(`Stubbed/empty endpoint config keys detected in ${details}: local appsettings*.json may be overridden by an external config repo or secret store — mark runtime values UNVERIFIED.`);
  }

  return {
    entry,
    repoDirs: normalizedRepos,
    services,
    edges,
    cycles,
    orphanChannels,
    unresolvedHttp,
    openApiParity,
    opportunities,
  };
}

export function formatServiceFlowSummary(report, { detail = false, openapi = false } = {}) {
  const lines = [
    `# Multi-Service Flow Summary (${report.services.length} repo${report.services.length === 1 ? "" : "s"})`,
  ];
  if (report.entry) lines.push(`- **Entry service:** \`${report.entry}\``);
  lines.push(
    "",
    "| Service | Stack / TFM | Capabilities | Endpoints | Outbound HTTP | Messaging | Jobs | Resilience | Headers |",
    "| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |",
  );
  for (const s of report.services) {
    const stackStr = [...s.stacks, ...s.targetFrameworks].join(", ") || "Unknown";
    const capStr = s.capabilities.join(", ") || "HTTP";
    const resStr = s.signals?.resilience ? "yes" : "UNVERIFIED";
    const hdrs = [];
    if (s.signals?.correlation) hdrs.push("corr");
    if (s.signals?.authHeader) hdrs.push("auth");
    if (s.signals?.idempotency) hdrs.push("idemp");
    lines.push(
      `| \`${s.name}\` | ${stackStr} | ${capStr} | ${s.endpoints.length} | ${s.outboundHttp.length} | ${s.messaging.length} | ${s.jobs.length} | ${resStr} | ${hdrs.join("/") || "-"} |`,
    );
  }

  lines.push("", `## Cross-Service Edges (${report.edges.length})`);
  if (report.edges.length === 0) {
    lines.push("- None resolved automatically (check unresolved HTTP targets and orphan messaging channels below).");
  } else {
    for (const e of report.edges.slice(0, 40)) {
      lines.push(`- **[${e.kind}]** \`${e.from}\` -> \`${e.to}\` — \`${e.detail}\` (\`${e.file}\`)`);
    }
    if (report.edges.length > 40) {
      lines.push(`- _(+${report.edges.length - 40} more edges — run with \`--json\` for the complete graph)_`);
    }
  }

  lines.push("", `## Cycles / Ping-Pong (${report.cycles.length})`);
  if (report.cycles.length === 0) lines.push("- None detected.");
  else for (const c of report.cycles) lines.push(`- \`${c.join(" -> ")}\``);

  if (report.orphanChannels.length > 0) {
    lines.push("", `## Orphan Messaging Channels (${report.orphanChannels.length})`);
    for (const ch of report.orphanChannels.slice(0, 20)) {
      lines.push(`- **[${ch.broker}]** \`${ch.channel}\` (${ch.role} in ${ch.services.map((s) => `\`${s}\``).join(", ")})`);
    }
    if (report.orphanChannels.length > 20) {
      lines.push(`- _(+${report.orphanChannels.length - 20} more channels — run with \`--json\`)_`);
    }
  }

  if (report.unresolvedHttp.length > 0) {
    lines.push("", `## Unresolved Outbound HTTP / Env Targets (${report.unresolvedHttp.length})`);
    for (const u of report.unresolvedHttp.slice(0, 20)) {
      lines.push(`- \`${u.service}\`: \`${u.method} ${u.target}\` (\`${u.file}\`)`);
    }
    if (report.unresolvedHttp.length > 20) {
      lines.push(`- _(+${report.unresolvedHttp.length - 20} more unresolved targets — run with \`--json\`)_`);
    }
  }

  const routeDrift = report.openApiParity?.routeDrift || [];
  const dtoDrift = report.openApiParity?.dtoDrift || [];
  if (openapi || routeDrift.length > 0 || dtoDrift.length > 0) {
    lines.push("", `## OpenAPI / DTO Contract Parity (${routeDrift.length} route, ${dtoDrift.length} DTO)`);
    if (routeDrift.length === 0 && dtoDrift.length === 0) {
      lines.push("- No route or DTO/schema mismatches detected.");
    } else {
      for (const rd of routeDrift.slice(0, 20)) {
        lines.push(`- **[${rd.kind}]** \`${rd.service}\`: \`${rd.endpoint}\` (\`${rd.file}\`)`);
      }
      if (routeDrift.length > 20) lines.push(`- _(+${routeDrift.length - 20} more route mismatches — run with \`--json\`)_`);
      for (const dd of dtoDrift.slice(0, 15)) {
        const parts = [];
        if (dd.casingMismatches.length > 0) parts.push(`casing: ${dd.casingMismatches.join(", ")}`);
        if (dd.missingInSpec.length > 0) parts.push(`dto-only: ${dd.missingInSpec.join(", ")}`);
        if (dd.missingInDto.length > 0) parts.push(`spec-only: ${dd.missingInDto.join(", ")}`);
        lines.push(`- **[dto-drift]** \`${dd.consumer}/${dd.dto}\` vs \`${dd.provider}/${dd.schema}\` — ${parts.join(" | ")}`);
      }
      if (dtoDrift.length > 15) lines.push(`- _(+${dtoDrift.length - 15} more DTO mismatches — run with \`--json\`)_`);
    }
  }

  if (detail) {
    lines.push("", "## Service Details");
    for (const s of report.services) {
      lines.push(`### \`${s.name}\``);
      if (s.endpoints.length > 0) {
        lines.push(`- **Endpoints:** ${s.endpoints.slice(0, 15).map((e) => `\`${e.method} ${e.path}\``).join(", ")}${s.endpoints.length > 15 ? ` _(+${s.endpoints.length - 15} more)_` : ""}`);
      }
      if (s.jobs.length > 0) {
        lines.push(`- **Jobs:** ${s.jobs.slice(0, 10).map((j) => `\`${j.kind}:${j.name}\``).join(", ")}${s.jobs.length > 10 ? ` _(+${s.jobs.length - 10} more)_` : ""}`);
      }
    }
  }

  if (report.opportunities.length > 0) {
    lines.push("", "## Deterministic Gaps & Opportunities");
    for (const op of report.opportunities) lines.push(`- ${op}`);
  }

  return lines.join("\n");
}

function getAllFlags(args, flag) {
  const out = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === flag && args[i + 1]) {
      out.push(args[i + 1]);
      i += 1;
    }
  }
  return out;
}

function getFlag(args, flag) {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : null;
}

function main(argv = process.argv.slice(2)) {
  const repos = getAllFlags(argv, "--repo");
  const entry = getFlag(argv, "--entry");
  const asJson = argv.includes("--json");
  const detail = argv.includes("--detail");
  const openapi = argv.includes("--openapi");
  const externalConfigPattern = getFlag(argv, "--external-config-pattern");
  const maxDepthRaw = getFlag(argv, "--max-depth");
  const maxDepth = maxDepthRaw ? Math.max(1, Number.parseInt(maxDepthRaw, 10) || 12) : 12;

  if (repos.length === 0) {
    console.error("Usage: node scripts/trace-service-flow.mjs --repo <dir> [--repo <dir2>...] [--entry <name>] [--detail] [--openapi] [--external-config-pattern <regex>] [--summary] [--json]");
    process.exit(1);
  }

  const report = traceServiceFlow(repos, { entry, maxDepth, externalConfigPattern });
  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatServiceFlowSummary(report, { detail, openapi }));
  }
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const self = resolve(fileURLToPath(import.meta.url));
  const arg = resolve(process.argv[1]);
  return process.platform === "win32" ? self.toLowerCase() === arg.toLowerCase() : self === arg;
})();

if (isMain) main();
