# MCP Hub 可复用 Skills

本目录存放可在支持 Agent Skills 的客户端中复用的工作流说明。Skills 负责意图识别、工具编排、结果解释和验收；实际权限、参数校验、数据访问与解析仍由 MCP 服务实现。

## 当前 Skills

| Skill | 用途 | 依赖 |
|---|---|---|
| [chaoxing-attachment-reading](chaoxing-attachment-reading/SKILL.md) | 读取、分页解析和总结本人有权访问的学习通作业附件 | 校园通 MCP 附件工具 |
| [mcp-hub-maintenance](mcp-hub-maintenance/SKILL.md) | 维护 MCP Hub Registry、文档、精选源码与外部项目状态 | GitHub 连接器及仓库校验脚本 |

## 使用约定

- 将每个 Skill 目录作为独立包分发；入口文件固定为 `SKILL.md`。
- 只在触发条件匹配时加载 Skill；按需读取 `references/` 中的细节。
- Skill 不会增加 MCP 工具，也不能替代服务端权限控制。
- 工具名称、参数和能力以当前连接器暴露的 schema 及对应 MCP 源码为准。
- 维护者修改工具行为后，应同步审查相关 Skill 和评测用例。
- 入口 `SKILL.md` 控制在 500 行以内，避免每次触发都加载完整参考资料。

## 评测

见 [工作流评测用例](evals/workflow-evaluation.md)。仓库 CI 会检查入口元数据、行数、引用文件和基础负面用例标记。
