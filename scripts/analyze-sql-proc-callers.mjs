/**
 * Single-pass reverse caller scanner extracted from scripts/analyze-sql-proc.mjs
 * (zero external dependencies).
 */
import { basename, extname } from "node:path";
import { debugFailOpen } from "./shared-utils.mjs";

export function buildTargetMatcher(target, { prefix = false, bareProcNameFn, escapeRegexFn }) {
  const query = bareProcNameFn(target);
  if (!query) throw new Error("Missing procedure name or prefix for --find-callers.");
  const esc = escapeRegexFn(query);
  return {
    target,
    query,
    execRe: prefix
      ? new RegExp(`\\b(?:EXEC(?:UTE)?|CALL|PERFORM)\\s+(?:@[a-zA-Z0-9_]+\\s*=\\s*)?(?:[a-zA-Z0-9_."\\[\\]]+\\.)?\\[?(${esc}[a-zA-Z0-9_]*)`, "gi")
      : new RegExp(`\\b(?:EXEC(?:UTE)?|CALL|PERFORM)\\s+(?:@[a-zA-Z0-9_]+\\s*=\\s*)?(?:[a-zA-Z0-9_."\\[\\]]+\\.)?\\[?(${esc})\\]?(?![a-zA-Z0-9_])`, "gi"),
    mentionRe: prefix
      ? new RegExp(`(?<![a-zA-Z0-9_])(${esc}[a-zA-Z0-9_]*)`, "gi")
      : new RegExp(`(?<![a-zA-Z0-9_])(${esc})(?![a-zA-Z0-9_])`, "gi"),
    sqlCallers: [],
    appCallers: [],
    commentedCallers: [],
    matchingVariants: [],
  };
}

export function finalizeReverseCallerResult(state, index, prefix) {
  return {
    target: state.target,
    mode: prefix ? "prefix" : "exact",
    repoDir: index.root,
    repoDirs: index.roots,
    scannedSqlFiles: index.sqlFileEntries.length,
    scannedAppFiles: index.appFileEntries.length,
    sqlCallers: state.sqlCallers.sort((a, b) => a.file.localeCompare(b.file)),
    appCallers: state.appCallers.sort((a, b) => a.file.localeCompare(b.file)),
    commentedCallers: state.commentedCallers.sort((a, b) => a.file.localeCompare(b.file)),
    matchingVariants: state.matchingVariants.sort(),
  };
}

