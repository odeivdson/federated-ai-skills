import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Shared utilities for stdio MCP servers.
 * All logs write strictly to stderr so stdout remains reserved for JSON-RPC frames.
 */

export function loadDotEnvIfPresent(candidatePaths: string[] = [resolve(process.cwd(), ".env"), resolve(process.cwd(), "mcps/.env")]): void {
  for (const envPath of candidatePaths) {
    if (!existsSync(envPath)) continue;
    const content = readFileSync(envPath, "utf8");
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#") || !line.includes("=")) continue;
      const eqIdx = line.indexOf("=");
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
    break;
  }
}

export function logInfo(service: string, message: string, meta?: Record<string, unknown>): void {
  const payload = { level: "info", service, message, ...(meta ?? {}), timestamp: new Date().toISOString() };
  process.stderr.write(`${JSON.stringify(payload)}\n`);
}

export function logError(service: string, message: string, error?: unknown): void {
  const errMsg = error instanceof Error ? error.message : String(error ?? "");
  const payload = { level: "error", service, message, error: errMsg, timestamp: new Date().toISOString() };
  process.stderr.write(`${JSON.stringify(payload)}\n`);
}

export function requireEnv(name: string): string {
  const val = process.env[name]?.trim();
  if (!val) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return val;
}

export function optionalBool(name: string, fallback = false): boolean {
  const val = process.env[name]?.trim().toLowerCase();
  if (!val) return fallback;
  return val === "true" || val === "1" || val === "yes";
}

export function optionalInt(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function toToolTextResult(
  data: unknown,
  maxChars = optionalInt("MCP_MAX_OUTPUT_CHARS", 16000),
): { content: Array<{ type: "text"; text: string }> } {
  const serialized = JSON.stringify(data);
  if (serialized.length <= maxChars) {
    return {
      content: [{ type: "text", text: serialized }],
    };
  }

  const envelope = JSON.stringify({
    truncated: true,
    originalChars: serialized.length,
    maxChars,
    preview: serialized.slice(0, maxChars),
  });
  return {
    content: [{ type: "text", text: envelope }],
  };
}

export function toToolErrorResult(message: string): {
  isError: true;
  content: Array<{ type: "text"; text: string }>;
} {
  return {
    isError: true,
    content: [{ type: "text", text: message }],
  };
}
