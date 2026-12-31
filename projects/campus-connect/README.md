# 校园通 MCP（Campus Connect）

面向站点所有者的只读校园 MCP 服务。MCP 服务入口为 `worker.mjs`（ChatGPT Sites 原生 Cloudflare Worker）与 `standard-entry.mjs` / `production-entry.mjs`（标准 OAuth MCP 入口），HTTP 路由为 `POST /mcp`。源码、回归测试和匿名验收资料公开可查；生产站点、密钥与个人数据保持私有。

仓库当前共注册 **36 项只读 MCP 工具**，按适用范围明确划分为两大类：
- **通用模块（24 项）**：基于超星学习通，**所有使用学习通的高校均可直接部署使用**；
- **华北水利水电大学（华水）专用模块（12 项）**：对接华水官网公告/校历、华水青果移动教务与华水移动一卡通，**未配置对应环境变量时自动停用，不影响通用学习通功能**。

参见 [审查修复与部署边界](docs/AUDIT_HARDENING.md)。

---

## 能力范围总览（通用 vs 华水专用）

| 所属范围 | 子模块 | 工具数 | 适用对象 | 依赖上游 | 是否需要额外凭据 |
| :--- | :--- | :---: | :--- | :--- | :--- |
| **通用（所有高校）** | **学习通只读查询**（课表、待交作业、题面/判分/错题、附件解析、课程资料、考试、通知、本周简报） | **24** | 所有学习通用户 | 超星学习通 | 必配 `ALLOWED_USER_IDS`、`CHAOXING_PHONE`、`CHAOXING_PASSWORD` |
| **华水专用** | **华水官网公告与校历** | **4** | 仅华北水利水电大学 | `www.ncwu.edu.cn` / `www2.ncwu.edu.cn` | 无需额外账号（受所有者白名单保护） |
| **华水专用** | **华水青果教务直连**（教学楼、空教室、教务课表、考场座位号） | **4** | 仅华北水利水电大学 | `jwmis.ncwu.edu.cn` | 可选，需独立绑定 `NCWU_OWNER_ID`、`NCWU_STUDENT_ID` |
| **华水专用** | **华水移动一卡通**（宿舍剩余电量、用水明细、校园卡余额、食堂/全量消费流水） | **4** | 仅华北水利水电大学 | `mobile-ykt.ncwu.edu.cn` | 可选，需独立绑定 `YKT_USER_ID`、`YKT_TOKEN`（查电费另需 `YKT_ROOM_JSON`） |

> **其他高校部署提示**：非华北水利水电大学用户只需配置**通用学习通**的 3 个环境变量即可使用全部 24 项通用学习通工具；华水青果教务与一卡通模块未配置对应环境变量时不会启用，华水官网公告模块可按需忽略或替换为本校官网解析。

---

## 一、通用模块：学习通只读查询（24 项 · 所有高校通用）

### 工具清单
- **连接与总览**：`connection_status`、`get_weekly_briefing`、`list_courses`、`get_schedule`、`list_exams`、`list_notices`、`get_progress`、`list_chapters`
- **作业与判分**：`list_homework`、`list_pending_homework`、`get_homework_detail`、`get_homework_peer_review`、`list_homework_questions`、`list_homework_answers`、`list_published_homework_answers`、`get_homework_grading`、`search_homework_mistakes`
- **作业附件**：`list_homework_attachments`、`download_homework_attachment`、`parse_homework_attachment`
- **课程资料**：`list_materials`、`find_materials`、`list_readable_course_materials`、`parse_course_material`

### 核心能力与边界
- **本周简报与可读课件**：`get_weekly_briefing` 汇总北京时间本周课表、考试与分页待交截止时间；`list_readable_course_materials` 与 `parse_course_material` 仅读取明确显示下载入口的 PDF/DOCX/TXT，按不透明句柄重查、不接收 URL、拒绝重定向。
- **作业题面与分页**：`list_pending_homework` 跨课程按页汇总未交作业（每页最多 4 门课、每门最多 12 份）；`list_homework` 开启 `include_deadlines` 后每页最多 8 条；`list_homework_questions` 仅只读查看可见题面，不作答、不提交。
- **作业附件解析**：仅读取授权页面可见附件（未交作业仅读教师题目区），单文件上限 **8 MiB**。支持 DOCX（段落、表格与内嵌图片按需分页返回 MCP image blocks）、PDF（文本层分页）、XLSX、PPTX、CSV、TXT/PY（按纯文本读取不执行）。扫描版 PDF 与独立图片仅标记 `ocr_required`，MCP 不调用 AI 模型或外部 OCR。

