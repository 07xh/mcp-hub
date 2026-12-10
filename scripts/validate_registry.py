#!/usr/bin/env python3
"""Validate MCP Hub registries, local references, and tracked GitHub project state."""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.request
from datetime import date
from pathlib import Path
from typing import Any

try:
    import yaml
except ImportError as exc:
    raise SystemExit("PyYAML is required. Install it with: python -m pip install PyYAML") from exc

REGISTRY_FILES = {
    "mcp-sites.yaml": "owner-managed-mcp-site",
    "third-party-mcp.yaml": "third-party-mcp-service",
    "connectors.yaml": None,
}
ALLOWED_ITEM_STATUS = {"connected", "deployed", "limited", "verified"}
ALLOWED_VERIFICATION_STATUS = {
    "verified", "used", "available", "partially-verified", "not-tested", "limited"
}
ALLOWED_PROJECT_SOURCE = {"local", "github"}
ALLOWED_PROJECT_STATUS = {"active", "archived-and-tested", "in-development"}
ALLOWED_PRODUCTION_STATUS = {
    "not-integrated", "separate-site-worker", "partially-integrated", "deployed"
}
KEBAB_CASE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
OWNER_REPO = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")
SECRET_PATTERNS = [
    re.compile(r"\bgh[pousr]_[A-Za-z0-9]{20,}\b"),
    re.compile(r"\bgithub_pat_[A-Za-z0-9_]{20,}\b"),
    re.compile(r"\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b"),
    re.compile(r"(?i)\bBearer\s+[A-Za-z0-9._~+/=-]{20,}"),
    re.compile(r"(?i)\b(?:SESSDATA|ACCESS_TOKEN|API_KEY)\s*[:=]\s*['\"]?[A-Za-z0-9._~+/=-]{12,}"),
]
SENSITIVE_KEY_PARTS = {"password", "passwd", "cookie", "access_token", "refresh_token", "client_secret", "private_key", "api_key", "authorization"}


def load_yaml(path: Path) -> Any:
    try:
        with path.open("r", encoding="utf-8") as handle:
            return yaml.safe_load(handle)
    except FileNotFoundError:
        raise ValueError(f"missing required file: {path}")
    except yaml.YAMLError as exc:
        raise ValueError(f"invalid YAML in {path}: {exc}") from exc


def valid_date(value: Any) -> bool:
    if not isinstance(value, str):
        return False
    try:
        date.fromisoformat(value)
        return True
    except ValueError:
        return False


def scan_sensitive_values(value: Any, location: str = "root") -> list[str]:
    findings: list[str] = []
    if isinstance(value, dict):
        for key, child in value.items():
            normalized = str(key).lower().replace("-", "_")
            if normalized in SENSITIVE_KEY_PARTS and child not in (None, "", False):
                findings.append(f"{location}.{key}: sensitive field must not contain a value")
            findings.extend(scan_sensitive_values(child, f"{location}.{key}"))
    elif isinstance(value, list):
        for index, child in enumerate(value):
            findings.extend(scan_sensitive_values(child, f"{location}[{index}]"))
    elif isinstance(value, str):
        for pattern in SECRET_PATTERNS:
            if pattern.search(value):
                findings.append(f"{location}: possible credential/token pattern detected")
                break
    return findings


