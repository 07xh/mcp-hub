# 校园通 v39｜源码结构与能力核对

> 本文记录最初的 `xiaoyuantong-mcp-v39-source.zip` 源码基线，并与早期 `campus-xxt-gateway` FastAPI 网关源码对照。后续修复版源码提交 `59c4cde` 已另行核对，见[校园通 v39 修复版报告](campus-connect-v39-fixed.md)。本文中的原始测试记录属于初始源码审计时点，不代表修复版状态。

## 一、核对结论

当前 v39 源码是面向 ChatGPT Sites 的 **Cloudflare Worker 原生 JavaScript ES 模块**，不是早期 FastAPI/Python 网关的简单打包版。

- Worker 入口：`worker.mjs`
- 学习通请求、登录和会话处理：`upstream.mjs`
- 作业页面与题目解析：`homework.mjs`
- 作业附件发现、下载与解析：`attachments.mjs`
- 华水公开公告与校历：`ncwu.mjs`
- Sites 页面：`page.mjs`、`page-script.mjs`、`page-style.mjs`
- 上游 MIT 客户端参考：`vendor/client.py`
- 构建入口：`build.mjs`
- 依赖清单：`package.json`

Worker 实际运行的是 JavaScript。README 明确说明，`vendor/client.py` 保留为上游实现与移植参考，Worker 不会启动 Python 进程。

## 二、与早期个人网关源码的对照

早期 `campus-xxt-gateway` 是一个独立 FastAPI 只读 HTTP 适配层：

- 通过 `CAMPUS_API_KEY` 的 Bearer Token 保护 HTTP 接口；
- 通过固定的 11 项工具白名单调用 `xuexitong_mcp.server`；
- 使用 Pydantic 严格校验参数；
- 使用进程级锁限制同一账号并发调用；
- 通过 pytest 对鉴权、参数、白名单和错误处理进行测试。

当前 v39 则把服务集成到 ChatGPT Sites / Cloudflare Worker：

- 通过 Sites 注入的已登录用户身份限制工具调用和附件下载；
- 在 Sites 安全设置中读取 `CHAOXING_PHONE` 与 `CHAOXING_PASSWORD`；
- 使用 JavaScript 客户端在 Worker 内处理登录、会话 Cookie 和只读请求；
- 通过 MCP `tools/list` 与 `tools/call` 暴露工具；
- 通过 Node.js 内置测试运行器组织测试。

### 工具名称和功能迁移

早期网关有 11 个工具名。v39 中有 9 个保持同名：

- `list_courses`
- `get_schedule`
- `list_homework`
- `get_homework_detail`
- `list_exams`
- `list_chapters`
- `list_notices`
- `list_materials`
- `find_materials`

另外两项发生了接口调整：

| 早期网关 | v39 | 核对说明 |
|---|---|---|
| `get_progress_overview` | `get_progress` | 新版通过课程章节查询返回进度摘要 |
| `get_homework_deadlines` | `list_homework` | 新版在作业列表中提供 `include_deadlines` 选项，不再单独注册截止日期工具 |

因此，v39 不是对早期 11 项 HTTP API 的逐字兼容版本。若仍有外部客户端依赖早期路由或参数，需要单独做兼容映射，不能直接假设旧 API 可原样调用。

早期网关的进程级并发锁也没有以相同形式出现在当前 Worker 入口中。v39 在每次工具调用中创建学习通客户端实例，并在实例内维护会话 Cookie。并发行为应以线上运行环境进一步验收，不应把旧网关的锁机制描述为 v39 已保留。

## 三、v39 的 24 项 MCP 工具

### A. 学习通基础查询（11 项）

| 工具 | 作用 |
|---|---|
| `connection_status` | 查看授权配置状态；可选择实际验证连接 |
| `list_courses` | 列出本人课程及课程标识、教师 |
| `get_schedule` | 查询指定教学周课表，日期按北京时间 |
| `list_homework` | 查询课程作业及状态，可选择读取截止日期 |
| `get_homework_detail` | 查询单份作业的题量、满分、时间和得分 |
| `list_exams` | 查询本人考试安排与状态 |
| `get_progress` | 查询课程任务点进度摘要 |
| `list_chapters` | 查询课程章节与任务点状态 |
| `list_notices` | 查询学习通通知，可按关键词、未读状态筛选 |
| `list_materials` | 列出课程资料及文件夹，可按路径逐层读取 |
| `find_materials` | 按名称搜索课程资料和文件夹 |

### B. 作业内容与成绩读取（6 项）

| 工具 | 作用与边界 |
|---|---|
| `get_homework_peer_review` | 验证本人作业互评入口和状态；源码明确不提供独立互评明细 |
| `list_homework_questions` | 分页读取已交作业题干、题型、选项、图片、公式和分值 |
| `list_homework_answers` | 分页读取学习通成绩页显示的本人作答 |
| `list_published_homework_answers` | 分页读取成绩页已公开的正确答案或参考答案 |
| `get_homework_grading` | 分页读取本人得分、判分和教师评语 |
| `search_homework_mistakes` | 在本人错题及部分得分题中按题干关键词检索 |

这些工具读取学习通当前向本人展示的内容，不代表可以修改答案、成绩或教师评语。

### C. 作业附件（3 项）

