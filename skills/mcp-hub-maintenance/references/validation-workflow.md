# MCP Hub 自动校验工作流

本文件提炼自 `docs/automation.md` 和 `.github/workflows/registry-validation.yml`。

## 本地检查

```bash
python -m pip install PyYAML==6.0.2
python -m unittest discover -s scripts -p 'test_*.py' -v
python scripts/validate_registry.py
```

需要检查外部公开 GitHub 仓库和被跟踪 PR 的实时状态时：

```bash
GITHUB_TOKEN="<read-only-token>" python scripts/validate_registry.py --check-live
```

不要把真实 Token 写入命令记录、文档或仓库；上述值是占位符。

## CI 检查内容

- 解析集成 Registry 与 `registry/projects.yaml`。
- 检查 Schema 版本、日期、必填字段、状态枚举、重复 ID、能力说明、验证证据和 `secrets_stored_here: false`。
- 检查 README 索引、本地 Markdown 链接、精选项目目录和状态文档。
- 对外部 GitHub 项目核对默认分支、归档状态，以及被跟踪 PR 的 open/closed 状态、Draft 标记、base/head 分支。
- 运行脚本单元测试；Skill 文件变更时还检查 Skill 元数据、行数、引用文件和评测用例。

## 失败处理

- GitHub API 限流、网络故障或临时不可用可能导致实时检查失败；先区分临时故障与真实状态漂移。
- 只有读取真实仓库或 PR 元数据后，才更新状态记录。
- CI 只报告差异，不会自动修改 Registry、合并 PR、发布代码或部署 MCP Site。
- 私有 MCP Site 不由公开 Hub 工作流探测；生产健康状态必须通过对应私有 Site 的真实调用验收。
