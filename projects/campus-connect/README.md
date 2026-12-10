# 校园通 MCP v47

此目录归档生产第 47 版的源码和测试，源提交为 `d3af070`。MCP 服务入口是 `worker.mjs`，HTTP 路由为 `POST /mcp`。当前开发分支加入文档解析升级 RC1 候选（Draft PR [#7](https://github.com/07xh/mcp-hub/pull/7)）；Node 24 下真实依赖 CI 已通过（53/53 测试及 Worker 构建），但在单独发布和 Site 验收前，生产 Site 仍以原 v47 部署为准。

面向站点所有者的学习通只读查询。部署目标为 ChatGPT Sites 的 Cloudflare Worker。Sites 原生部署产物为 JavaScript ES 模块，无法直接启动上游 Python 3.10+、requests、PyCryptodome 与 FastMCP 的进程。保留原始 HTTP 客户端及 MIT 许可证作为移植来源，Worker 不加载 Python 文件。若使用原版客户端，需单独的受支持 Python 进程和 HTTPS 托管，并为私有 Site 与该服务建立鉴权；本站采用原生 Worker，无需额外服务器。

在部署之前，在 Sites 环境变量安全设置中配置 `ALLOWED_USER_IDS`、`CHAOXING_PHONE` 和 `CHAOXING_PASSWORD`。`ALLOWED_USER_IDS` 填写 Sites 在可信 `oai-authenticated-user-id` 请求头中提供的站点所有者 ID。该 ID 应在目标站点内核对，不能用邮箱、学习通 UID 或另一个站点的 ID 代替。白名单是逗号分隔的精确匹配，私人使用时只填写所有者本人。缺少白名单或身份不匹配时，网页、API 与 MCP 工具调用均拒绝查询。MCP 工具发现只返回工具的公开定义。

站点须保持所有者私有，身份头必须由可信 Sites 网关提供。安装后在首页点击测试连接。学习通会话在 Worker 实例内最多复用十分钟，按站点、调用者和当前凭据隔离。快照保留每条 Cookie 的有效期，优先使用 Max-Age，恢复和发送请求前都会移除到期项。明确判定会话失效后，读取可重新登录一次。遇到上游人机验证或访问拒绝时结束查询。密钥在 Sites 安全设置中维护。

建议使用 Node 24。运行 `npm ci` 安装锁定依赖，`npm test` 执行完整回归测试，`npm run build` 生成 Worker 部署产物并输出原始和 gzip 大小。部署到自己的 Sites 项目时，请在本地创建 `.openai/hosting.json`，填写该项目的 `project_id`，并设置 `capabilities` 为 `["mcp"]`。生产 Hosting 配置在原站点维护。测试夹具与私有运行配置不进入构建产物。

上游为 [DanMo661/xuexitong-cli](https://github.com/DanMo661/xuexitong-cli)，由 Wu Jiale 以 MIT 许可证发布。见 LICENSE。


作业附件工具在学习通已授权的作业页面读取教师题目附件和本人提交附件。对于未提交作业，只读取教师题目区。先调用 `list_homework_attachments`。当 `downloadable` 为 true 时，使用返回的附件 ID 调用 `download_homework_attachment` 或 `parse_homework_attachment`。生成下载链接时只验证访问入口，`size_bytes` 为 `null`，点击后才获取文件并校验。文件上限 8 MiB。RC1 候选增加 DOCX 段落/表格行、XLSX 工作表行、PPTX 幻灯片文字/表格和更完整的 CSV 记录解析；保留 PDF 文本层、TXT/PY 分页。可显式传入 `ocr=true` 尝试图片或扫描 PDF OCR，但只有 Sites 配置 `AI` binding 时才会调用，默认关闭。OCR binding 尚未配置，不代表生产站已具备 OCR。

`list_homework` 开启 `include_deadlines` 后每页最多 8 条。请使用返回的 `next_offset` 翻页。遇到跳转较多或上游错误的单条作业时可使用 `get_homework_detail` 单独查询。作业详情的 `score` 为数值或 `null`。


## 文档解析升级 RC1（开发候选，未部署）

- 新增 `office.mjs`：有界 ZIP/OOXML 读取，覆盖 DOCX 表格行、XLSX 工作表/单元格/公式、PPTX 幻灯片文字与表格。
- 改善 CSV 引号、转义和跨行字段解析；为 PDF.js 配置 CMap 路径以改善中文字体映射。
- `parse_homework_attachment` 增加可选 `ocr` 参数，不新增 MCP 工具、不开放提交或写入操作。
- OCR 仅在显式 `ocr=true` 且运行环境提供 `AI` binding 时调用；当前公开源码不包含 Site Hosting 配置，生产站是否启用需另行核验。
- 8 MiB 原始附件限制不变；ZIP 解压边界、CRC32、路径和 XML 实体校验见 [DOC-PARSING-UPGRADE.md](DOC-PARSING-UPGRADE.md)。

**RC1 基线 CI：** Node 24 下真实依赖安装、53 项测试和 Worker 构建均通过；但 PDF 字体资源日志仍有非阻断提示。**剩余发布门槛：** 使用真实学习通 DOCX/PDF/XLSX/PPTX/扫描 PDF 样本做差分验收，并在目标 Site 核实 OCR binding。此候选代码进入仓库不代表已部署到私有生产 Site。


## 文档读取架构与 Skill

- [Campus Document Architecture v1.0](../../docs/superpowers/specs/2026-12-10-campus-document-architecture-design.md)
- [P0：动态能力元数据与 Document Reading Skill](../../docs/superpowers/plans/2026-12-10-campus-document-p0-plan.md)
- [P1：ContentBlock 与安全分页](../../docs/superpowers/plans/2026-12-10-campus-document-p1-plan.md)
- [Skill 源码](skills/document-reading/SKILL.md)

P0 基于冻结的 RC1 候选快照开发。P0 分支 Node 24 CI 为 69/69 测试通过，Worker 构建通过。现有校园通插件已更新至 1.0.2，原 Site/App 绑定保留。生产 Site 仍保持 v47，尚未部署 P0 Worker；因此线上暂不提供 `get_document_capabilities`。Skill 已提供旧版工具描述回退。OCR 仍需显式请求且依赖运行环境的 AI binding。
