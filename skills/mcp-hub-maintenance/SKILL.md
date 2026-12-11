---
name: mcp-hub-maintenance
description: 当用户要求实际维护 07xh/mcp-hub 仓库时使用，包括更新 MCP 集成 Registry、维护文档、审查精选源码、核对外部仓库或 PR 状态，以及验证 Skill 包。
---

# MCP Hub 仓库维护

## 目标

按仓库既定边界维护 `07xh/mcp-hub`：保持 Registry 真实、文档可追溯、源码来源清楚、公开内容安全，并让自动校验持续通过。

本 Skill 负责维护工作流编排，不代替 GitHub 权限、仓库校验脚本、MCP Site 服务端逻辑或用户授权。

## 触发条件

当用户要求实际检查、修改、更新、整理、审查或验证 MCP Hub 仓库时使用。纯粹讨论 MCP 概念、搜索新项目或维护其他仓库时，不要自动套用本 Skill。

## 开始前

1. 确认 GitHub 连接器当前可用，并确认目标仓库为 `07xh/mcp-hub`。如果无法访问，说明限制，不要声称已经检查或提交。
2. 读取当前 `main` 分支状态及本次任务涉及的文件；不要依赖旧对话中的文件快照或猜测默认分支头。
3. 按任务需要读取以下权威资料：
   - `docs/architecture.md`：仓库定位、集成分层和数据边界。
   - `docs/security.md`：公开仓库安全策略。
   - `docs/integration-guide.md` 与 `registry/README.md`：集成分类、状态和登记规则。
   - `docs/automation.md`：自动校验范围及状态漂移处理。
   - `skills/README.md`：Skill 包结构与维护约定。
4. 检查目标路径、现有内容和 Git 差异，避免覆盖他人或用户尚未合并的工作。

## 核心维护流程

### 1. 先判断任务类别

- 新增或更新已连接/已部署集成：维护对应的 `registry/*.yaml`、README 和必要的状态文档。
- 维护 Hub 内精选源码模块：维护 `projects/`、`registry/projects.yaml` 和对应状态说明。
- 核对外部 GitHub 项目或 PR：读取实时仓库、分支和 PR 元数据，再更新跟踪记录。
- 更新 Skill：维护 `skills/<skill-name>/SKILL.md`、按需加载的参考文件及评测用例。
- 仅调研候选项目：不要把尚未连接或部署的候选项目登记成正式集成。

### 2. 保持 Registry 证据准确

只有真实连接或部署完成后，才可进入正式集成 Registry。按实际类别选择文件：

- 自建 Site：`registry/mcp-sites.yaml`，类型为 `owner-managed-mcp-site`。
- 第三方 MCP 服务：`registry/third-party-mcp.yaml`，类型为 `third-party-mcp-service`。
- 应用或工具连接器：`registry/connectors.yaml`，类型为 `app-connector` 或 `tool-integration`。

遵循仓库当前枚举，不自行发明状态值：

- 集成状态：`connected`、`deployed`、`limited`、`verified`。
- 验证状态：`available`、`used`、`verified`、`partially-verified`、`not-tested`、`limited`。

证据等级含义：

- `available`：工具已开放，但没有证明真实调用成功。
- `used`：已有真实工作流调用记录。
- `verified`：代表性、非破坏性测试成功，并检查了返回结果。
- `partially-verified`：只验证了能力的一部分。

不得仅凭配置存在、README 描述或工具出现在列表中就标记为 `verified`。若上游部分失败、授权缺失或能力未测，应在 `limitations` 中明确记录。

### 3. 保持项目与生产状态分离

- `registry/projects.yaml` 用于登记精选本地源码模块和需要跟踪的外部 GitHub 项目。
- 本地模块必须有真实目录、README、来源说明和可复现的构建/测试说明。
- 外部项目 PR 的 `state`、`draft`、`base_branch`、`head_branch` 必须来自实时核验。
- 代码已提交、测试通过、PR 已合并、Site 已部署、生产验收通过是不同状态，必须分别表述。
- 公开 Hub 不探测或管理私有 Site；不得把本地测试结果写成生产验收。

### 4. Skill 与 MCP 的职责分离

- Skill 负责判断用户意图、选择工作流、安排调用顺序、解释结果和执行验收。
- MCP 负责身份鉴权、参数验证、上游请求、权限隔离、数据解析和只读/写入边界。
- 只能使用当前 MCP schema 中真实存在的工具名、参数和返回字段；不得通过 Skill 虚构工具或暗示存在未实现能力。
- 工具不可用、调用失败或返回不完整时，必须明确说明；不能用猜测补齐结果。
- 入口 `SKILL.md` 保持在 500 行以内；详细规则放入 `references/`，只在相关任务需要时加载。
- 每个 Skill 至少配套正向、负向和异常场景评测，防止误触发和能力幻觉。

## GitHub 修改与发布策略

1. 默认从最新 `main` 创建独立功能分支，先检查是否已有同名分支。
2. 将变更限制在任务范围内；修改前读取原文件，修改后检查完整 diff。
3. 默认通过 Pull Request 交付。用户未明确要求时，不直接向 `main` 提交、不合并 PR。
4. 未经用户明确要求，不部署或修改任何生产 MCP Site、Cloudflare Worker、密钥、环境变量或账号授权。
5. PR 创建后记录实际 URL、分支、提交和检查状态；未运行或尚未完成的 CI 不得描述为通过。
6. 如果 GitHub 写权限不足，提供可审查的补丁或具体操作步骤，不要假称已写入仓库。

## 验证流程

在适用环境中运行：

```bash
python -m pip install PyYAML==6.0.2
python -m unittest discover -s scripts -p 'test_*.py' -v
python scripts/validate_registry.py
```

需要核对公开外部仓库和 PR 实时状态时，再运行：

```bash
GITHUB_TOKEN="<read-only-token>" python scripts/validate_registry.py --check-live
```

- CI 因 GitHub API 限流、网络错误或临时不可用失败时，先判断是否为暂时性故障，不要立即改写 Registry。
- 发现 PR 状态漂移时，先查看真实 PR，再同步更新 `registry/projects.yaml`、状态文档和 README。
- 检查 Markdown 本地链接、YAML 字段、状态枚举、重复 ID、项目路径及敏感信息。
- Skills 变更还必须通过 Skill 元数据、引用文件、行数和评测用例检查。

## 完成前检查

- [ ] 修改有当前分支和原始文件作为依据。
- [ ] Registry 状态与真实连接/部署/验证证据一致。
- [ ] README、Registry、状态文档之间没有互相矛盾。
- [ ] 外部 PR 状态来自实时核验，而不是旧记录。
- [ ] 未提交凭据、私有端点、账号标识、HAR、原始请求响应或个人数据。
- [ ] 未复制未经授权的私有源码或无许可来源代码。
- [ ] 自动化测试和校验结果如实记录。
- [ ] 没有未经授权合并 PR 或修改生产部署。
