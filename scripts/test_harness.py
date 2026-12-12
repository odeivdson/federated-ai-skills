"""Unit tests for scripts/check-context.py and scripts/export-ide.py."""

import importlib.util
import tempfile
import unittest
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent


def _load(name: str, filename: str):
    spec = importlib.util.spec_from_file_location(name, SCRIPTS_DIR / filename)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


check_context = _load("check_context", "check-context.py")
export_ide = _load("export_ide", "export-ide.py")


class TestHarnessScripts(unittest.TestCase):
    def test_check_context_passes_with_example_yaml(self) -> None:
        example = check_context.ROOT / "examples" / "federated-workspace" / "workspace.context.example.yaml"
        values = check_context.parse_context_yaml(example)
        all_ready, lines = check_context.check_all(values)
        self.assertTrue(all_ready, msg="\n".join(lines))
        self.assertEqual(len(lines), 15)  # 12 skills + 3 agents

    def test_check_context_fails_when_required_key_missing(self) -> None:
        all_ready, lines = check_context.check_all({"PROJECT_NAME": "demo-svc"})
        self.assertFalse(all_ready)
        self.assertTrue(any(line.startswith("[MISSING]") for line in lines))

    def test_export_ide_generates_copilot_cursor_and_antigravity(self) -> None:
        example = check_context.ROOT / "examples" / "federated-workspace" / "workspace.context.example.yaml"
        values = check_context.parse_context_yaml(example)

        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            copilot_files = export_ide.export_artifacts("copilot", out, values)
            self.assertEqual(len(copilot_files), 1)
            self.assertIn("order-processing-service", copilot_files[0].read_text(encoding="utf-8"))

            cursor_files = export_ide.export_artifacts("cursor", out, values)
            self.assertEqual(len(cursor_files), 15)

            agy_files = export_ide.export_artifacts("antigravity", out, values)
            self.assertEqual(len(agy_files), 15)

            mcp_file = export_ide.export_mcp_config(out)
            self.assertTrue(mcp_file.is_file())
            self.assertIn("mcp-jira", mcp_file.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
