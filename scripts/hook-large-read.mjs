/**
 * Zero-dependency O(1)-memory guard preventing unranged full-file reads and raw
 * unpiped shell dumps on large files (> FEDERATED_READ_MAX_LINES, default 500).
 *
 * Extracted from scripts/hook-guard.mjs to keep the main lifecycle hook cohesive.
 */

import { closeSync, openSync, readSync, statSync } from "node:fs";
import { basename, extname, isAbsolute, relative, resolve } from "node:path";
import { debugFailOpen } from "./shared-utils.mjs";

export const DEFAULT_READ_MAX_LINES = 500;

const CODE_EXTS = new Set([".cs", ".vb", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".java", ".kt", ".kts", ".scala", ".py", ".go", ".rs", ".rb", ".php", ".swift", ".dart", ".c", ".cpp", ".cc"]);
const RAW_SHELL_READ_RE =
  /^\s*(?:cat|type|get-content|gc)\s+(?:(?:"([^"]+)")|(?:'([^']+)')|([^\s|;&]+))\s*$/i;
const RANGE_KEYS = [
  "StartLine",
  "EndLine",
  "startLine",
  "endLine",
  "start_line",
  "end_line",
  "offset",
  "limit",
  "view_range",
  "lines",
  "lineRange",
];

export function getReadMaxLines(env = process.env) {
  const raw = env.FEDERATED_READ_MAX_LINES;
  if (raw === undefined || raw === "") return DEFAULT_READ_MAX_LINES;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_READ_MAX_LINES;
}

export function isFileReadTool(toolName) {
  return /^(?:view_file|read_file|get_file|get_file_contents|read|view)$/i.test(toolName);
}

export function hasReadRange(args) {
  if (!args || typeof args !== "object") return false;
  return RANGE_KEYS.some((k) => args[k] !== undefined && args[k] !== null && args[k] !== "");
}

export function exceedsLineThreshold(filePath, maxLines) {
  if (maxLines <= 0) return false;
  let fd;
  try {
    const st = statSync(filePath);
    if (!st.isFile() || st.size === 0) return false;
    fd = openSync(filePath, "r");
    const buf = Buffer.allocUnsafe(65536);
    let newlines = 0;
    let totalBytes = 0;
    let firstChunk = true;
    while (totalBytes < 2 * 1024 * 1024) {
      const read = readSync(fd, buf, 0, buf.length, null);
      if (read <= 0) break;
      if (firstChunk) {
        firstChunk = false;
        if (buf.subarray(0, Math.min(read, 1024)).includes(0)) return false;
      }
      for (let i = 0; i < read; i += 1) {
        if (buf[i] === 10) {
          newlines += 1;
          if (newlines > maxLines) return true;
        }
      }
      totalBytes += read;
    }
    return newlines > maxLines;
  } catch (err) {
    debugFailOpen("hook-large-read:catch1", err);
    return false;
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch (err) {
        debugFailOpen("hook-large-read:catch2", err);
        // Ignore close errors on non-critical guard.
      }
    }
  }
}

function formatDisplayPath(targetPath, workspaceRoot) {
  if (workspaceRoot) {
    const rel = relative(resolve(workspaceRoot), resolve(targetPath)).replaceAll("\\", "/");
    if (rel && !rel.startsWith("..") && !isAbsolute(rel)) return rel;
  }
  return basename(targetPath);
}

export function buildLargeReadHint(targetPath, maxLines, workspaceRoot = null) {
  const ext = extname(targetPath).toLowerCase();
  const display = formatDisplayPath(targetPath, workspaceRoot);
  if (ext === ".sql" || ext === ".prc" || ext === ".proc") {
    return `BLOCKED by federated-large-read-guard: '${display}' exceeds ${maxLines} lines. Run 'node ~/.agents/scripts/analyze-sql-proc.mjs "${display}" --trace --summary' first, or read a targeted line range (StartLine/EndLine or offset/limit).`;
  }
  if (ext === ".log" || ext === ".out") {
    return `BLOCKED by federated-large-read-guard: '${display}' exceeds ${maxLines} lines. Run 'node ~/.agents/scripts/log-digest.mjs "${display}"' or read the tail (e.g., tail -n 100 / Get-Content -Tail 100).`;
  }
  if (ext === ".json") {
    return `BLOCKED by federated-large-read-guard: '${display}' exceeds ${maxLines} lines. Use 'rg'/'diff-contracts.mjs' or pass a targeted line range (StartLine/EndLine or offset/limit).`;
  }
  if (CODE_EXTS.has(ext)) {
    return `BLOCKED by federated-large-read-guard: '${display}' exceeds ${maxLines} lines. Use 'rg'/'grep' to locate the symbol, then read a targeted range (StartLine/EndLine or offset/limit) — or run 'node ~/.agents/scripts/scan-god-classes.mjs' for structure.`;
  }
  return `BLOCKED by federated-large-read-guard: '${display}' exceeds ${maxLines} lines. Pass a targeted line range (StartLine/EndLine or offset/limit) or use 'rg'/'grep'.`;
}

export function checkLargeShellRead(command, workspaceRoot, maxLines) {
  if (!command || maxLines <= 0) return null;
  if (/[|;&]/.test(command)) return null;
  const match = RAW_SHELL_READ_RE.exec(command);
  if (!match) return null;
  const rawFile = match[1] || match[2] || match[3];
  if (!rawFile || rawFile.startsWith("-")) return null;
  const targetPath = isAbsolute(rawFile) ? resolve(rawFile) : resolve(workspaceRoot, rawFile);
  if (!exceedsLineThreshold(targetPath, maxLines)) return null;
  return {
    guard: "large-read-guard",
    decision: "deny",
    reason: buildLargeReadHint(targetPath, maxLines, workspaceRoot),
  };
}

if (process.argv[1] && (await import("node:path")).resolve(process.argv[1]).toLowerCase() === (await import("node:url")).fileURLToPath(import.meta.url).toLowerCase()) {
  console.error("Internal helper module. Run: node scripts/hook-guard.mjs");
  process.exit(1);
}
