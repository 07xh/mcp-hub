## 2026-12-11

- 新增 `projects/chelaile-worker-mcp/` 候选模块：采用 Cloudflare Agents SDK v2 的无状态 Streamable HTTP MCP Worker，提供 12 项只读公交工具；强制 Bearer Secret，禁用 CORS，移除云端 IP 定位和重复的公交换乘规划入口。
- 基于 Justintunsday/chelaile-api-server 的 MIT Worker 兼容业务逻辑，保留上游请求超时、重试、手动跳转和 16 MiB 响应上限；移植 KamijoToma 的全日历史时刻表回退与 `at_time`，并区分前一日和前两日回退来源。
- 新增时刻表回归测试，覆盖嵌套结构、晚间末班车回退、严格晚于指定时间、历史回退、无后续班次和异常时间过滤。
- 加固上游 JSONP envelope 解析：扫描器正确处理字符串内的 `{}` 和转义引号，新增 5 项响应封装回归测试。
- 新增官方 MCP Streamable HTTP 客户端端到端冒烟：本地 Wrangler Worker 初始化、12 项 tools/list、Bearer 缺失/查询参数绕过拒绝和参数校验通过；升级 Wrangler 至 4.173.1 以匹配 2026-12-11 compatibility date。
- CI 现为通过：TypeScript、14 项单测、MCP 客户端/鉴权、实时上游探测和 Worker dry-run build 全绿。
- 实测城市 ID：信阳 450、南阳 029；罗山和邓州没有独立城市条目。信阳/罗山坐标查询返回无距离的市区默认站点，WGS-84 与 GCJ-02 诊断结果一致；新增 `proximityVerified` 与提示，防止误报“附近公交”。
- 邓州火车站附近 15 m 命中 `邓州12/4/2`；邓州12路详情为火车站→金营、07:00–18:20、1 元。晚间实测 `realData=true` 但车辆数为 0，尚未取得运营时段的真实 ETA。
- 该模块仍为候选：未部署 Worker、未接入生产 12306 Site；信阳/罗山公交继续使用高德静态站点与路线信息，邓州只确认部分线路覆盖。

## 2026-12-10

