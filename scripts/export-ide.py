#!/usr/bin/env python3
"""Export federated-ai-skills into IDE-specific instruction/skill formats.

Supports standalone single-repo usage and federated-ai-workspace integration.
Targets: copilot, cursor, antigravity
"""

from __future__ import annotations

import argparse
import importlib.util
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CHECK_CTX_PATH = Path(__file__).resolve().parent / "check-context.py"
_SPEC = importlib.util.spec_from_file_location("check_context", CHECK_CTX_PATH)
assert _SPEC and _SPEC.loader
_CC = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(_CC)

PLACEHOLDER_RE = re.compile(r"\{\{([A-Z0-9_]+)\}\}")


def resolve_body(body: str, fm: dict, context_values: dict[str, str]) -> str:
    defaults = {
        item["key"]: item["default"]
        for item in fm.get("context_contract", {}).get("optional", [])
        if "default" in item
    }

    def _replace(match: re.Match[str]) -> str:
        key = match.group(1)
        if key in context_values and context_values[key].strip():
            return context_values[key]
        if key in defaults:
            return defaults[key]
        return match.group(0)

    return PLACEHOLDER_RE.sub(_replace, body).strip()


def export_artifacts(target: str, out_dir: Path, context_values: dict[str, str], root: Path = ROOT) -> list[Path]:
    written: list[Path] = []
    skill_files = sorted((root / "skills").glob("*/SKILL.md"))
    agent_files = sorted((root / "agents").glob("*.md"))

    if target == "copilot":
        dest = out_dir / ".github" / "copilot-instructions.md"
        dest.parent.mkdir(parents=True, exist_ok=True)
        chunks = ["# Repository AI Instructions (Exported from federated-ai-skills)\n"]
        for path in skill_files + agent_files:
            fm, body = _CC._VR.parse_frontmatter(path.read_text(encoding="utf-8"))
            resolved = resolve_body(body, fm, context_values)
            chunks.append(f"\n---\n\n<!-- source: {path.relative_to(root).as_posix()} -->\n\n{resolved}\n")
        dest.write_text("\n".join(chunks), encoding="utf-8")
        written.append(dest)
        return written

    if target == "cursor":
        rules_dir = out_dir / ".cursor" / "rules"
        rules_dir.mkdir(parents=True, exist_ok=True)
        for path in skill_files + agent_files:
            fm, body = _CC._VR.parse_frontmatter(path.read_text(encoding="utf-8"))
            name = fm["name"]
            resolved = resolve_body(body, fm, context_values)
            dest = rules_dir / f"{name}.mdc"
            mdc = f"---\ndescription: {name} ({fm.get('layer', 'public-core')})\nalwaysApply: false\n---\n\n{resolved}\n"
            dest.write_text(mdc, encoding="utf-8")
            written.append(dest)
        return written

    if target == "antigravity":
        for path in skill_files:
            fm, body = _CC._VR.parse_frontmatter(path.read_text(encoding="utf-8"))
            name = fm["name"]
            dest = out_dir / ".agent" / "skills" / name / "SKILL.md"
            dest.parent.mkdir(parents=True, exist_ok=True)
            resolved = resolve_body(body, fm, context_values)
            dest.write_text(f"---\nname: {name}\ndescription: Exported skill {name}\n---\n\n{resolved}\n", encoding="utf-8")
            written.append(dest)
        for path in agent_files:
            fm, body = _CC._VR.parse_frontmatter(path.read_text(encoding="utf-8"))
            name = fm["name"]
            dest = out_dir / ".agent" / "agents" / f"{name}.md"
            dest.parent.mkdir(parents=True, exist_ok=True)
            resolved = resolve_body(body, fm, context_values)
            dest.write_text(f"{resolved}\n", encoding="utf-8")
            written.append(dest)
        return written

    raise ValueError(f"Unsupported target: {target}")


def export_mcp_config(out_dir: Path, root: Path = ROOT) -> Path:
    import json

    example_path = root / "mcps" / "mcp-config.example.json"
    cfg = json.loads(example_path.read_text(encoding="utf-8"))
    for server in cfg.get("mcpServers", {}).values():
        args = server.get("args", [])
        server["args"] = [(root / arg).as_posix() if arg.startswith("mcps/") else arg for arg in args]

    dest = out_dir / ".mcp.json"
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(json.dumps(cfg, indent=2) + "\n", encoding="utf-8")
    return dest


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Export skills and agents to IDE-specific formats.")
    parser.add_argument("--target", choices=["copilot", "cursor", "antigravity"], required=True)
    parser.add_argument("--out-dir", required=True, help="Target repository root directory.")
    parser.add_argument("--context", help="Optional path to local context YAML for placeholder substitution.")
    parser.add_argument("--include-mcp", action="store_true", help="Also generate .mcp.json pointing to bundled MCP servers.")
    args = parser.parse_args(argv)

    context_values: dict[str, str] = {}
    if args.context:
        ctx_path = Path(args.context)
        if not ctx_path.is_file():
            print(f"ERROR: Context file not found: {ctx_path}", file=sys.stderr)
            return 1
        context_values = _CC.parse_context_yaml(ctx_path)

    out_dir = Path(args.out_dir)
    written = export_artifacts(args.target, out_dir, context_values)
    if args.include_mcp:
        written.append(export_mcp_config(out_dir))
    print(f"Exported {len(written)} file(s) for target '{args.target}'.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
