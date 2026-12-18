import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Shared utilities for stdio MCP servers.
 * All logs write strictly to stderr so stdout remains reserved for JSON-RPC frames.
 */

const __sharedDir = dirname(fileURLToPath(import.meta.url));

export function loadDotEnvIfPresent(
  candidatePaths: string[] = [
    resolve(process.cwd(), ".env"),
    resolve(process.cwd(), "mcps/.env"),
    resolve(__sharedDir, "../../../.env"),
  ],
): void {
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

  if (data && typeof data === "object" && !Array.isArray(data)) {
    const clone: Record<string, unknown> = { ...(data as Record<string, unknown>), truncated: true };
    const arrayKeys = Object.keys(clone).filter((k) => Array.isArray(clone[k]));
    if (arrayKeys.length > 0) {
      const targetKey = arrayKeys.sort((a, b) => (clone[b] as unknown[]).length - (clone[a] as unknown[]).length)[0];
      let arr = [...(clone[targetKey] as unknown[])];
      while (arr.length > 0) {
        arr = arr.slice(0, Math.max(0, Math.floor(arr.length / 2)));
        clone[targetKey] = arr;
        const candidate = JSON.stringify(clone);
        if (candidate.length <= maxChars) {
          return { content: [{ type: "text", text: candidate }] };
        }
      }
    }
  }

  const previewLimit = Math.max(0, maxChars - 120);
  const envelope = JSON.stringify({
    truncated: true,
    originalChars: serialized.length,
    maxChars,
    preview: serialized.slice(0, previewLimit),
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

export function assertSafeHttpUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  const isLocal = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1" || parsed.hostname === "::1";
  if (parsed.protocol !== "https:" && !isLocal && !optionalBool("ALLOW_INSECURE_HTTP", false)) {
    throw new Error(`Insecure HTTP URL blocked (${parsed.origin}). Use https:// or set ALLOW_INSECURE_HTTP=true.`);
  }
  return rawUrl;
}

export function sanitizeHttpErrorText(text: string, maxLen = 300): string {
  return maskSensitiveText(
    text
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
  ).slice(0, maxLen);
}

export function maskSensitiveText(text: string): string {
  return text
    .replace(/\b(Bearer|Basic|ApiKey|Api-Token)\s+[A-Za-z0-9._+/=-]+/gi, "$1 [REDACTED]")
    .replace(/("(?:password|passwd|pwd|secret|token|apiKey|api_key|cpf)"\s*:\s*)"[^"]*"/gi, '$1"[REDACTED]"')
    .replace(/\b(password|passwd|pwd|secret|token|apiKey|api_key)=([^\s&;]+)/gi, "$1=[REDACTED]")
    .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, "[REDACTED_CPF]");
}

function parseRetryAfterMs(headerVal: string | null): number | null {
  if (!headerVal) return null;
  const sec = Number.parseInt(headerVal, 10);
  if (Number.isFinite(sec) && sec > 0) return Math.min(sec * 1000, 5000);
  const targetMs = Date.parse(headerVal);
  if (!Number.isNaN(targetMs)) {
    const delta = targetMs - Date.now();
    if (delta > 0) return Math.min(delta, 5000);
  }
  return null;
}

export async function fetchJsonWithRetry<T>(
  url: string,
  init: RequestInit & { timeoutMs?: number; maxRetries?: number } = {},
): Promise<T> {
  assertSafeHttpUrl(url);
  const timeoutMs = init.timeoutMs ?? 10000;
  const maxRetries = init.maxRetries ?? 2;
  const retryStatuses = new Set([429, 502, 503]);

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let resp: Response;
    try {
      resp = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err);
      const isTransient = /TimeoutError|AbortError|ECONNRESET|ETIMEDOUT|fetch failed/i.test(msg);
      if (isTransient && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
        continue;
      }
      throw err;
    }

    if (retryStatuses.has(resp.status) && attempt < maxRetries) {
      const delayMs = parseRetryAfterMs(resp.headers.get("retry-after")) ?? 300 * (attempt + 1);
      await new Promise((r) => setTimeout(r, delayMs));
      continue;
    }

    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      throw new Error(`HTTP ${resp.status} ${resp.statusText}: ${sanitizeHttpErrorText(errText)}`);
    }

    if (resp.status === 204) {
      return undefined as T;
    }
    return (await resp.json()) as T;
  }

  throw new Error("Unexpected retry loop termination.");
}

export function registerGracefulShutdown(serviceName: string, cleanup: () => Promise<void> | void): void {
  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logInfo(serviceName, `Received ${signal}, shutting down gracefully`);
    try {
      await cleanup();
    } catch (err) {
      logError(serviceName, "Error during shutdown", err);
    }
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("unhandledRejection", (reason) => {
    logError(serviceName, "Unhandled promise rejection", reason);
  });
}
