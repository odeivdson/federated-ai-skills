#!/usr/bin/env node
/**
 * Multi-repo deterministic service flow tracer (zero external dependencies).
 *
 * Scans one or more microservice repositories (NestJS, Node, .NET 8/10 Controllers & Minimal APIs,
 * Kafka, RabbitMQ, and Batch/Worker jobs) and produces a compact Markdown summary (or JSON)
 * of exposed endpoints, outbound HTTP calls, messaging producers/consumers, scheduled jobs,
 * cross-service edges, ping-pong cycles, orphan topics/queues, and unresolved targets.
 *
 * Usage:
 *   node scripts/trace-service-flow.mjs --repo <dir> [--repo <dir2>...] [--entry <name>] [--summary] [--json]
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
        (lower.startsWith("appsettings") && lower.endsWith(".json"));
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

function extractConfigUrls(jsonObj, prefix = "", out = []) {
  if (!jsonObj || typeof jsonObj !== "object") return out;
  for (const [k, v] of Object.entries(jsonObj)) {
    const keyPath = prefix ? `${prefix}:${k}` : k;
    if (typeof v === "string" && /^https?:\/\//i.test(v.trim())) {
      try {
        const parsed = new URL(v.trim());
        out.push({ key: keyPath, origin: parsed.origin, host: parsed.host.toLowerCase() });
      } catch {
        // Ignore malformed URLs
      }
    } else if (v && typeof v === "object" && !Array.isArray(v)) {
      // Skip common secret containers just in case
      if (/secret|token|password|apikey|connectionstring/i.test(k)) continue;
      extractConfigUrls(v, keyPath, out);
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

function scanTypeScriptOrJs(rawText, rel, result) {
  const text = stripCommentsPreserveLines(rawText);

  // 1. NestJS controllers & endpoints
  const ctrlMatch = text.match(/@Controller\s*\(\s*(?:['"`]([^'"`]*)['"`])?\s*\)/);
  if (ctrlMatch) {
    result.stacks.add("NestJS");
    const prefix = ctrlMatch[1] || "";
    const routeRe = /@(Get|Post|Put|Patch|Delete|All)\s*\(\s*(?:['"`]([^'"`]*)['"`])?\s*\)/g;
    for (const m of text.matchAll(routeRe)) {
      result.endpoints.push({
        method: m[1].toUpperCase(),
        path: normalizeRoute(prefix, m[2] || ""),
        file: rel,
        line: getLineNumber(text, m.index ?? 0),
        framework: "NestJS",
      });
    }
  }

  // 2. Outbound HTTP (HttpService / axios / fetch)
  const httpRe = /\b(?:this\.httpService|httpService|this\.http|axios)\s*\.\s*(get|post|put|patch|delete|request)\s*(?:<[^>]*>)?\s*\(\s*([^,\n)]+)/g;
  for (const m of text.matchAll(httpRe)) {
    const rawArg = m[2].trim();
    const lit = rawArg.match(/^['"`]([^'"`]+)['"`]/);
    const target = lit ? lit[1] : rawArg.slice(0, 80);
    result.outboundHttp.push({
      method: m[1].toUpperCase(),
      target,
      isLiteral: Boolean(lit),
      file: rel,
      line: getLineNumber(text, m.index ?? 0),
      kind: "axios/httpService",
    });
  }
  const fetchRe = /\bfetch\s*\(\s*([^,\n)]+)/g;
  for (const m of text.matchAll(fetchRe)) {
    const rawArg = m[1].trim();
    const lit = rawArg.match(/^['"`]([^'"`]+)['"`]/);
    const target = lit ? lit[1] : rawArg.slice(0, 80);
    result.outboundHttp.push({
      method: "FETCH",
      target,
      isLiteral: Boolean(lit),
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
  for (const m of text.matchAll(/\.(?:emit|send)\s*\(\s*['"`]([a-zA-Z0-9._:-]+)['"`]/g)) {
    // Only treat emit/send with dot/dash/colon pattern or inside NestJS microservice client as messaging
    if (/[.:-]/.test(m[1]) && !m[1].startsWith("http") && !m[1].startsWith("/")) {
      result.capabilities.add("Kafka");
      result.messaging.push({ broker: "kafka", role: "producer", channel: m[1], file: rel, line: getLineNumber(text, m.index ?? 0) });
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

function scanDotNet(rawText, rel, result) {
  const text = stripCommentsPreserveLines(rawText);
  const isInterface = /\binterface\s+I[A-Z]\w*/.test(text);

  // 1. Refit interface (outbound HTTP client!) vs ASP.NET Controller (inbound endpoint!)
  if (isInterface && /\[(?:Get|Post|Put|Patch|Delete)\s*\(\s*"[^"]*"\s*\)\]/.test(text)) {
    for (const m of text.matchAll(/\[(Get|Post|Put|Patch|Delete)\s*\(\s*"([^"]+)"\s*\)\]/g)) {
      result.outboundHttp.push({
        method: m[1].toUpperCase(),
        target: m[2],
        isLiteral: true,
        file: rel,
        line: getLineNumber(text, m.index ?? 0),
        kind: "Refit",
      });
    }
  }

  // ASP.NET Controllers
  const ctrlMatch = text.match(/class\s+(\w+)Controller\b/);
  const classRouteMatch = text.match(/\[Route\s*\(\s*"([^"]+)"\s*\)\]/);
  if (ctrlMatch || classRouteMatch) {
    const ctrlName = ctrlMatch ? ctrlMatch[1].toLowerCase() : "";
    let prefix = classRouteMatch ? classRouteMatch[1] : "";
    if (ctrlName) prefix = prefix.replace(/\[controller\]/gi, ctrlName);
    const httpAttrRe = /\[Http(Get|Post|Put|Patch|Delete)(?:\s*\(\s*"([^"]*)"\s*\))?\]/g;
    for (const m of text.matchAll(httpAttrRe)) {
      result.endpoints.push({
        method: m[1].toUpperCase(),
        path: normalizeRoute(prefix, m[2] || ""),
        file: rel,
        line: getLineNumber(text, m.index ?? 0),
        framework: "ASP.NET Controller",
      });
    }
  }

  // ASP.NET Minimal APIs (.NET 8 / .NET 10)
  for (const m of text.matchAll(/\.\s*Map(Get|Post|Put|Patch|Delete)\s*\(\s*"([^"]+)"/g)) {
    result.endpoints.push({
      method: m[1].toUpperCase(),
      path: normalizeRoute("", m[2]),
      file: rel,
      line: getLineNumber(text, m.index ?? 0),
      framework: "Minimal API",
    });
  }

  // 2. Outbound HttpClient calls
  const clientRe = /\b(?:\w*[Cc]lient|_http\w*)\s*\.\s*(Get|Post|Put|Patch|Delete|Send)(?:Async|FromJsonAsync|AsJsonAsync)?\s*(?:<[^>]*>)?\s*\(\s*([^,\n)]+)/g;
  for (const m of text.matchAll(clientRe)) {
    const rawArg = m[2].trim();
    const lit = rawArg.match(/^\$?"([^"]+)"/);
    result.outboundHttp.push({
      method: m[1].toUpperCase(),
      target: lit ? lit[1] : rawArg.slice(0, 80),
      isLiteral: Boolean(lit),
      file: rel,
      line: getLineNumber(text, m.index ?? 0),
      kind: "HttpClient",
    });
  }

  // 3. Kafka (.NET Confluent.Kafka & MassTransit)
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

  // 4. RabbitMQ (.NET RabbitMQ.Client & MassTransit)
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

  // 5. Batch / Worker Services
  for (const m of text.matchAll(/class\s+(\w+)\s*:\s*[^{]*\b(BackgroundService|IHostedService|IJob)\b/g)) {
    result.capabilities.add("Batch/Worker");
    result.jobs.push({ kind: m[2], name: m[1], file: rel, line: getLineNumber(text, m.index ?? 0) });
  }
  for (const m of text.matchAll(/RecurringJob\.AddOrUpdate\s*(?:<[^>]*>)?\s*\(\s*"([^"]+)"/g)) {
    result.capabilities.add("Batch/Worker");
    result.jobs.push({ kind: "Hangfire", name: m[1], file: rel, line: getLineNumber(text, m.index ?? 0) });
  }
}

function scanRepository(repoDir) {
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
  };

  for (const f of files) {
    let text;
    try {
      text = readFileSync(f.full, "utf8");
    } catch {
      continue;
    }
    if (f.name === "package.json") {
      scanPackageJson(text, service);
    } else if (f.name.endsWith(".csproj") || f.name.endsWith(".vbproj")) {
      scanCsproj(text, service);
    } else if (f.name.startsWith("appsettings") && f.name.endsWith(".json")) {
      try {
        extractConfigUrls(JSON.parse(text), "", service.configUrls);
      } catch {
        // Ignore non-strict JSON with comments
      }
    } else if (f.ext === ".cs" || f.ext === ".vb") {
      scanDotNet(text, f.rel, service);
    } else {
      scanTypeScriptOrJs(text, f.rel, service);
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
  };
}

function normalizeToken(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function resolveHttpTargetService(call, sourceService, allServices) {
  const targetLower = call.target.toLowerCase();
  const targetNorm = normalizeToken(call.target);

  for (const other of allServices) {
    if (other.name === sourceService.name) continue;
    const otherNorm = normalizeToken(other.name);
    // Match by service name token in URL or env var/config expression (min length 4 to avoid false hits)
    if (otherNorm.length >= 4 && targetNorm.includes(otherNorm)) {
      return { service: other.name, match: "name-token" };
    }
    // Match by exact endpoint path prefix when literal relative/full path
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

export function traceServiceFlow(repoDirs, { entry = null, maxDepth = 12 } = {}) {
  const normalizedRepos = [...new Set(
    (Array.isArray(repoDirs) ? repoDirs : [repoDirs])
      .flatMap((r) => String(r || "").split(","))
      .map((r) => r.trim())
      .filter(Boolean)
      .map((r) => resolve(r)),
  )].filter((r) => existsSync(r));

  const services = normalizedRepos.map((dir) => scanRepository(dir));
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
  const opportunities = [];

  // Mixed .NET target framework alert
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
  if (orphanChannels.length > 0) {
    opportunities.push(`${orphanChannels.length} messaging channel(s) have only producer or only consumer in scanned repos: check sibling repos or mark UNVERIFIED (not in scope).`);
  }

  return {
    entry,
    repoDirs: normalizedRepos,
    services,
    edges,
    cycles,
    orphanChannels,
    unresolvedHttp,
    opportunities,
  };
}

export function formatServiceFlowSummary(report) {
  const lines = [
    `# Multi-Service Flow Summary (${report.services.length} repo${report.services.length === 1 ? "" : "s"})`,
  ];
  if (report.entry) lines.push(`- **Entry service:** \`${report.entry}\``);
  lines.push(
    "",
    "| Service | Stack / TFM | Capabilities | Endpoints | Outbound HTTP | Messaging | Jobs |",
    "| :--- | :--- | :--- | :---: | :---: | :---: | :---: |",
  );
  for (const s of report.services) {
    const stackStr = [...s.stacks, ...s.targetFrameworks].join(", ") || "Unknown";
    const capStr = s.capabilities.join(", ") || "HTTP";
    lines.push(
      `| \`${s.name}\` | ${stackStr} | ${capStr} | ${s.endpoints.length} | ${s.outboundHttp.length} | ${s.messaging.length} | ${s.jobs.length} |`,
    );
  }

  lines.push("", `## Cross-Service Edges (${report.edges.length})`);
  if (report.edges.length === 0) {
    lines.push("- None resolved automatically (check unresolved HTTP targets and orphan messaging channels below).");
  } else {
    for (const e of report.edges.slice(0, 40)) {
      lines.push(`- **[${e.kind}]** \`${e.from}\` -> \`${e.to}\` — \`${e.detail}\` (\`${e.file}\`)`);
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
  }

  if (report.unresolvedHttp.length > 0) {
    lines.push("", `## Unresolved Outbound HTTP / Env Targets (${report.unresolvedHttp.length})`);
    for (const u of report.unresolvedHttp.slice(0, 20)) {
      lines.push(`- \`${u.service}\`: \`${u.method} ${u.target}\` (\`${u.file}\`)`);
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
  const maxDepthRaw = getFlag(argv, "--max-depth");
  const maxDepth = maxDepthRaw ? Math.max(1, Number.parseInt(maxDepthRaw, 10) || 12) : 12;

  if (repos.length === 0) {
    console.error("Usage: node scripts/trace-service-flow.mjs --repo <dir> [--repo <dir2>...] [--entry <name>] [--summary] [--json]");
    process.exit(1);
  }

  const report = traceServiceFlow(repos, { entry, maxDepth });
  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatServiceFlowSummary(report));
  }
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const self = resolve(fileURLToPath(import.meta.url));
  const arg = resolve(process.argv[1]);
  return process.platform === "win32" ? self.toLowerCase() === arg.toLowerCase() : self === arg;
})();

if (isMain) main();