def validate_registry_file(path: Path, expected_type: str | None) -> tuple[list[str], list[dict[str, Any]]]:
    errors: list[str] = []
    data = load_yaml(path)
    if not isinstance(data, dict):
        return [f"{path}: root must be a YAML mapping"], []
    if data.get("schema_version") != 1:
        errors.append(f"{path}: schema_version must be 1")
    if not valid_date(data.get("updated_at")):
        errors.append(f"{path}: updated_at must be an ISO YYYY-MM-DD date")
    if data.get("secrets_stored_here") is not False:
        errors.append(f"{path}: top-level secrets_stored_here must be false")
    items = data.get("items")
    if not isinstance(items, list) or not items:
        errors.append(f"{path}: items must be a non-empty list")
        items = []

    for index, item in enumerate(items):
        loc = f"{path}:items[{index}]"
        if not isinstance(item, dict):
            errors.append(f"{loc}: item must be a mapping")
            continue
        for field in ("id", "name", "type", "status", "capabilities", "verification", "secrets_stored_here"):
            if field not in item:
                errors.append(f"{loc}: missing required field '{field}'")
        item_id = item.get("id")
        if not isinstance(item_id, str) or not KEBAB_CASE.fullmatch(item_id):
            errors.append(f"{loc}: id must use kebab-case")
        for field in ("name", "type"):
            if not isinstance(item.get(field), str) or not item[field].strip():
                errors.append(f"{loc}: {field} must be a non-empty string")
        if expected_type and item.get("type") != expected_type:
            errors.append(f"{loc}: type must be '{expected_type}'")
        if path.name == "connectors.yaml" and item.get("type") not in {"app-connector", "tool-integration"}:
            errors.append(f"{loc}: connector type must be app-connector or tool-integration")
        if item.get("status") not in ALLOWED_ITEM_STATUS:
            errors.append(f"{loc}: unsupported status '{item.get('status')}'")
        caps = item.get("capabilities")
        if not isinstance(caps, list) or not caps or any(not isinstance(x, str) or not x.strip() for x in caps):
            errors.append(f"{loc}: capabilities must be a non-empty list of strings")
        verification = item.get("verification")
        if not isinstance(verification, dict):
            errors.append(f"{loc}: verification must be a mapping")
        else:
            if verification.get("status") not in ALLOWED_VERIFICATION_STATUS:
                errors.append(f"{loc}: unsupported verification.status '{verification.get('status')}'")
            if not isinstance(verification.get("evidence"), str) or not verification["evidence"].strip():
                errors.append(f"{loc}: verification.evidence must be a non-empty string")
            if "last_checked" in verification and not valid_date(verification["last_checked"]):
                errors.append(f"{loc}: verification.last_checked must be an ISO YYYY-MM-DD date")
            if "limitations" in verification and (
                not isinstance(verification["limitations"], list)
                or any(not isinstance(x, str) or not x.strip() for x in verification["limitations"])
            ):
                errors.append(f"{loc}: verification.limitations must be a list of non-empty strings")
        if item.get("secrets_stored_here") is not False:
            errors.append(f"{loc}: secrets_stored_here must be false")
    errors.extend(scan_sensitive_values(data, str(path)))
    return errors, items


