# Registry 与项目登记规则

本文件提炼自 `registry/README.md` 和 `docs/integration-guide.md`。如仓库枚举或校验脚本更新，以当前 Registry Schema 和 `scripts/validate_registry.py` 为准。

## 什么时候登记

只有真实连接或部署完成后，才新增正式集成条目。仅搜索、调研、讨论、准备接入或尚未授权的候选项目，不得写成已连接或已部署。

## Registry 分类

| 文件 | 类型值 | 适用对象 |
|---|---|---|
| `registry/mcp-sites.yaml` | `owner-managed-mcp-site` | 维护者管理的 MCP Site |
| `registry/third-party-mcp.yaml` | `third-party-mcp-service` | 已连接的第三方 MCP 服务 |
| `registry/connectors.yaml` | `app-connector` / `tool-integration` | 已连接的应用和辅助工具 |
| `registry/projects.yaml` | `source: local` / `source: github` | Hub 精选源码模块与需要跟踪的外部 GitHub 项目 |

## 集成状态

- `connected`：外部账号或服务连接已建立。
- `deployed`：维护者管理的服务已部署。
- `limited`：集成存在，但授权或能力缺口实质性限制使用。
- `verified`：仅在仓库 Schema 允许且证据足够时使用；不要用它替代验证字段中的细分证据。

## 验证等级

- `available`：工具开放，尚无真实调用证据。
- `used`：已在真实工作流中调用。
- `verified`：代表性、非破坏性调用成功，且检查了结果。
- `partially-verified`：仅部分能力已验证。
- `not-tested`：尚未完成测试。
- `limited`：存在明确的授权、上游或功能限制。

工具出现在清单里不代表每项能力都通过验收。记录日期、证据和限制，不得扩大测试结论。

## 必填信息与更新

集成条目至少包含稳定 kebab-case `id`、名称、类型、状态、能力列表、验证说明和 `secrets_stored_here: false`。保留 YAML 字段名、枚举和稳定 ID，不因中文化或文案调整而破坏机器读取。

新增或更新后：
1. 同步相应 README 说明。
2. 有版本、生产验证或已知限制变化时，更新对应状态文档。
3. 外部项目 PR 状态变化时，更新 `registry/projects.yaml` 和关联说明。
4. 运行仓库校验和单元测试。