- 基于校园通 v47 源码建立文档解析升级 RC1 候选分支：新增 DOCX 表格及正文内嵌图片提取、XLSX、PPTX、CSV 结构化解析和 PDF CMap 配置；扫描 PDF/图片仅标记 `ocr_required`，不调用 AI 模型；保留 24 项只读工具与 8 MiB 原始附件上限。
- 使用私有学习通附件及本地补充 Office 样本完成差分：DOCX/PY/CSV/TXT 与 v47 输出一致；XLSX 303 行和 PPTX 175 页对照通过。修复空白 XLSX 单元格导致的列引用左移，新增回归测试。
- Node 24 真实依赖 CI PR Run [#48565013222](https://github.com/07xh/mcp-hub/actions/runs/48565013222) 为 59/59 测试通过并成功构建；CMap 固定到 PDF.js 6.5.438，移除 useSystemFonts:false 后 LiberationSans URL 提示已消失。扫描 PDF 与图片仅标记 `ocr_required`，不调用模型、不需要 AI binding；真实 PDF Worker 文件差分仍待完成；DOCX 图片提取已通过合成夹具，真实样本图片关系已完成本地 OOXML 核对，RC1 未部署到私有生产 Site。

- 在 `projects/bilibili-study-site/` 收录 B站学习助手已部署的 v8 Worker 源码、回归测试及许可证。生产 Hosting 配置由原 Site 管理。
- 同步 B站学习助手私有 Site Worker v8：17 项本地测试及构建通过，线上 BCC 导入通过。本机匿名读取样本得到 1,296 段字幕，Site 对同一视频仍在元数据阶段收到 HTTP 412。
- 更新校园通生产状态：私有源码提交 `d3af070` 已部署到原 Site 的版本 47，47 项自动化测试和 Worker 构建通过；补充公告详情与校历结构的生产复测记录。
- 新增 `docs/campus-connect-v47.md`，区分 v47 专项验收与 v39.1 的历史 24 工具全量核验，保留未完成的隔离与会话撤销测试边界。
- 将 B站学习助手纳入自建 MCP Site Registry：记录线上 Worker v5、独立 Python MCP v0.6.0，以及字幕与账号只读能力仍处于不同交付阶段的事实。
- 新增 `docs/bilibili-study-mcp-status.md`：记录匿名 `dm-view` 1296 段字幕对照结果、PR #1/#2/#3 状态、收藏/点赞只读边界和未部署事项。
- 明确 B站原生字幕分支与收藏/点赞分支尚未进入线上 Worker v5；不将开发分支测试结果写成生产验收。
- 在 `projects/12306-rail-engine/` 收录 12306 Rail Engine Adapter v0.1.7 的独立源码包、测试和集成说明；源码包经重新解压验证，TypeScript 构建通过，44 项 Node.js 测试全部通过。
- MCP Hub 的范围扩展为“集成目录 + 精选可复用源码模块”，但不收录完整私有 MCP Site 源码；12306 算法模块尚未接入生产 Site。
- 增加该模块的独立 GitHub Actions 测试工作流，并记录来源、许可和安全边界；未提交 APK、libapp.so、密钥、Cookie、HAR 或私有部署配置。

- 新增 `registry/projects.yaml`，分别登记 Hub 内精选源码模块和外部 GitHub 项目；跟踪 B站学习助手仓库的默认分支及 PR #1/#2/#3 状态。
- 新增 `scripts/validate_registry.py`，校验 YAML 结构、必填字段、状态枚举、重复 ID、README 索引、本地 Markdown 链接、项目目录及明显凭据模式。
- 新增 `scripts/test_validate_registry.py`，覆盖有效 Registry、非法状态和外部 PR 状态漂移；3 项单元测试通过。
- 新增 `registry-validation.yml`：Push / Pull Request 自动检查，每日北京时间 09:00 核对外部 GitHub 仓库和 PR，也支持手动触发。
- 新增 `docs/automation.md` 和 Registry 项目目录规范；CI 使用只读 GitHub Token，不自动修改项目、合并 PR 或部署私有 Site。

# 更新日志

## 2026-12-09

- 校园通 v39.1 发布至原私有生产站，保留 v39 回滚点。43 项自动化回归和 24 项生产 MCP 调用完成，第二账号托管隔离实测按发布决定豁免。

- 根据维护者提供的 `xiaoyuantong-mcp-v39-audit-fixed.zip` 核对修复版源码提交 `59c4cde`；确认 3 项 P0、8 项 P1、5 项 P2 均有对应代码修改。
- 新增 `docs/campus-connect-v39-fixed.md`，记录 16 项修复落点、与原始 v39 的文件差异、24 项 MCP 工具兼容性、测试证据和部署前置条件。
- 独立核对 14 个 `.mjs` 文件语法通过；原始版与修复版的 24 项工具名称、输入 Schema、只读注解逐项一致。
- 维护者报告 40 项测试和 Worker 构建成功；本次隔离执行环境未安装依赖，未独立重跑完整测试/构建。PDF 标准字体警告仍需在托管环境使用真实文件复核。
- 明确线上私有 Site 仍运行原 v39；修复版尚未进行真实账号托管验收。部署前必须配置非空 `ALLOWED_USER_IDS` 并验证 Sites 身份字段。
- 未将包含私有 Hosting `project_id` 的原始修复版 ZIP 上传到公开仓库。

- 根据维护者提供的 `xiaoyuantong-mcp-v39-source.zip` 核对校园通 v39 源码。
- 新增 `docs/campus-connect-v39.md`，记录 24 项只读工具、源码模块职责、早期网关与 v39 的接口差异、安全边界和测试结果。
- 更新首页校园通说明及 `registry/mcp-sites.yaml`，将 v39 的学习通、附件、作业解析和华水公告能力纳入正式目录。
- 明确区分早期 FastAPI 网关与当前 Cloudflare Worker JavaScript 实现；保留原有源码演进关系，不以第三方项目替换维护者源码。
- 记录源码核验结果：12 个 JavaScript 文件语法检查通过；`homework.test.mjs` 的 4 个测试子项通过；完整 npm 测试因审计环境未安装已在清单中声明的 `unpdf@3.0.0` 而未完成；构建因未安装已声明的 `esbuild@0.28.2` 而中止；`npm ci` 执行超时。
- 新增 `docs/campus-connect-v39-audit.md`，逐项核对 3 项 P0、8 项 P1、5 项 P2，并修正原审查方案中白名单未配置时仍放行的 fail-open 建议。
- 明确本次只提交审计文档，不代表 16 项源码问题已经修复，也未修改私有线上 Site。
- 未将包含私有 Hosting 项目标识和私有 Site 地址的原始源码归档或 HTML 原始审查报告提交到公开仓库。
- 保留 YAML 字段名、稳定 ID、类型和状态枚举，不改变机器读取兼容性。

## 2026-12-08

- 初始化公开 MCP Hub 仓库。
- 添加自建 MCP Site、已连接第三方 MCP 服务及应用/工具连接器的 Registry。
- 只记录已经连接或部署的集成，排除调研候选项和计划接入项目。
- 添加架构、安全和维护说明。
- 未添加凭据、私有端点、HAR 文件或用户数据。