export function scanReverseCallersSinglePass(
  targets,
  index,
  {
    prefix = false,
    bareProcNameFn,
    escapeRegexFn,
    readSqlTextWithFallbackFn,
    stripCommentsFn,
    stripVariantSuffixFn,
  } = {},
) {
  const declRe = /\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:PROC(?:EDURE)?|FUNCTION|PACKAGE(?:\s+BODY)?)\s+/i;
  const dynamicLineRe = /\b(?:EXEC(?:UTE)?\s*\(|sp_executesql\b|EXECUTE\s+IMMEDIATE\b|EXECUTE\s+format\b)/i;
  const states = targets.map((t) => buildTargetMatcher(t, { prefix, bareProcNameFn, escapeRegexFn }));

  // Read each SQL file exactly once across all targets (O(1) extra memory)
  for (const entry of index.sqlFileEntries) {
    const relPath = entry.displayPath;
    const rawText = readSqlTextWithFallbackFn(entry.absPath);
    const cleanText = stripCommentsFn(rawText);
    const rawLines = rawText.split(/\r?\n/);
    const cleanLines = cleanText.split(/\r?\n/);
    const fileStem = bareProcNameFn(basename(entry.absPath, extname(entry.absPath)));
    const baseStem = stripVariantSuffixFn(fileStem);

    for (const st of states) {
      const isVariant = prefix
        ? fileStem.startsWith(st.query)
        : fileStem !== st.query &&
          (baseStem === stripVariantSuffixFn(st.query) ||
            fileStem.startsWith(`${st.query}_`) ||
            fileStem.startsWith(`${st.query}-`));
      if (isVariant) st.matchingVariants.push(relPath);

      const directLines = [];
      const dynamicLines = [];
      const refLines = [];
      const commentLines = [];

      for (let i = 0; i < cleanLines.length; i += 1) {
        const l = cleanLines[i];
        const rawLine = rawLines[i] ?? "";
        const isDynamicLine = dynamicLineRe.test(l);
        st.execRe.lastIndex = 0;
        st.mentionRe.lastIndex = 0;
        if (isDynamicLine && st.mentionRe.test(l)) {
          dynamicLines.push(i + 1);
        } else if (st.execRe.test(l)) {
          directLines.push(i + 1);
        } else if (st.mentionRe.test(l) && !declRe.test(l)) {
          if (/['"`]/.test(l)) dynamicLines.push(i + 1);
          else refLines.push(i + 1);
        } else {
          st.mentionRe.lastIndex = 0;
          if (l.trim() !== rawLine.trim() && st.mentionRe.test(rawLine)) {
            commentLines.push(i + 1);
          }
        }
      }

      if (directLines.length > 0 || dynamicLines.length > 0 || refLines.length > 0) {
        st.sqlCallers.push({
          file: relPath,
          directLines: directLines.slice(0, 30),
          dynamicLines: dynamicLines.slice(0, 30),
          referenceLines: refLines.slice(0, 30),
          count: directLines.length + dynamicLines.length + refLines.length,
          kind: directLines.length > 0 ? "direct-exec" : dynamicLines.length > 0 ? "dynamic-sql" : "reference",
        });
      }
      if (commentLines.length > 0) {
        st.commentedCallers.push({ file: relPath, lines: commentLines.slice(0, 20) });
      }
    }
  }

  // Read each app/legacy file exactly once across all targets (O(1) extra memory)
  for (const entry of index.appFileEntries) {
    const relPath = entry.displayPath;
    let text;
    try {
      text = readSqlTextWithFallbackFn(entry.absPath);
    } catch (err) {
      debugFailOpen("analyze-sql-proc-callers:catch1", err);
      continue;
    }
    const lines = text.split(/\r?\n/);
    for (const st of states) {
      const hitLines = [];
      for (let i = 0; i < lines.length; i += 1) {
        st.mentionRe.lastIndex = 0;
        if (st.mentionRe.test(lines[i])) {
          hitLines.push(i + 1);
          if (hitLines.length >= 30) break;
        }
      }
      if (hitLines.length > 0) {
        st.appCallers.push({ file: relPath, lines: hitLines, count: hitLines.length });
      }
    }
  }

  return states.map((st) => finalizeReverseCallerResult(st, index, prefix));
}


// Extracted shared SQL text & naming helpers (#93)
export const SQL_EXEC_IGNORE = new Set(["sp_executesql", "exec", "execute", "immediate", "format", "into", "from"]);
export const SQL_TABLE_IGNORE = new Set([
  "select","where","set","values","into","from","join","inner","left","right","full","outer",
  "cross","on","as","and","or","not","null","case","when","then","else","end","exists","dual",
  "inserted","deleted","updated",
]);
export const SQL_IGNORE_DIRS = new Set([".git", "node_modules", "dist", "bin", "obj", "coverage", ".venv", "__pycache__", ".vs", ".idea"]);
export const APP_CALLER_EXTS = new Set([".frm", ".bas", ".cls", ".ctl", ".dsr", ".vb", ".cs", ".java", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".py", ".go"]);
export const VARIANT_SUFFIX_RE = /(?:[_-](?:alfa|alpha|beta|v\d+|new|novo|old|bkp|bak|copy|tmp))$/i;

if (process.argv[1] && (await import("node:path")).resolve(process.argv[1]).toLowerCase() === (await import("node:url")).fileURLToPath(import.meta.url).toLowerCase()) {
  console.error("Internal helper module. Run: node scripts/analyze-sql-proc.mjs");
  process.exit(1);
}
