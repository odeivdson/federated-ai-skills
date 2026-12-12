#!/usr/bin/env python3
"""Deterministic context-binding checker for standalone and federated-ai-workspace usage.

Validates a local context YAML file against the context_contract of all skills and agents.
"""

from __future__ import annotations

import argparse
import importlib.util
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VALIDATOR_PATH = Path(__file__).resolve().parent / "validate-repo.py"
_SPEC = importlib.util.spec_from_file_location("validate_repo", VALIDATOR_PATH)
assert _SPEC and _SPEC.loader
_VR = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(_VR)


def parse_context_yaml(path: Path) -> dict[str, str]:
    """Parse top-level or 1-level grouped YAML key-value pairs (stdlib only)."""
    values: dict[str, str] = {}
    for raw in path.read_text(encoding="utf-8").splitlines():
        stripped = raw.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if ":" not in stripped:
            continue
        key, val = stripped.split(":", 1)
        key = key.strip()
        val = val.strip()
        if not val:
            # Section header (e.g., project:, commands:, context:, policies:)
            continue
        values[key] = _VR.strip_quotes(val)
    return values


def check_all(context_values: dict[str, str], root: Path = ROOT) -> tuple[bool, list[str]]:
    """Return (all_ready, report_lines) across all skills and agents."""
    all_ready = True
    lines: list[str] = []

    files = sorted((root / "skills").glob("*/SKILL.md")) + sorted((root / "agents").glob("*.md"))
    for path in files:
        rel = path.relative_to(root).as_posix()
        fm, _ = _VR.parse_frontmatter(path.read_text(encoding="utf-8"))
        cc = fm.get("context_contract", {})

        missing_req = [
            item["key"]
            for item in cc.get("required", [])
            if not context_values.get(item["key"], "").strip()
        ]
        defaulted_opt = [
            item["key"]
            for item in cc.get("optional", [])
            if not context_values.get(item["key"], "").strip()
        ]

        if missing_req:
            all_ready = False
            lines.append(f"[MISSING] {rel} -> missing required: {', '.join(missing_req)}")
        else:
            opt_note = f" (optional defaults: {', '.join(defaulted_opt)})" if defaulted_opt else ""
            lines.append(f"[READY]   {rel}{opt_note}")

    return all_ready, lines


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validate local context YAML against skill/agent contracts.")
    parser.add_argument(
        "--context",
        default="examples/federated-workspace/workspace.context.example.yaml",
        help="Path to local context YAML file.",
    )
    args = parser.parse_args(argv)

    ctx_path = Path(args.context)
    if not ctx_path.is_absolute():
        ctx_path = ROOT / ctx_path
    if not ctx_path.is_file():
        print(f"ERROR: Context file not found: {ctx_path}", file=sys.stderr)
        return 1

    values = parse_context_yaml(ctx_path)
    all_ready, report_lines = check_all(values)
    for line in report_lines:
        print(line)

    return 0 if all_ready else 1


if __name__ == "__main__":
    raise SystemExit(main())