def validate_projects(root: Path) -> tuple[list[str], list[dict[str, Any]]]:
    path = root / "registry" / "projects.yaml"
    errors: list[str] = []
    data = load_yaml(path)
    if not isinstance(data, dict):
        return [f"{path}: root must be a YAML mapping"], []
    if data.get("schema_version") != 1:
        errors.append(f"{path}: schema_version must be 1")
    if not valid_date(data.get("updated_at")):
        errors.append(f"{path}: updated_at must be an ISO YYYY-MM-DD date")
    if data.get("secrets_stored_here") is not False:
        errors.append(f"{path}: top-level secrets_stored_here must be false")
    items = data.get("items")
    if not isinstance(items, list) or not items:
        errors.append(f"{path}: items must be a non-empty list")
        items = []
    for index, item in enumerate(items):
        loc = f"{path}:items[{index}]"
        if not isinstance(item, dict):
            errors.append(f"{loc}: item must be a mapping")
            continue
        for field in ("id", "name", "source", "status", "production_status", "summary"):
            if field not in item:
                errors.append(f"{loc}: missing required field '{field}'")
        if not isinstance(item.get("id"), str) or not KEBAB_CASE.fullmatch(item["id"]):
            errors.append(f"{loc}: id must use kebab-case")
        if item.get("source") not in ALLOWED_PROJECT_SOURCE:
            errors.append(f"{loc}: source must be local or github")
        if item.get("status") not in ALLOWED_PROJECT_STATUS:
            errors.append(f"{loc}: unsupported project status '{item.get('status')}'")
        if item.get("production_status") not in ALLOWED_PRODUCTION_STATUS:
            errors.append(f"{loc}: unsupported production_status '{item.get('production_status')}'")
        if not isinstance(item.get("summary"), str) or not item["summary"].strip():
            errors.append(f"{loc}: summary must be a non-empty string")
        if item.get("source") == "local":
            local_path = item.get("path")
            if not isinstance(local_path, str) or not local_path.strip():
                errors.append(f"{loc}: local projects require path")
            else:
                resolved_local = (root / local_path).resolve()
                if not resolved_local.is_relative_to(root.resolve()):
                    errors.append(f"{loc}: local project path must stay inside the repository")
                elif not resolved_local.is_dir():
                    errors.append(f"{loc}: local project path does not exist: {local_path}")
        if item.get("source") == "github":
            if not isinstance(item.get("repository"), str) or not OWNER_REPO.fullmatch(item["repository"]):
                errors.append(f"{loc}: GitHub projects require repository in owner/name form")
            if not isinstance(item.get("default_branch"), str) or not item["default_branch"].strip():
                errors.append(f"{loc}: GitHub projects require default_branch")
            prs = item.get("tracked_pull_requests", [])
            if not isinstance(prs, list):
                errors.append(f"{loc}: tracked_pull_requests must be a list")
            else:
                seen_numbers: set[int] = set()
                for pr_index, pr in enumerate(prs):
                    pr_loc = f"{loc}.tracked_pull_requests[{pr_index}]"
                    if not isinstance(pr, dict):
                        errors.append(f"{pr_loc}: pull request must be a mapping")
                        continue
                    for field in ("number", "state", "draft", "base_branch", "head_branch"):
                        if field not in pr:
                            errors.append(f"{pr_loc}: missing required field '{field}'")
                    number = pr.get("number")
                    if not isinstance(number, int) or number < 1:
                        errors.append(f"{pr_loc}: number must be a positive integer")
                    elif number in seen_numbers:
                        errors.append(f"{pr_loc}: duplicate pull request number {number}")
                    else:
                        seen_numbers.add(number)
                    if pr.get("state") not in {"open", "closed"}:
                        errors.append(f"{pr_loc}: state must be open or closed")
                    if not isinstance(pr.get("draft"), bool):
                        errors.append(f"{pr_loc}: draft must be boolean")
                    for field in ("base_branch", "head_branch"):
                        if not isinstance(pr.get(field), str) or not pr[field].strip():
                            errors.append(f"{pr_loc}: {field} must be a non-empty string")
        status_doc = item.get("status_document")
        if status_doc and not (root / status_doc).is_file():
            errors.append(f"{loc}: status_document does not exist: {status_doc}")
    errors.extend(scan_sensitive_values(data, str(path)))
    return errors, items


def validate_markdown_links(root: Path) -> list[str]:
    errors: list[str] = []
    link_pattern = re.compile(r"\[[^\]]+\]\(([^)]+)\)")
    for md_path in root.rglob("*.md"):
        if ".git" in md_path.parts:
            continue
        content = md_path.read_text(encoding="utf-8")
        for raw_target in link_pattern.findall(content):
            target = raw_target.strip().split()[0].strip("<>")
            if not target or target.startswith(("http://", "https://", "mailto:", "#", "data:")):
                continue
            target_path = target.split("#", 1)[0].split("?", 1)[0]
            if not target_path:
                continue
            from urllib.parse import unquote
            resolved = (md_path.parent / unquote(target_path)).resolve()
            if not resolved.exists():
                errors.append(f"{md_path.relative_to(root)}: broken local link '{raw_target}'")
    return errors


