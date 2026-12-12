"""Unit tests for scripts/validate-repo.py (Python 3 stdlib only)."""

import importlib.util
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

VALIDATOR_PATH = Path(__file__).resolve().parent / "validate-repo.py"
SPEC = importlib.util.spec_from_file_location("validate_repo", VALIDATOR_PATH)
assert SPEC and SPEC.loader
validate_repo = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(validate_repo)


class TestValidateRepo(unittest.TestCase):
    def setUp(self) -> None:
        schema = json.loads((validate_repo.ROOT / "schemas" / "context-contract.schema.json").read_text(encoding="utf-8"))
        self.official = set(schema["$defs"]["officialPlaceholderKey"]["enum"])
        self.statuses = set(schema["properties"]["status"]["enum"])
        self.layer = schema["properties"]["layer"]["const"]

    def _write_sample_repo(self, root: Path, skill_body: str, extra_contract_line: str = "") -> None:
        skill_dir = root / "skills" / "demo-skill"
        skill_dir.mkdir(parents=True, exist_ok=True)
        (root / "agents").mkdir(parents=True, exist_ok=True)

        skill_md = f"""---
name: demo-skill
version: 1.0.0
status: stable
layer: public-core
compatible_with:
  - federated-ai-workspace
context_contract:
  required:
    - key: PROJECT_STACK
      description: Main stack
{extra_contract_line}  optional:
    - key: CMD_TEST
      default: "pytest"
---

{skill_body}
"""
        (skill_dir / "SKILL.md").write_text(skill_md, encoding="utf-8")
        catalog = {
            "skills": [
                {
                    "name": "demo-skill",
                    "path": "skills/demo-skill/SKILL.md",
                    "version": "1.0.0",
                    "status": "stable",
                }
            ],
            "agents": [],
        }
        (root / "catalog.json").write_text(json.dumps(catalog), encoding="utf-8")

    def test_valid_repo_passes(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._write_sample_repo(root, "Use {{PROJECT_STACK}} and run {{CMD_TEST}}.")
            errors, discovered = validate_repo.validate_artifacts(self.official, self.statuses, self.layer, root=root)
            self.assertEqual(errors, [])
            self.assertEqual(validate_repo.validate_catalog(discovered, root / "catalog.json"), [])
            self.assertEqual(validate_repo.validate_sanitization(root=root), [])

    def test_unofficial_and_undeclared_placeholders_fail(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._write_sample_repo(root, "Use {{PROJECT_STACK}} and {{CUSTOM_VAR}} and {{CMD_BUILD}}.")
            errors, _ = validate_repo.validate_artifacts(self.official, self.statuses, self.layer, root=root)
            joined = "\n".join(errors)
            self.assertIn("CUSTOM_VAR", joined)
            self.assertIn("CMD_BUILD", joined)

    def test_duplicate_contract_key_fails(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            dup = "    - key: PROJECT_STACK\n      description: Duplicate key\n"
            self._write_sample_repo(root, "Use {{PROJECT_STACK}}.", extra_contract_line=dup)
            errors, _ = validate_repo.validate_artifacts(self.official, self.statuses, self.layer, root=root)
            self.assertTrue(any("duplicate placeholder key" in e for e in errors))

    def test_sanitization_catches_leak_and_forbidden_terms(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            leak_path = "C:" + "\\secret\\path"
            self._write_sample_repo(root, f"Leak {leak_path} and internalterm.")
            with patch.dict(os.environ, {"FORBIDDEN_TERMS_REGEX": "internalterm"}):
                errors = validate_repo.validate_sanitization(root=root)
            joined = "\n".join(errors)
            self.assertIn("absolute Windows drive path", joined)
            self.assertIn("FORBIDDEN_TERMS_REGEX match", joined)

    def test_catalog_mismatch_fails(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._write_sample_repo(root, "Use {{PROJECT_STACK}}.")
            _, discovered = validate_repo.validate_artifacts(self.official, self.statuses, self.layer, root=root)
            (root / "catalog.json").write_text(json.dumps({"skills": [], "agents": []}), encoding="utf-8")
            errors = validate_repo.validate_catalog(discovered, root / "catalog.json")
            self.assertTrue(any("missing entry" in e for e in errors))


if __name__ == "__main__":
    unittest.main()
