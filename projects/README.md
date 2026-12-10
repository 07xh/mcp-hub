# 可复用源码模块

本目录仅存放经过来源与安全审查、可以独立构建和测试的通用模块，不作为完整私有 MCP Site 源码的镜像。

- 每个模块必须有独立说明、构建方法、测试和版本记录。
- 不提交密钥、Cookie、账号数据、HAR、私有部署配置或个人信息。
- 不复制第三方受保护代码、原始 APK、二进制资源或专有素材；涉及逆向研究时只保留独立实现与必要的事实性证据摘要。
- 源码归档不代表模块已接入生产 Site；生产状态必须单独验收并记录。

## 独立项目索引（不镜像完整源码）

- **B站学习助手**：[07xh/bilibili-study-mcp](https://github.com/07xh/bilibili-study-mcp) 是独立维护的完整 MCP 项目，不复制到本目录。Hub 只记录线上 Site、Python 主分支和未合并 PR 的交付状态，见 [状态与验收记录](../docs/bilibili-study-mcp-status.md)。

- **Campus Attachment Intelligence v0.2.0**：位于 `campus-attachment-intelligence/`，新增无依赖 DOCX/XLSX/PPTX OOXML 解析、结构化归一、语义区域提示、内容块校验和 Word 回填计划；仍为隔离模块，未接入私有生产 Site。详见 [项目说明](campus-attachment-intelligence/README.md) 与 [集成门禁](campus-attachment-intelligence/TECHNICAL_NOTES.md)。
