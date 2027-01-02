/**
 * Cycle detection, OpenAPI/DTO parity computation, and Markdown summary formatting
 * extracted from scripts/trace-service-flow.mjs (zero external dependencies).
 */

export function detectCycles(edges, maxDepth = 12) {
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

export function normalizeEndpointKey(method, rawPath, normalizeRouteFn) {
  const cleanPath = String(rawPath || "").toLowerCase().replace(/\/:[^/]+/g, "/{param}").replace(/\/\{[^}]+\}/g, "/{param}");
  return `${String(method || "").toUpperCase()} ${normalizeRouteFn("", cleanPath)}`;
}

export function computeOpenApiParity(services, { normalizeRouteFn, normalizeTokenFn }) {
  const routeDrift = [];
  const dtoDrift = [];

  for (const svc of services) {
    if (svc.openapiEndpoints.length === 0) continue;
    const codeSet = new Set(svc.endpoints.map((e) => normalizeEndpointKey(e.method, e.path, normalizeRouteFn)));
    const specSet = new Set(svc.openapiEndpoints.map((e) => normalizeEndpointKey(e.method, e.path, normalizeRouteFn)));
    for (const op of svc.openapiEndpoints) {
      const key = normalizeEndpointKey(op.method, op.path, normalizeRouteFn);
      if (!codeSet.has(key)) {
        routeDrift.push({ service: svc.name, kind: "spec-only", endpoint: `${op.method} ${op.path}`, file: `${svc.name}/${op.file}` });
      }
    }
    for (const ep of svc.endpoints) {
      const key = normalizeEndpointKey(ep.method, ep.path, normalizeRouteFn);
      if (!specSet.has(key)) {
        routeDrift.push({ service: svc.name, kind: "code-only", endpoint: `${ep.method} ${ep.path}`, file: `${svc.name}/${ep.file}:${ep.line}` });
      }
    }
  }

  for (const consumer of services) {
    for (const dto of consumer.dtoFields) {
      const dtoNorm = normalizeTokenFn(dto.name);
      for (const provider of services) {
        if (provider.name === consumer.name || provider.openapiSchemas.length === 0) continue;
        const schema = provider.openapiSchemas.find((s) => normalizeTokenFn(s.name) === dtoNorm);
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

if (process.argv[1] && (await import("node:path")).resolve(process.argv[1]).toLowerCase() === (await import("node:url")).fileURLToPath(import.meta.url).toLowerCase()) {
  console.error("Internal helper module. Run: node scripts/trace-service-flow.mjs");
  process.exit(1);
}