def validate_repository(root: Path) -> list[str]:
    errors: list[str] = []
    all_ids: set[str] = set()
    all_names: set[str] = set()
    readme_path = root / "README.md"
    readme_content = readme_path.read_text(encoding="utf-8") if readme_path.is_file() else ""
    if not readme_content:
        errors.append("README.md is missing or empty")
    for filename, expected_type in REGISTRY_FILES.items():
        file_errors, items = validate_registry_file(root / "registry" / filename, expected_type)
        errors.extend(file_errors)
        for item in items:
            if not isinstance(item, dict):
                continue
            item_id = item.get("id")
            item_name = item.get("name")
            if isinstance(item_id, str):
                if item_id in all_ids:
                    errors.append(f"duplicate registry id across files: {item_id}")
                all_ids.add(item_id)
            if isinstance(item_name, str):
                if item_name not in ("GitHub",) and item_name in all_names:
                    errors.append(f"duplicate registry name across files: {item_name}")
                all_names.add(item_name)
            if isinstance(item_name, str) and item_name not in ("GitHub",) and item_name not in readme_content:
                errors.append(f"README.md does not mention registered integration: {item_name}")
    project_errors, projects = validate_projects(root)
    errors.extend(project_errors)
    for project in projects:
        if not isinstance(project, dict):
            continue
        project_id = project.get("id")
        if isinstance(project_id, str):
            if project_id in all_ids:
                errors.append(f"duplicate id across registries and projects: {project_id}")
            all_ids.add(project_id)
        if project.get("source") == "local":
            readme = root / str(project.get("path", "")) / "README.md"
            if not readme.is_file():
                errors.append(f"local project README is missing: {readme.relative_to(root)}")
    errors.extend(validate_markdown_links(root))
    return errors


def github_get(url: str, token: str | None) -> dict[str, Any]:
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "07xh-mcp-hub-registry-check",
        "X-GitHub-Api-Version": "2022-11-28",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
    request = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")[:500]
        raise RuntimeError(f"GitHub API {exc.code} for {url}: {body}") from exc
    except (urllib.error.URLError, TimeoutError) as exc:
        raise RuntimeError(f"GitHub API request failed for {url}: {exc}") from exc


def check_live_project_status(root: Path, token: str | None) -> list[str]:
    errors: list[str] = []
    data = load_yaml(root / "registry" / "projects.yaml")
    for project in data.get("items", []):
        if not isinstance(project, dict) or project.get("source") != "github":
            continue
        repository = project["repository"]
        api_root = f"https://api.github.com/repos/{repository}"
        try:
            repo_data = github_get(api_root, token)
            actual_default = repo_data.get("default_branch")
            expected_default = project.get("default_branch")
            if actual_default != expected_default:
                errors.append(f"{repository}: default branch changed (registry={expected_default}, GitHub={actual_default})")
            if repo_data.get("archived"):
                errors.append(f"{repository}: GitHub repository is archived but registry marks it active")
            for pr in project.get("tracked_pull_requests", []):
                number = pr["number"]
                live = github_get(f"{api_root}/pulls/{number}", token)
                actual = {
                    "state": live.get("state"),
                    "draft": live.get("draft"),
                    "base_branch": (live.get("base") or {}).get("ref"),
                    "head_branch": (live.get("head") or {}).get("ref"),
                }
                for key, actual_value in actual.items():
                    expected_value = pr.get(key)
                    if actual_value != expected_value:
                        errors.append(
                            f"{repository} PR #{number}: {key} drifted "
                            f"(registry={expected_value!r}, GitHub={actual_value!r}); update registry/projects.yaml and status docs"
                        )
                if live.get("merged_at") and actual["state"] != "closed":
                    errors.append(f"{repository} PR #{number}: merged PR has unexpected state {actual['state']!r}")
        except (RuntimeError, KeyError, TypeError, ValueError) as exc:
            errors.append(f"{repository}: live status check failed: {exc}")
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--check-live", action="store_true", help="check public GitHub repository and tracked PR metadata")
    args = parser.parse_args()
    root = args.root.resolve()
    try:
        errors = validate_repository(root)
        if args.check_live:
            errors.extend(check_live_project_status(root, os.environ.get("GITHUB_TOKEN")))
    except (OSError, ValueError) as exc:
        print(f"MCP Hub validation FAILED: {exc}")
        return 1
    if errors:
        print("MCP Hub validation FAILED:")
        for error in errors:
            print(f"- {error}")
        return 1
    print("MCP Hub validation PASSED")
    print("- Registry YAML structure, required fields, enums, and unique IDs: OK")
    print("- README integration index and local Markdown links: OK")
    print("- Local project paths and status documents: OK")
    if args.check_live:
        print("- Public GitHub repository default branch and tracked PR states: OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
