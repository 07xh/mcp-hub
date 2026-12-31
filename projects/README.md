# 可复用源码模块

本目录存放可以独立构建和测试的通用模块，以及经过维护者授权和审查的公开源码归档。

- 每个模块必须有独立说明、构建方法、测试和版本记录。
- 不提交密钥、Cookie、账号数据、HAR、私有部署配置或个人信息。
- 不复制第三方受保护代码、原始 APK、二进制资源或专有素材；涉及逆向研究时只保留独立实现与必要的事实性证据摘要。
- 源码归档不代表模块已接入生产 Site；生产状态必须单独验收并记录。

## 项目索引

- **校园通 MCP v74+**：[查看源码归档](campus-connect/README.md)。共 36 项只读工具，明确区分 **24 项通用学习通工具**与 **12 项华水专用工具**（官网公告/校历、青果教务直连、移动一卡通电费/水控/余额/消费流水）；含 MCP Apps 聊天卡片、标准 OAuth 入口与完整回归测试，生产部署与密钥保留在原私有 Site。

- **B站学习助手 Site MCP v8**：[查看 Worker 源码归档](bilibili-study-site/README.md)。生产部署与独立的 [Python MCP 仓库](https://github.com/07xh/bilibili-study-mcp) 见[状态与验收记录](../docs/bilibili-study-mcp-status.md)。

- **万有引擎标准 MCP**：[正式入口适配与构建说明](everyinfra-connect/README.md)。共享 [MCP OAuth 授权模块](campus-connect/shared-oauth/README.md)，生产绑定由 Cloudflare 独立维护。
