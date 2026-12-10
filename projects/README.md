# 可复用源码模块

本目录存放可以独立构建和测试的通用模块，以及经过维护者授权和审查的公开源码归档。

- 每个模块必须有独立说明、构建方法、测试和版本记录。
- 不提交密钥、Cookie、账号数据、HAR、私有部署配置或个人信息。
- 不复制第三方受保护代码、原始 APK、二进制资源或专有素材；涉及逆向研究时只保留独立实现与必要的事实性证据摘要。
- 源码归档不代表模块已接入生产 Site；生产状态必须单独验收并记录。

## 项目索引

- **校园通 MCP v47**：[查看源码归档](campus-connect/README.md)。当前生产部署保留在原私有 Site；文档解析升级 RC1 在 [Draft PR #7](https://github.com/07xh/mcp-hub/pull/7) 开发；Node 24 CI 的 54 项测试和构建通过，学习通 DOCX/PY/CSV/TXT 与补充 Office 样本差分已完成，真实 PDF/OCR 验收和生产部署仍待完成。

- **B站学习助手**：[07xh/bilibili-study-mcp](https://github.com/07xh/bilibili-study-mcp) 是独立维护的完整 MCP 项目，不复制到本目录。Hub 只记录线上 Site、Python 主分支和未合并 PR 的交付状态，见 [状态与验收记录](../docs/bilibili-study-mcp-status.md)。
