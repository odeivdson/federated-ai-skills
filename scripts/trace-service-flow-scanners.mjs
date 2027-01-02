/**
 * Config, manifest, infrastructure, OpenAPI, and signal scanners
 * extracted from scripts/trace-service-flow.mjs (zero external dependencies).
 */

const RESILIENCE_RE = /\b(?:AddStandardResilienceHandler|AddResilienceHandler|Polly|WaitAndRetry|CircuitBreaker|circuitBreaker|dead[-_]?letter|x-dead-letter|dlq|axios-retry|retryAttempts|timeout\s*[:=])\b/i;
const CORRELATION_RE = /\b(?:x-correlation-id|correlation[-_]?id|traceparent|x-request-id)\b/i;
const AUTH_HEADER_RE = /\b(?:authorization|bearer\s+|x-api-key)\b/i;
const IDEMPOTENCY_RE = /\b(?:x-idempotency-key|idempotency[-_]?key)\b/i;
const EXTERNAL_SECRETS_RE = /\b(?:SecretsManager|AWSSDK\.SecretsManager|secretsmanager|SystemsManager|ExternalSecret|SecretStore|KeyVault|Azure\.Security\.KeyVault|VaultSharp|HashiCorp\.Vault|ssm:GetParameter)\b/i;
const SENSITIVE_KEY_RE = /secret|token|password|passwd|apikey|api_key|connectionstring|credential|privatekey|private_key/i;
const ENDPOINT_KEY_RE = /(?:url|uri|endpoint|baseaddress|host|broker|queue|topic)/i;
const STUB_VALUE_RE = /^(?:|REPLACE_ME|CHANGE_ME|CHANGEME|TODO|TBD|PLACEHOLDER|__[A-Z0-9_]+__|\{\{[^}]+\}\}|<[^>]+>)$/i;

export function matchesExternalSecret(text, externalConfigRe = null) {
  return EXTERNAL_SECRETS_RE.test(text) || Boolean(externalConfigRe?.test(text));
}

export function normalizeRoute(prefix, sub) {
  const clean = (s) => String(s || "").trim().replace(/^\/+|\/+$/g, "");
  const parts = [clean(prefix), clean(sub)].filter(Boolean);
  return parts.length === 0 ? "/" : `/${parts.join("/")}`;
}

export function extractConfigUrls(jsonObj, prefix = "", out = [], stubKeys = null) {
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
        } catch (err) {
          debugFailOpen("trace-service-flow-scanners:36", err);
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

export function scanPackageJson(text, info) {
  let pkg;
  try {
    pkg = JSON.parse(text);
  } catch (err) {
    debugFailOpen("trace-service-flow-scanners:53", err);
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

export function scanCsproj(text, info) {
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

export function scanSignals(text, result, externalConfigRe = null) {
  if (RESILIENCE_RE.test(text)) result.signals.resilience = true;
  if (CORRELATION_RE.test(text)) result.signals.correlation = true;
  if (AUTH_HEADER_RE.test(text)) result.signals.authHeader = true;
  if (IDEMPOTENCY_RE.test(text)) result.signals.idempotency = true;
  if (matchesExternalSecret(text, externalConfigRe)) {
    result.signals.externalSecrets = true;
    result.capabilities.add("ExternalSecrets");
  }
}

export function extractYamlConfigUrls(text, rel, service, externalConfigRe = null) {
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
    } catch (err) {
      debugFailOpen("trace-service-flow-scanners:110", err);
      // Ignore malformed URLs
    }
  }
}

export function extractEnvTemplateUrls(text, rel, service, externalConfigRe = null) {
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
    } catch (err) {
      debugFailOpen("trace-service-flow-scanners:130", err);
      // Ignore malformed URLs
    }
  }
}

export function scanLaunchSettings(jsonObj, service) {
  if (!jsonObj || typeof jsonObj !== "object" || !jsonObj.profiles) return;
  for (const profile of Object.values(jsonObj.profiles)) {
    const urls = String(profile?.applicationUrl || "").split(";");
    for (const raw of urls) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      try {
        const parsed = new URL(trimmed);
        if (parsed.port) service.ports.add(parsed.port);
      } catch (err) {
        debugFailOpen("trace-service-flow-scanners:146", err);
        // Ignore malformed applicationUrl entries
      }
    }
  }
}

export function scanComposeYaml(text, service) {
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

export function scanOpenApi(jsonObj, rel, service) {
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

export function extractTsDtoFields(text, rel, result) {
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


// Extracted shared flow-tracer helpers (#93)
export const FLOW_SKIP_DIRS = new Set(["node_modules",".git","bin","obj","dist","build","coverage",".next",".vs","out","target","packages","__pycache__"]);
export const FLOW_SOURCE_EXTS = new Set([".ts",".js",".mts",".mjs",".cts",".cjs",".cs",".vb"]);
export const FLOW_MAX_FILE_BYTES = 512 * 1024;
export function toPosix(p) { return p.replaceAll("\\", "/"); }
export function getLineNumber(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) { if (text.charCodeAt(i) === 10) line += 1; }
  return line;
}
export function stripCommentsPreserveLines(code) {
  return code.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}
export function parseHttpTarget(rawArg) {
  const trimmed = rawArg.trim();
  const lit = trimmed.match(/^(['"`])([^'"`]+)\1/);
  if (!lit) return { target: trimmed.slice(0, 100), isLiteral: false, dynamicPrefix: "" };
  const value = lit[2];
  const dynMatch = value.match(/^(\$\{[^}]+\})+(.*)$/);
  if (lit[1] === "`" && dynMatch) {
    return { target: value, isLiteral: Boolean(dynMatch[2] && dynMatch[2].startsWith("/")), dynamicPrefix: value.slice(0, value.length - (dynMatch[2]?.length || 0)), pathHint: dynMatch[2] || "" };
  }
  return { target: value, isLiteral: true, dynamicPrefix: "", pathHint: "" };
}

if (process.argv[1] && (await import("node:path")).resolve(process.argv[1]).toLowerCase() === (await import("node:url")).fileURLToPath(import.meta.url).toLowerCase()) {
  console.error("Internal helper module. Run: node scripts/trace-service-flow.mjs");
  process.exit(1);
}