---

## 二、华北水利水电大学（华水）专用模块（12 项）

以下三个子模块专用于**华北水利水电大学**，非华水用户无需配置：

### 2.1 华水官网公开公告与校历（4 项 · 华水专用）
- `list_ncwu_notices`：查看学校官网（`school`）、教务处（`academic`）、学生工作处（`student`）、江淮校区（`jianghuai`）公告。
- `search_ncwu_notices`：按标题与列表摘要检索华水公告。
- `get_ncwu_notice`：读取公告正文与学校官网附件链接。
- `get_ncwu_calendar`：读取教务处校历页面及各学年附件链接。

### 2.2 华水青果教务直连只读查询（4 项 · 华水专用）
四项工具共用独立账号绑定，与其他白名单账号隔离：
- **配置**：在 Sites 环境变量中设置 `NCWU_OWNER_ID`（须在 `ALLOWED_USER_IDS` 中）与 `NCWU_STUDENT_ID`（本人华水学号），可选 `NCWU_SCHOOL_CODE`（默认 `10078`）。
- **工具**：`list_ncwu_buildings`（三校区教学楼清单）、`list_ncwu_empty_classrooms`（按校区/教学楼/日期/节次查实时空教室）、`get_jwmis_schedule`（青果教务实时周课表，寒暑假建议指定 5 位学期码）、`list_jwmis_exams`（考试时间、考场教室与座位号）。
- **边界**：工具不接受外部传入学号，严格仅查询绑定本人；不要在聊天或源码中填写凭据；移除绑定即可停用；上游异常时不得解释为空课表或无考试。

### 2.3 华水移动一卡通只读查询（4 项 · 华水专用）
仅对通过 `ALLOWED_USER_IDS` 且与 `YKT_USER_ID` 匹配的账号开放：
- **工具**：
  - `get_dorm_electricity`：查询已绑定宿舍剩余电量与电价（折算值仅为估算而非余额）。
  - `list_water_trades`：按日期分页查询用水消费明细（`amt` 单位为元，`pageNo` 从 `0` 开始每页 20 条，按 `next_page` 翻页至 `null` 后汇总）。
  - `get_card_balance`：查询本人华水校园卡实时余额（`balance_yuan`，不返回姓名与学号）。
  - `list_card_trades`：按日期查询本人一卡通全量消费、充值与补助流水（含食堂窗口与商户名，`tradeType` 可选 `all` / `consume` / `recharge` / `subsidy`，每页 30 条，按 `next_page` 翻页至 `null` 后汇总）。
  - 以上工具均为纯只读，不提供充值、支付或设备控制。
- **基础绑定**：配置 `YKT_USER_ID`、`YKT_TOKEN`、`YKT_ROOM_JSON`（仅学校要求时配 `YKT_TICKET`），不要上传完整 HAR；`connection_status` 中的 `utilities` 仅表示是否已配置，不证明会话仍有效。
- **自动续期（可选）**：另设 `YKT_REFRESH` 与随机 32 字节 Base64 密钥 `YKT_KEY`，遇 HTTP `401` 自动续期一次并将轮换后的令牌经 **AES-GCM** 加密存入当前 Site 的 `BUCKET`（按绑定隔离），无需定时任务；解绑时移除全部 `YKT_*` 密钥，重绑时更换新密钥。

---

## 三、环境变量配置清单

