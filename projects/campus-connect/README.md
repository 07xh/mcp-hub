# 校园通 MCP

面向站点所有者的只读学习通查询与校园公告工具。MCP 服务入口为 `worker.mjs`，HTTP 路由为 `POST /mcp`。源码、回归测试和匿名验收资料可以公开查看；生产站点保持私有。

参见 [审查修复与部署边界](docs/AUDIT_HARDENING.md)。

## Candidate: weekly actions and readable course materials

- `get_weekly_briefing`: combines the current Beijing week’s timetable, exams,
  and bounded pages of pending homework. Separates overdue and undated items
  and reports per-source coverage. The absence of a year is not a date.
- `list_readable_course_materials` and `parse_course_material`: read only
  visible explicit download links to supported PDF, DOCX and TXT resources on the
  accepted file origins. Discovery returns opaque course/folder-scoped IDs, not
  URLs; reading resolves the ID again, performs a bounded GET with no cookies,
  and rejects redirects. Preview-only and unnamed resources are not read.
- Existing deployments continue to use the original 25 tools. This candidate
  has 28; the optional Skill paths activate only when the connected tool catalog
  exposes them. Tests use synthetic documents; do not infer that the live
  provider exposes downloadable files from its existing metadata-only list.


## 运行时分层

- `worker.mjs` 处理站点身份、会话、HTTP 与 MCP 协议。
- `tools.mjs` 管理 28 项只读工具的名称、参数校验和调用映射；网页与 MCP 复用同一份定义。
- `homework-service.mjs` 处理作业分页、待交聚合和截止时间预算，只接收已授权客户端，不读凭据。
- `upstream.mjs` 连接学习通；`homework.mjs` 和 `attachments.mjs` 分别负责作业页面与附件解析。

私有待交作业接口支持 `course_limit`（1–4），与 MCP 一致；省略时仍每页查最多 4 门课。

## Skill 与 MCP 双线交付

MCP 与 Skill 分开维护，Skill 不会增加 Worker 的服务能力，也不会越过 MCP 的权限边界。

| Skill | 负责的任务 | 明确不负责 |
|---|---|---|
| `campus-briefing` | 本人课表、待交作业、截止时间、考试、进度 | 解题、附件正文、学校公告正文 |
| `assignment-coach` | 本人作业题目、答案、成绩、教师评语、错题；本人互评状态 | 代交作业、修改成绩、给同学评分 |
| `course-materials-tutor` | 课程资料名称、目录、章节、任务点 | 通用资料正文、课程视频播放、进度写入 |
| `document-reading` | 教师/本人作业附件读取、比较、图文证据 | 通用课程资料查找、提交/编辑文件 |
| `campus-notices` | 学习通通知、华水官网公告、校历 | 本人课表和作业待办 |

- **MCP 测试与构建**：`npm run test:mcp`、`npm run build`。Worker 负责身份、只读工具和来源数据，不依赖 Skill 或模型。
- **Skill 测试**：`npm run test:skills`。检查五项 Skill 的边界、工具引用、分页/失败规则和正反向评测案例。
- **插件打包验收**：`npm run test:package`。实际生成 Claude ZIP，解压核验 19 个条目、CRC32、共享引用、无运行时代码/密钥，并重复打包检查 SHA-256 一致。评测 JSON 是场景规格，不代表已完成模型端到端触发测试。
- **Claude Skill 包**：`npm run package:plugin`。输出包含五项 Skill、共享工具映射、共享路由说明、附件适配器、README 和 MIT 许可证；打包时拒绝符号链接、越界路径和疑似密钥。
- 公开仓库的 Claude 包不包含 Worker、凭据或私有 ChatGPT Site App 绑定。ChatGPT App-backed 插件保留私有 App 绑定并单独发布；两端复用相同的五份 `SKILL.md` 和参考文件。
- [共享工具映射](docs/SKILL_TOOL_MAPPING.md)是 canonical MCP 契约；[Skill 路由矩阵](docs/SKILL_ROUTING.md)解决复合请求的主/协作 Skill 选择。**不创建 campus-router**。
- [评测案例说明](evals/README.md)明确区分静态契约测试和真实客户端触发验收。独立打包成功不等于已经安装或通过客户端运行验收。

## 作业题面与查询提速

- `list_pending_homework` 跨课程汇总明确未交的作业。每页最多 4 门课，每门最多返回 12 份；发现截断或失败时保留范围提示。可选查询前 8 份的截止时间，并区分没有可见日期、读取失败、限流和未查。 私有站首页的「待交作业」可直接按课程组翻页，无需等待聊天插件的目录刷新。
- 未交作业可以通过 `list_homework_questions` 读取学校页面实际展示的教师题干、选项、分值及题型。不会作答、提交、返回草稿或读取未公布答案；读取不完整时会明确标注。
- 同一登录会话连续查询时，短暂复用课程及作业入口信息，作业列表、状态、题目和选项仍实时读取。显式调用 `list_courses` 仍从学习通刷新课程。
- [测速与回归验收](docs/PERFORMANCE.md) 将线上计时、模拟请求计数和示意图区分开来。

![校园通作业题面效果示意，使用模拟数据](docs/media/campus-assignment-demo.svg)

## 部署边界

部署目标为 ChatGPT Sites 的 Cloudflare Worker。Sites 原生部署产物为 JavaScript ES 模块，无法直接启动上游 Python 3.10+、requests、PyCryptodome 与 FastMCP 的进程。保留原始 HTTP 客户端及 MIT 许可证作为移植来源，Worker 不加载 Python 文件。若使用原版客户端，需单独的受支持 Python 进程和 HTTPS 托管，并为私有 Site 与该服务建立鉴权；本站采用原生 Worker，无需额外服务器。

