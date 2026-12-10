import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import validate_registry as validator


def make_valid_fixture(root: Path) -> None:
    (root / "registry").mkdir(parents=True)
    (root / "docs").mkdir()
    (root / "projects" / "sample-project").mkdir(parents=True)
    (root / "projects" / "sample-project" / "README.md").write_text("# Sample project\n", encoding="utf-8")
    (root / "docs" / "status.md").write_text("# Status\n", encoding="utf-8")
    registry_names = [f"Sample {filename}" for filename in validator.REGISTRY_FILES]
    (root / "README.md").write_text(
        "# Hub\n\n[Sample](docs/status.md)\n\n" + ", ".join(registry_names) + " and Sample project.\n", encoding="utf-8"
    )
    for filename, item_type in validator.REGISTRY_FILES.items():
        item_type = item_type or "app-connector"
        (root / "registry" / filename).write_text(
            "schema_version: 1\nupdated_at: '2026-12-10'\nsecrets_stored_here: false\nitems:\n"
            f"  - id: {filename.replace('.yaml', '')}\n"
            f"    name: Sample {filename}\n    type: {item_type}\n"
            "    status: connected\n    capabilities: [read]\n"
            "    verification: {status: used, evidence: 'sample checked'}\n"
            "    secrets_stored_here: false\n",
            encoding="utf-8",
        )
    (root / "registry" / "projects.yaml").write_text(
        "schema_version: 1\nupdated_at: '2026-12-10'\nsecrets_stored_here: false\nitems:\n"
        "  - id: sample-project\n    name: Sample project\n    source: local\n"
        "    path: projects/sample-project\n    status: active\n"
        "    production_status: not-integrated\n    summary: 'sample project'\n",
        encoding="utf-8",
    )


class RegistryValidationTests(unittest.TestCase):
    def test_valid_repository_fixture_passes(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            make_valid_fixture(root)
            self.assertEqual(validator.validate_repository(root), [])

    def test_invalid_registry_status_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            make_valid_fixture(root)
            path = root / "registry" / "mcp-sites.yaml"
            path.write_text(path.read_text(encoding="utf-8").replace("status: connected", "status: unknown-status"), encoding="utf-8")
            errors = validator.validate_repository(root)
            self.assertTrue(any("unsupported status" in error for error in errors))

    def test_live_pr_drift_is_detected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "registry").mkdir(parents=True)
            (root / "registry" / "projects.yaml").write_text(
                "schema_version: 1\nupdated_at: '2026-12-10'\nsecrets_stored_here: false\nitems:\n"
                "  - id: sample\n    name: sample\n    source: github\n"
                "    repository: owner/repo\n    default_branch: main\n"
                "    status: active\n    production_status: not-integrated\n"
                "    summary: sample\n    tracked_pull_requests:\n"
                "      - number: 7\n        state: open\n        draft: true\n"
                "        base_branch: main\n        head_branch: feature\n",
                encoding="utf-8",
            )
            repo_response = {"default_branch": "main", "archived": False}
            pr_response = {
                "state": "closed", "draft": False, "merged_at": "2026-12-10T00:00:00Z",
                "base": {"ref": "main"}, "head": {"ref": "feature"},
            }
            with patch.object(validator, "github_get", side_effect=[repo_response, pr_response]):
                errors = validator.check_live_project_status(root, None)
            self.assertTrue(any("state drifted" in error for error in errors))
            self.assertTrue(any("draft drifted" in error for error in errors))


if __name__ == "__main__":
    unittest.main()
