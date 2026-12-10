# MCP Hub 自动校验与项目状态检查

## 检查内容

`.github/workflows/registry-validation.yml` 会在相关文件发生 Push / Pull Request、每日定时任务或手动触发时运行。

1. 使用 PyYAML 解析三个集成 Registry 和 `registry/projects.yaml`。
2. 检查 Schema 版本、日期、必填字段、状态枚举、重复 ID、能力说明、验证证据和 `secrets_stored_here: false`。
3. 检查 README 是否包含已登记集成，并检查 Markdown 中的本地相对链接是否存在。
4. 检查 Hub 内精选项目目录和状态文档是否存在。
5. 对公开 GitHub 项目核对仓库默认分支、归档状态，以及被跟踪 PR 的开放/关闭状态、Draft 标记、目标分支和来源分支。
6. 执行单元测试，覆盖有效 Registry、非法状态和外部 PR 状态漂移。

## 项目状态检查边界

- GitHub 项目检查只读取公开仓库元数据，不需要额外 API Key；Actions 使用只读 `GITHUB_TOKEN` 以降低匿名 API 限额风险。
- PR 的状态或分支发生变化时，检查会失败并指出具体差异。维护者应先核对真实项目，再同步更新 `registry/projects.yaml` 和对应状态文档。
- 定时检查用于发现外部 PR 状态变化，不会自动修改 Registry、合并 PR、发布代码或部署 MCP Site。
- 私有 MCP Site 不进行探测：公开 Hub 不保存私有 Site 地址、访问令牌或账号数据。Site 是否健康仍需通过对应私有 Site 的真实 MCP 调用验收。
- GitHub API 临时不可用、限流或网络错误也会导致本次检查失败；应区分服务暂时不可达与项目状态真实漂移。

## 本地运行

```bash
python -m pip install PyYAML==6.0.2
python -m unittest discover -s scripts -p 'test_*.py' -v
python scripts/validate_registry.py
```

如需同时核对外部 GitHub 仓库和 PR 状态：

```bash
GITHUB_TOKEN="<read-only-token>" python scripts/validate_registry.py --check-live
```

## 更新外部项目状态

1. 查看 Actions 报告的仓库或 PR 差异。
2. 打开上游仓库核实 PR 是否合并、关闭、转为 Draft 或更改目标分支。
3. 更新 `registry/projects.yaml` 中的 `tracked_pull_requests`。
4. 同步修改项目状态文档和 README 中的说明。
5. 提交后由 Registry Validation 工作流重新检查。