在部署之前，在 Sites 环境变量安全设置中配置 `ALLOWED_USER_IDS`、`CHAOXING_PHONE` 和 `CHAOXING_PASSWORD`。`ALLOWED_USER_IDS` 填写 Sites 在可信 `oai-authenticated-user-id` 请求头中提供的站点所有者 ID。该 ID 应在目标站点内核对，不能用邮箱、学习通 UID 或另一个站点的 ID 代替。白名单是逗号分隔的精确匹配，私人使用时只填写所有者本人。缺少白名单或身份不匹配时，网页、API 与 MCP 工具调用均拒绝查询。MCP 工具发现只返回工具的公开定义。

站点须保持所有者私有，身份头必须由可信 Sites 网关提供。安装后在首页点击测试连接。学习通会话在 Worker 实例内最多复用十分钟，按站点、调用者和当前凭据隔离。快照保留每条 Cookie 的有效期，优先使用 Max-Age，恢复和发送请求前都会移除到期项。明确判定会话失效后，读取可重新登录一次。遇到上游人机验证或访问拒绝时结束查询。密钥在 Sites 安全设置中维护。

建议使用 Node 24。运行 `npm ci` 安装锁定依赖，`npm test` 执行完整回归测试，`npm run build` 生成 Worker 部署产物并输出原始和 gzip 大小。部署到自己的 Sites 项目时，请在本地创建 `.openai/hosting.json`，填写该项目的 `project_id`，并设置 `capabilities` 为 `["mcp"]`。生产 Hosting 配置在原站点维护。测试夹具与私有运行配置不进入构建产物。

上游为 [DanMo661/xuexitong-cli](https://github.com/DanMo661/xuexitong-cli)，由 Wu Jiale 以 MIT 许可证发布。见 LICENSE。

## 附件解析说明

作业附件工具在学习通已授权的作业页面读取教师题目附件和本人提交附件。对于未提交作业，只读取教师题目区。先调用 `list_homework_attachments`。当 `downloadable` 为 true 时，使用返回的附件 ID 调用 `parse_homework_attachment`。只有用户明确需要原文件/下载链接时才调用 `download_homework_attachment`。文件上限 8 MiB。DOCX 按段落/表格块读取，XLSX 按工作表行、PPTX 按幻灯片读取，CSV 按记录读取，PDF 按文本页读取，TXT/PY 按行读取。DOCX 正文图片可通过当前 live schema 的可选图片参数分页返回原生 MCP image 内容；没有原生图片内容时不得宣称完成视觉核验。扫描版 PDF 和独立图片可能返回 `ocr_required`；MCP 不调用模型或 OCR。

`list_homework` 开启 `include_deadlines` 后每页最多 8 条。请使用返回的 `next_offset` 翻页。遇到跳转较多或上游错误的单条作业时可使用 `get_homework_detail` 单独查询。作业详情的 `score` 为数值或 `null`。

## 文档解析升级 RC1（历史记录）

- 新增 `office.mjs`：有界 ZIP/OOXML 读取，覆盖 DOCX 表格行、XLSX 工作表/单元格/公式、PPTX 幻灯片文字与表格。
- 改善 CSV 引号、转义和跨行字段解析；为 PDF.js 配置 CMap 路径以改善中文字体映射。
- `parse_homework_attachment` 保留原有分页参数，并增加可选 `include_images`、`image_offset`、`image_limit`；不新增 MCP 工具、不开放提交或写入操作。
- 图片及扫描版 PDF 的文本层不足时标记 `ocr_required`；MCP 不调用模型，不增加 Workers AI 或 AI binding 依赖。DOCX 正文图片可按需以 MCP image content blocks 返回，最多 3 张/次，单张 20 KiB、单次 36 KiB 上限。
- 8 MiB 原始附件限制不变；ZIP 解压边界、CRC32、路径和 XML 实体校验见 [DOC-PARSING-UPGRADE.md](DOC-PARSING-UPGRADE.md)。

**RC1 当时的 CI：** Node 24 下真实依赖安装、59 项测试和 Worker 构建均通过；此前的 LiberationSans URL 提示已消失，仅剩依赖弃用和 Actions 运行时兼容提示。**差分验收：** 学习通真实 DOCX/PY/CSV/TXT 与补充 DOCX 表格、XLSX、PPTX 样本已完成；真实 PDF 文件的 Worker 解析差分仍待验收；DOCX 图片提取已通过合成夹具 CI，真实样本的 13 个 PNG 关系已完成本地 OOXML 核对，但未把原始文件上传到 CI。扫描 PDF 与图片只标记 `ocr_required`，外部 OCR 不属于本 MCP 运行范围。此候选代码进入仓库不代表已部署到私有生产 Site。

## 本地真实 PDF 冒烟验收（RC1）

在 Node 24 环境执行 `npm ci` 后，可直接用本地 PDF 验证 Worker 使用的同一 `parseAttachment` / `unpdf@3.0.0` 路径：

```bash
npm run test:pdf -- "./sample-text.pdf"
npm run test:pdf -- "./sample-scan.pdf"
```

可选参数为页偏移和单次页数（1–20）。脚本只输出页数、每页字符数、状态、OCR 标记和文本 SHA-256，不打印正文；PDF 文件只在本机读取，不上传到 GitHub，也不调用 OCR 或 AI 模型。PDF.js 按解析器现有配置可能从 unpkg 获取静态 CMap 资源；不会把 PDF 内容发送给该资源地址。