| 工具 | 作用 |
|---|---|
| `list_homework_attachments` | 列出本人可访问的教师题目附件和本人提交附件 |
| `download_homework_attachment` | 校验附件权限并返回站点所有者可使用的下载链接 |
| `parse_homework_attachment` | 按页、段或行分页读取附件内容 |

源码中的附件处理边界：

- 单个附件最大 8 MiB。
- DOCX：读取正文段落。
- PDF：读取文本层并按页分页；扫描图片型 PDF 可能没有可提取文本。
- TXT、CSV、PY：按文本行分页读取。
- Python 文件按文本读取，不执行附件中的代码。
- 解析接口每次最多返回 5 个分页项目。
- 下载权限遵循学习通页面和附件本身的授权状态；遇到人工验证、拒绝访问或未开放下载时，不应绕过限制。

### D. 华水公开信息（4 项）

| 工具 | 作用 |
|---|---|
| `list_ncwu_notices` | 查询学校官网、教务处、学生工作处、江淮校区公告 |
| `search_ncwu_notices` | 按标题和列表摘要搜索公告 |
| `get_ncwu_notice` | 读取公告正文和公开附件链接 |
| `get_ncwu_calendar` | 读取教务处校历页面和学年附件链接 |

源码设置了 30 分钟公告缓存，并限制公告来源域名和分页范围。

## 四、源码目录职责

| 文件 | 职责 |
|---|---|
| `worker.mjs` | Worker 入口、MCP JSON-RPC、工具注册、参数验证、登录态检查 |
| `upstream.mjs` | 学习通登录、请求、会话 Cookie、课程/作业/课表/资料查询 |
| `homework.mjs` | HTML 结构解析、题目、选项、答案、评分和互评入口识别 |
| `attachments.mjs` | 附件发现、下载地址验证、文件读取、DOCX/PDF/文本解析 |
| `ncwu.mjs` | 学校公告、公告正文、校历读取与缓存 |
| `page.mjs` | Sites 首页 HTML |
| `page-script.mjs` | 页面交互和公告展示 |
| `page-style.mjs` | 页面样式 |
| `vendor/client.py` | 上游 MIT Python 客户端参考文件，不是 Worker 运行时 |
| `*.test.mjs` | 离线模拟与单元测试 |
| `build.mjs` | 使用 esbuild 生成 Worker JavaScript 部署产物 |

## 五、安全与隐私审查

源码使用 Sites 安全设置中的学习通账号凭据，不应把账号密码、会话 Cookie 或密钥放入公开仓库、聊天、命令行历史或日志。

本次上传的源码归档包含部署专用元数据，包括 Hosting 项目标识和私有站点地址。因此：

- 本文只记录安全的架构和能力信息；
- 不把未经清理的源码 ZIP 或部署元数据提交到公开 MCP Hub；
- 源码归档应保存在用户自己的私有位置；
- 对外发布源码副本前，应移除部署专用标识，并将站点地址改为安全配置项。

源码中的 MCP 工具定义均声明为只读提示，当前 24 项工具未发现作业提交、成绩修改、课程写入或删除工具。登录本身会向学习通认证接口提交登录请求，但工具业务范围是查询和读取。

## 六、本次静态核验结果

核验对象：维护者提供的 `xiaoyuantong-mcp-v39-source.zip`。

| 检查项 | 结果 | 说明 |
|---|---|---|
| 工具清单 | 通过 | 静态识别到 24 项 MCP 工具，无重复名称 |
| 工具边界 | 通过 | 24 项工具均声明只读提示；未发现作业提交或成绩写入工具 |
| JavaScript 语法 | 通过 | 12 个 `.mjs` 文件均通过 `node --check` |
| 作业解析单元测试 | 通过 | `homework.test.mjs`：4/4 通过 |
| 完整 npm 测试 | 未完成 | `attachments.test.mjs` 与 `mock.test.mjs` 在模块加载阶段因本地尚未安装 `unpdf` 而失败，并非测试断言失败 |
| 依赖安装 | 受限 | `package.json` 和 `package-lock.json` 已声明并锁定 `unpdf@3.0.0`、`esbuild@0.28.2`；本地 npm 缓存未命中，`npm ci` 在本次执行环境中超时 |
| 构建产物 | 未完成 | 已尝试 `npm run build`，但因本地未安装 `esbuild` 而在模块加载阶段中止 |
| 线上账号登录 | 不在本次静态审计范围 | 不在本次审计中使用账号密码发起新的真实登录 |

此前对话已记录线上 v39 的附件真实验收结果；该记录与本次源码静态测试分开看待。静态测试未完成，不代表线上功能失败；线上曾成功也不等于本次完整测试套件已通过。另见[校园通 v39 代码审查与修复清单](campus-connect-v39-audit.md)，其中逐项核对了 3 项 P0、8 项 P1、5 项 P2，并修正了原方案中白名单未配置时仍放行的 fail-open 问题。

## 七、公开仓库维护原则

MCP Hub 是公开能力目录，不是私有部署包仓库。当前源码归档不直接提交到公开仓库，以免泄露部署专用元数据。若未来需要公开发布可复用版本，应先完成：

1. 移除私有 Hosting 项目标识和私有 Site 地址。
2. 将部署地址改为环境配置或构建时配置。
3. 审查全部文件、测试夹具和构建产物，确认无凭据与个人数据。
4. 安装锁定依赖后运行完整测试与构建。
5. 保留上游 MIT License 和必要版权声明。