| 环境变量 | 所属模块 | 必填 | 说明 |
| :--- | :--- | :---: | :--- |
| `ALLOWED_USER_IDS` | **通用（全站）** | 是 | Sites 可信头 `oai-authenticated-user-id` 白名单，逗号分隔精确匹配 |
| `CHAOXING_PHONE` | **通用（学习通）** | 是 | 学习通登录手机号 |
| `CHAOXING_PASSWORD` | **通用（学习通）** | 是 | 学习通登录密码 |
| `NCWU_OWNER_ID` | **华水专用（青果）** | 否 | 绑定青果权限的所有者 ID（须在 `ALLOWED_USER_IDS` 中） |
| `NCWU_STUDENT_ID` | **华水专用（青果）** | 否 | 本人华水学号 |
| `NCWU_SCHOOL_CODE` | **华水专用（青果）** | 否 | 学校代码，默认 `10078` |
| `YKT_USER_ID` | **华水专用（一卡通）** | 否 | 绑定一卡通权限的所有者 ID（须在 `ALLOWED_USER_IDS` 中） |
| `YKT_TOKEN` | **华水专用（一卡通）** | 否 | 移动一卡通有效访问令牌 |
| `YKT_ROOM_JSON` | **华水专用（一卡通）** | 否 | 宿舍房间查询参数 JSON |
| `YKT_TICKET` | **华水专用（一卡通）** | 否 | 仅学校要求时配置的票据 Cookie |
| `YKT_REFRESH` | **华水专用（一卡通续期）** | 否 | 自动续期用 Refresh Token |
| `YKT_KEY` | **华水专用（一卡通续期）** | 否 | 随机 32 字节 Base64 密钥，用于加密存入 `BUCKET` |

---

## 四、聊天卡片（MCP Apps）

九个列表查询共用一份静态 MCP Apps 资源（待交作业、单科作业、课程、课表、考试、学习通通知、华水公告列表和搜索、本周安排），同时保留原始文本结果与结构化数据。卡片不含用户数据或外部脚本；改动卡片时须同步更新 `chat/server.mjs` 中的资源版本以免命中旧缓存。勾选仅作为追问引用（每张卡片最多 10 项），不发送聊天消息，不提交或批改作业，不把成绩和题目答案写入引用。

---

## 五、运行时分层与 Skill 双线交付

- `worker.mjs`：站点身份、会话隔离、HTTP 与 MCP 协议（含 MCP Apps 聊天卡片资源）。
- `tools.mjs`：36 项只读工具定义、参数校验与分发。
- `upstream.mjs` / `homework-service.mjs` / `homework.mjs` / `attachments.mjs` / `course-material-service.mjs`：通用学习通上游、作业与附件解析。
- `ncwu.mjs` / `jwmis-wap.mjs` / `utilities.mjs` / `ykt-session.mjs`：**华水专用**官网公告、青果移动教务直连与移动一卡通模块。
- `standard-entry.mjs` / `production-entry.mjs` / `shared-oauth/`：标准 OAuth MCP 入口与生产统一适配。

MCP 与 Skill 分开维护，Skill 不增加 Worker 能力也不越过只读边界（详见 [共享工具映射](docs/SKILL_TOOL_MAPPING.md) 与 [Skill 路由矩阵](docs/SKILL_ROUTING.md)）：

| Skill | 负责的任务 | 明确不负责 |
| :--- | :--- | :--- |
| `campus-briefing` | 本人课表、待交作业、截止时间、考试、进度 | 解题、附件正文、学校公告正文 |
| `assignment-coach` | 本人作业题目、答案、成绩、教师评语、错题、互评状态 | 代交作业、修改成绩、给同学评分 |
| `course-materials-tutor` | 课程资料名称、目录、章节、任务点 | 通用资料正文、课程视频播放、进度写入 |
| `document-reading` | 教师/本人作业附件读取、比较、图文证据 | 通用课程资料查找、提交/编辑文件 |
| `campus-notices` | 学习通通知、华水官网公告、校历 | 本人课表和作业待办 |

---

## 六、本地校验、构建与部署边界

建议使用 **Node 24**：
```bash
npm ci
npm test              # 依次执行 test:mcp、test:skills、test:package
npm run build         # 构建 ChatGPT Sites Worker (dist/server/index.js)
npm run build:standard
npm run test:oauth
npm run build:production
npm run package:plugin
```

- 站点须保持所有者私有，身份头由可信 Sites 网关提供；学习通会话在 Worker 内最多复用 10 分钟并按站点、调用者和凭据隔离；公开仓库不包含私有 `.openai/hosting.json`、站点地址、凭据或个人数据。
- 上游为 [DanMo661/xuexitong-cli](https://github.com/DanMo661/xuexitong-cli)，由 Wu Jiale 以 MIT 许可证发布，详见 [LICENSE](LICENSE)。
