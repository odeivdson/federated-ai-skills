/**
 * Markdown summary formatters extracted from scripts/analyze-sql-proc.mjs
 * (zero external dependencies).
 */
import { basename } from "node:path";

export function formatReverseCallersBatchSummary(batch) {
  const lines = [
    `# Reverse Callers Batch Summary (${batch.targets.length} targets, ${batch.mode})`,
    `- **Repos scanned (${batch.repoDirs.length}):** ${batch.repoDirs.map((r) => `\`${basename(r)}\``).join(", ")}`,
    `- **Files indexed once:** ${batch.scannedSqlFiles} SQL, ${batch.scannedAppFiles} app/legacy`,
  ];
  for (const r of batch.results) {
    lines.push(
      "",
      `## \`${r.target}\``,
      `- **SQL (${r.sqlCallers.length}):** ${r.sqlCallers.slice(0, 20).map((c) => `\`${c.file}\` (${c.kind}, x${c.count})`).join(", ") || "None"}`,
      `- **App/Legacy (${r.appCallers.length}):** ${r.appCallers.slice(0, 20).map((c) => `\`${c.file}\` (x${c.count})`).join(", ") || "None"}`,
      `- **Commented (${r.commentedCallers.length}):** ${r.commentedCallers.slice(0, 10).map((c) => `\`${c.file}\``).join(", ") || "None"}`,
      `- **Variants (${r.matchingVariants.length}):** ${r.matchingVariants.slice(0, 15).map((v) => `\`${v}\``).join(", ") || "None"}`,
    );
  }
  return lines.join("\n");
}

export function formatTraceSummary(report) {
  const lines = [
    `# SQL Trace Summary: \`${report.root}\``,
    `- **Entry file:** \`${report.rootFile}\``,
    `- **Repos scanned (${report.repoDirs.length}):** ${report.repoDirs.map((r) => `\`${basename(r)}\``).join(", ")}`,
    `- **Nodes:** ${report.totalNodes} | **Edges:** ${report.totalEdges} | **Depth:** ${report.depthReached}/${report.maxDepth}${report.truncatedByDepth ? " (TRUNCATED)" : ""}`,
  ];
  if (report.cycles.length > 0) {
    lines.push(`- **Cycles (${report.cycles.length}):**`);
    for (const c of report.cycles) lines.push(`  - \`${c.path.join(" -> ")}\``);
  } else {
    lines.push("- **Cycles:** None detected");
  }
  if (report.unresolvedProcs.length > 0) {
    lines.push(`- **Unresolved / \`UNVERIFIED\` (${report.unresolvedProcs.length}):** ${report.unresolvedProcs.slice(0, 20).map((p) => `\`${p}\``).join(", ")}`);
  }
  if (report.sharedTempTables.length > 0) {
    lines.push(`- **Shared \`#temp\` tables (${report.sharedTempTables.length}):** ${report.sharedTempTables.map((t) => `\`${t.name}\` (${t.procs.join(", ")})`).join("; ")}`);
  }
  lines.push(`- **Tables Written (${report.allTablesWritten.length}):** ${report.allTablesWritten.slice(0, 25).map((t) => `\`${t}\``).join(", ") || "None"}`);
  lines.push(`- **Tables Read (${report.allTablesRead.length}):** ${report.allTablesRead.slice(0, 25).map((t) => `\`${t}\``).join(", ") || "None"}`);

  const hotspots = [...report.nodes]
    .filter((n) => n.status === "RESOLVED")
    .sort((a, b) => (b.lineCount + b.calledCount * 20 + b.externalCalls.length * 100) - (a.lineCount + a.calledCount * 20 + a.externalCalls.length * 100))
    .slice(0, 10);
  if (hotspots.length > 0) {
    lines.push("## Top Hotspots");
    for (const h of hotspots) {
      const ext = h.externalCalls.length > 0 ? `, ext=[${h.externalCalls.join(",")}]` : "";
      lines.push(`- \`${h.name}\` (\`${h.file}\`, depth=${h.depth}, lines=${h.lineCount}, calls=${h.calledCount}, tx=${h.counts.transactions}${ext})`);
    }
  }
  if (report.warnings.length > 0) {
    lines.push("## Warnings");
    for (const w of report.warnings) lines.push(`- ${w}`);
  }
  return lines.join("\n");
}

export function formatReverseCallersSummary(report) {
  const lines = [
    `# Reverse Callers Summary: \`${report.target}\` (${report.mode})`,
    `- **Repos scanned (${report.repoDirs.length}):** ${report.repoDirs.map((r) => `\`${basename(r)}\``).join(", ")}`,
    `- **Files scanned:** ${report.scannedSqlFiles} SQL, ${report.scannedAppFiles} app/legacy`,
    `- **SQL callers (${report.sqlCallers.length}):** ${report.sqlCallers.slice(0, 25).map((c) => `\`${c.file}\` (${c.kind}, x${c.count})`).join(", ") || "None"}`,
    `- **App/Legacy callers (${report.appCallers.length}):** ${report.appCallers.slice(0, 25).map((c) => `\`${c.file}\` (x${c.count})`).join(", ") || "None"}`,
    `- **Commented-out SQL mentions (${report.commentedCallers.length}):** ${report.commentedCallers.slice(0, 15).map((c) => `\`${c.file}\``).join(", ") || "None"}`,
    `- **Matching variants (${report.matchingVariants.length}):** ${report.matchingVariants.slice(0, 20).map((v) => `\`${v}\``).join(", ") || "None"}`,
  ];
  return lines.join("\n");
}

if (process.argv[1] && (await import("node:path")).resolve(process.argv[1]).toLowerCase() === (await import("node:url")).fileURLToPath(import.meta.url).toLowerCase()) {
  console.error("Internal helper module. Run: node scripts/analyze-sql-proc.mjs");
  process.exit(1);
}
