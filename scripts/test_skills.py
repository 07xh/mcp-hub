#!/usr/bin/env python3
"""Static quality checks for portable MCP Hub Agent Skills."""
from __future__ import annotations

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKILLS = {
    "chaoxing-attachment-reading",
    "mcp-hub-maintenance",
}
EVAL_FILE = ROOT / "skills" / "evals" / "workflow-evaluation.md"


def read_skill(skill_name: str) -> tuple[Path, str]:
    path = ROOT / "skills" / skill_name / "SKILL.md"
    return path, path.read_text(encoding="utf-8")


def parse_frontmatter(text: str) -> dict[str, str]:
    if not text.startswith("---\n"):
        raise AssertionError("SKILL.md must start with YAML frontmatter")
    end = text.find("\n---\n", 4)
    if end < 0:
        raise AssertionError("SKILL.md frontmatter must be closed")
    metadata: dict[str, str] = {}
    for line in text[4:end].splitlines():
        if ":" not in line:
            continue
        key, value = line.split(":", 1)
        metadata[key.strip()] = value.strip()
    return metadata


class SkillPackageTests(unittest.TestCase):
    def test_expected_skill_packages_exist(self):
        for name in SKILLS:
            path, _ = read_skill(name)
            self.assertTrue(path.is_file(), f"missing {path}")

    def test_frontmatter_names_and_descriptions(self):
        for name in SKILLS:
            _, content = read_skill(name)
            metadata = parse_frontmatter(content)
            self.assertEqual(metadata.get("name"), name)
            self.assertGreater(len(metadata.get("description", "")), 30)

    def test_skill_entrypoints_stay_under_500_lines(self):
        for name in SKILLS:
            _, content = read_skill(name)
            self.assertLessEqual(len(content.splitlines()), 500, name)

    def test_local_markdown_references_resolve(self):
        for markdown in (ROOT / "skills").rglob("*.md"):
            content = markdown.read_text(encoding="utf-8")
            for target in re.findall(r"\]\(([^)]+)\)", content):
                if target.startswith(("https://", "http://", "mailto:", "#")):
                    continue
                relative = target.split("#", 1)[0]
                if not relative:
                    continue
                self.assertTrue((markdown.parent / relative).resolve().is_file(),
                                f"broken reference in {markdown}: {target}")

    def test_evaluation_covers_both_skills_and_negative_cases(self):
        content = EVAL_FILE.read_text(encoding="utf-8")
        for name in SKILLS:
            self.assertIn(name, content)
        self.assertGreaterEqual(content.count("[negative]"), 8)

    def test_attachment_skill_keeps_core_safety_and_paging_rules(self):
        _, content = read_skill("chaoxing-attachment-reading")
        for required in ("list_homework_attachments", "parse_homework_attachment",
                         "downloadable=true", "next_offset", "8 MiB", "不执行代码", "仅允许 Site 白名单中配置的所有者访问", "不提取嵌入图片", "不对截图执行 OCR"):
            self.assertIn(required, content)

    def test_maintenance_skill_keeps_release_and_security_boundaries(self):
        _, content = read_skill("mcp-hub-maintenance")
        for required in ("registry/projects.yaml", "docs/security.md",
                         "不直接向", "不部署", "Pull Request"):
            self.assertIn(required, content)


if __name__ == "__main__":
    unittest.main()
