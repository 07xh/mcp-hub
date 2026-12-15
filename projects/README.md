# 可复用源码模块

本目录存放可以独立构建和测试的通用模块，以及经过维护者授权和审查的公开源码归档。

- 每个模块必须有独立说明、构建方法、测试和版本记录。
- 不提交密钥、Cookie、账号数据、HAR、私有部署配置或个人信息。
- 不复制第三方受保护代码、原始 APK、二进制资源或专有素材；涉及逆向研究时只保留独立实现与必要的事实性证据摘要。
- 源码归档不代表模块已接入生产 Site；生产状态必须单独验收并记录。

## 项目索引

- **校园通 MCP v47**：[查看源码归档](campus-connect/README.md)。生产部署保留在原私有 Site；文档解析升级 RC1 见 [Draft PR #7](https://github.com/07xh/mcp-hub/pull/7)，Node 24 CI 56/56 通过，真实 PDF/OCR 验收仍待完成。

- **B站学习助手 Site MCP v8**：[查看 Worker 源码归档](bilibili-study-site/README.md)。生产部署与独立的 [Python MCP 仓库](https://github.com/07xh/bilibili-study-mcp) 见[状态与验收记录](../docs/bilibili-study-mcp-status.md)。

- **车来了实时公交 MCP Worker v0.1.0（候选）**：[查看源码与验收记录](chelaile-worker-mcp/README.md)。MCP 客户端初始化、12 项工具发现、Bearer 鉴权、14 项单测、live upstream smoke 和 Wrangler 构建通过；邓州火车站部分线路可用，信阳/罗山附近查询无可信距离，已加 `proximityVerified` 警告。未部署、未接入生产 12306 Site。
