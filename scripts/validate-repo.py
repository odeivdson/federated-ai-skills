#!/usr/bin/env python3
"""Repository validator for federated-ai-skills (Python 3 stdlib only).

Validates:
1. Frontmatter presence & contract compliance in skills/*/SKILL.md and agents/*.md
2. Official placeholder taxonomy & per-file context_contract declaration
3. Catalog consistency between catalog.json and filesystem artifacts
4. Context leak / secret sanitization + optional FORBIDDEN_TERMS_REGEX env var
"""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCHEMA_PATH = ROOT / "schemas" / "context-contract.schema.json"
CATALOG_PATH = ROOT / "catalog.json"

SEMVER_RE = re.compile(r"^\d+\.\d+\.\d+$")
KEBAB_RE = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
PLACEHOLDER_RE = re.compile(r"\{\{([A-Za-z0-9_]+)\}\}")

LEAK_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("absolute macOS/Linux user path", re.compile(r"(?:/Users/|/home/)[A-Za-z0-9._-]+")),
    ("absolute Windows drive path", re.compile(r"[A-Za-z]:\\[A-Za-z0-9._\\-]+")),
    ("AWS access key", re.compile(r"AKIA[0-9A-Z]{16}")),
    ("GitHub/OpenAI token prefix", re.compile(r"\b(?:ghp_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,})\b")),
    ("private key block", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("internal domain suffix", re.compile(r"\b[A-Za-z0-9-]+\.(?:internal|corp|local)\b")),
    ("email address", re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")),
]

TEXT_EXTENSIONS = {".md", ".json", ".yml", ".yaml", ".py", ".txt"}


def strip_quotes(value: str) -> str:
    value = value.strip()
    if len(value) >= 2 and ((value[0] == '"' and value[-1] == '"') or (value[0] == "'" and value[-1] == "'")):
        return value[1:-1]
    return value


def parse_frontmatter(text: str) -> tuple[dict, str]:
    """Parse structured YAML frontmatter for skill/agent contracts using stdlib only."""
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        raise ValueError("Missing opening '---' YAML frontmatter delimiter.")

    end_idx = None
    for idx in range(1, len(lines)):
        if lines[idx].strip() == "---":
            end_idx = idx
            break
    if end_idx is None:
        raise ValueError("Missing closing '---' YAML frontmatter delimiter.")

    fm_lines = lines[1:end_idx]
    body = "\n".join(lines[end_idx + 1 :])

    data: dict = {}
    in_compatible = False
    in_contract = False
    contract_section: str | None = None
    current_item: dict | None = None

    for raw in fm_lines:
        if not raw.strip() or raw.strip().startswith("#"):
            continue
        indent = len(raw) - len(raw.lstrip(" "))
        stripped = raw.strip()

        if indent == 0:
            in_compatible = False
            in_contract = False
            contract_section = None
            current_item = None
            if ":" not in stripped:
                raise ValueError(f"Invalid top-level frontmatter line: {raw}")
            key, val = stripped.split(":", 1)
            key = key.strip()
            val = val.strip()
            if key == "compatible_with":
                in_compatible = True
                data[key] = []
            elif key == "context_contract":
                in_contract = True
                data[key] = {"required": [], "optional": []}
            else:
                data[key] = strip_quotes(val)
        elif in_compatible and stripped.startswith("- "):
            data["compatible_with"].append(strip_quotes(stripped[2:]))
        elif in_contract:
            if indent == 2 and stripped.endswith(":"):
                sec = stripped[:-1].strip()
                if sec not in ("required", "optional"):
                    raise ValueError(f"Unknown context_contract section: {sec}")
                contract_section = sec
                current_item = None
            elif contract_section and stripped.startswith("- "):
                current_item = {}
                data["context_contract"][contract_section].append(current_item)
                rest = stripped[2:].strip()
                if ":" in rest:
                    k, v = rest.split(":", 1)
                    current_item[k.strip()] = strip_quotes(v)
            elif contract_section and current_item is not None and ":" in stripped:
                k, v = stripped.split(":", 1)
                current_item[k.strip()] = strip_quotes(v)

    return data, body


def validate_artifacts(
    official_keys: set[str],
    valid_statuses: set[str],
    expected_layer: str,
    root: Path = ROOT,
) -> tuple[list[str], dict[str, dict]]:
    errors: list[str] = []
    discovered: dict[str, dict] = {}
    seen_names: dict[str, str] = {}

    skill_files = sorted((root / "skills").glob("*/SKILL.md"))
    agent_files = sorted((root / "agents").glob("*.md"))
    all_files = [(f, "skill") for f in skill_files] + [(f, "agent") for f in agent_files]

    if not all_files:
        errors.append("No skill or agent files found.")
        return errors, discovered

    for path, kind in all_files:
        rel = path.relative_to(root).as_posix()
        text = path.read_text(encoding="utf-8")
        try:
            fm, body = parse_frontmatter(text)
        except ValueError as exc:
            errors.append(f"{rel}: {exc}")
            continue

        for req_field in ("name", "version", "status", "layer", "compatible_with", "context_contract"):
            if req_field not in fm:
                errors.append(f"{rel}: missing required frontmatter field '{req_field}'.")

        name = fm.get("name", "")
        if not KEBAB_RE.match(name):
            errors.append(f"{rel}: invalid name '{name}' (must be kebab-case).")
        elif name in seen_names:
            errors.append(f"{rel}: duplicate artifact name '{name}' (already defined in {seen_names[name]}).")
        else:
            seen_names[name] = rel
        if kind == "skill" and path.parent.name != name:
            errors.append(f"{rel}: folder '{path.parent.name}' does not match frontmatter name '{name}'.")
        if kind == "agent" and path.stem != name:
            errors.append(f"{rel}: filename '{path.stem}' does not match frontmatter name '{name}'.")

        version = fm.get("version", "")
        if not SEMVER_RE.match(version):
            errors.append(f"{rel}: invalid semver version '{version}'.")

        status = fm.get("status", "")
        if status not in valid_statuses:
            errors.append(f"{rel}: invalid status '{status}' (expected one of {sorted(valid_statuses)}).")

        layer = fm.get("layer", "")
        if layer != expected_layer:
            errors.append(f"{rel}: invalid layer '{layer}' (expected '{expected_layer}').")

        compat = fm.get("compatible_with", [])
        if not isinstance(compat, list) or not compat:
            errors.append(f"{rel}: compatible_with must be a non-empty list.")

        cc = fm.get("context_contract", {})
        declared_keys: set[str] = set()
        for item in cc.get("required", []):
            key = item.get("key", "")
            if key not in official_keys:
                errors.append(f"{rel}: unofficial required placeholder '{key}'.")
            if not item.get("description"):
                errors.append(f"{rel}: required placeholder '{key}' missing description.")
            if key in declared_keys:
                errors.append(f"{rel}: duplicate placeholder key '{key}' in context_contract.")
            declared_keys.add(key)

        for item in cc.get("optional", []):
            key = item.get("key", "")
            if key not in official_keys:
                errors.append(f"{rel}: unofficial optional placeholder '{key}'.")
            if not item.get("default"):
                errors.append(f"{rel}: optional placeholder '{key}' missing default value.")
            if key in declared_keys:
                errors.append(f"{rel}: duplicate placeholder key '{key}' in context_contract.")
            declared_keys.add(key)

        used_keys = set(PLACEHOLDER_RE.findall(body))
        unofficial_used = used_keys - official_keys
        if unofficial_used:
            errors.append(f"{rel}: unofficial placeholder(s) in body: {sorted(unofficial_used)}")

        undeclared_used = used_keys - declared_keys
        if undeclared_used:
            errors.append(f"{rel}: placeholder(s) used in body but missing from context_contract: {sorted(undeclared_used)}")

        discovered[rel] = {
            "kind": kind,
            "name": name,
            "version": version,
            "status": status,
        }

    return errors, discovered


def validate_catalog(discovered: dict[str, dict], catalog_path: Path = CATALOG_PATH) -> list[str]:
    errors: list[str] = []
    if not catalog_path.is_file():
        return ["catalog.json is missing."]

    catalog = json.loads(catalog_path.read_text(encoding="utf-8"))
    catalog_entries: dict[str, dict] = {}

    for section, kind in (("skills", "skill"), ("agents", "agent")):
        for entry in catalog.get(section, []):
            rel_path = entry.get("path", "")
            catalog_entries[rel_path] = {**entry, "kind": kind}

    for rel_path, meta in discovered.items():
        if rel_path not in catalog_entries:
            errors.append(f"catalog.json missing entry for '{rel_path}'.")
            continue
        cat = catalog_entries[rel_path]
        for field in ("name", "version", "status"):
            if cat.get(field) != meta.get(field):
                errors.append(f"catalog.json mismatch for '{rel_path}' field '{field}': {cat.get(field)} != {meta.get(field)}")

    for rel_path in catalog_entries:
        if rel_path not in discovered:
            errors.append(f"catalog.json references non-existent artifact '{rel_path}'.")

    return errors


def validate_sanitization(root: Path = ROOT) -> list[str]:
    errors: list[str] = []
    extra_regex_raw = os.getenv("FORBIDDEN_TERMS_REGEX", "").strip()
    extra_re = re.compile(extra_regex_raw, re.IGNORECASE) if extra_regex_raw else None

    for path in root.rglob("*"):
        if not path.is_file():
            continue
        rel = path.relative_to(root).as_posix()
        if (
            rel.startswith(".git/")
            or rel == "scripts/validate-repo.py"
            or "/node_modules/" in f"/{rel}"
            or "/dist/" in f"/{rel}"
            or rel.endswith("package-lock.json")
        ):
            continue
        if path.suffix.lower() not in TEXT_EXTENSIONS:
            continue

        content = path.read_text(encoding="utf-8", errors="replace")
        for line_no, line in enumerate(content.splitlines(), start=1):
            for label, pattern in LEAK_PATTERNS:
                if pattern.search(line):
                    errors.append(f"Sanitization failure ({label}) in {rel}:{line_no}")
            if extra_re and extra_re.search(line):
                errors.append(f"Sanitization failure (FORBIDDEN_TERMS_REGEX match) in {rel}:{line_no}")

    return errors


def main() -> int:
    schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    official_keys = set(schema["$defs"]["officialPlaceholderKey"]["enum"])
    valid_statuses = set(schema["properties"]["status"]["enum"])
    expected_layer = schema["properties"]["layer"]["const"]

    errors: list[str] = []
    art_errors, discovered = validate_artifacts(official_keys, valid_statuses, expected_layer)
    errors.extend(art_errors)
    errors.extend(validate_catalog(discovered))
    errors.extend(validate_sanitization())

    if errors:
        print("VALIDATION FAILED:", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    print(f"VALIDATION PASSED: {len(discovered)} artifacts verified (schema, placeholders, catalog, sanitization).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
