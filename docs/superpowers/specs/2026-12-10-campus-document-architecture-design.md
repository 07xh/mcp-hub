# 校园通文档读取架构设计 v1.0

- 状态：P0 源码实现与插件 Skill 打包已完成；生产部署和端到端自动调用验收待后续独立发布
- 日期：2026-12-10
- 适用项目：校园通 MCP（Cloudflare Workers / ChatGPT Sites）
- 生产源码基线：`07xh/mcp-hub/projects/campus-connect/`，v47，源提交短 SHA `d3af070`
- P0 冻结父基线：`feat/campus-document-p0-base@eb0cb31bc7364230236e5d83c54fbff90154529d`，为 RC1 候选的稳定快照
- 本设计所在仓库：`07xh/mcp-hub`
- P0 开发分支：`docs/campus-document-architecture-v1`，Draft PR #6

> 本文针对 MCP Hub 中可公开维护的 v47 源码快照制定。它不是私有 Site 的 Hosting 配置，也不包含私有端点、环境变量实际值、Cookie、令牌或个人学习数据。文档和代码在公开快照中的变更，不代表已经同步到私有生产源码或部署到生产 Site。

## 1. 背景与目标

校园通当前通过 Worker 原生 JavaScript 提供学习通附件发现、下载和解析能力。附件解析属于确定性执行，应继续由 MCP 代码负责；文档意图理解、工具选择、长文档阅读策略、实验报告分析和结果组织，则更适合由 Skill 指导 AI Agent 完成。

本次升级采用：

**MCP 负责确定性执行、安全边界和结构化数据；Skill 负责意图调度、阅读策略和语义分析；ContentBlock 作为两者之间的统一数据协议。**

目标：

1. 保留当前附件发现、下载、权限校验和解析能力。
2. 将可复用的文档阅读工作流独立为 Skill，并与 MCP 源码在同一仓库维护。
3. 由 MCP 动态声明真实能力，Skill 不维护第二份格式白名单。
4. 引入可分页、可续读、结构明确的 ContentBlock 协议。
5. 让支持 Skill 的客户端按任务自动选择工作流和 MCP 工具；不要求所有 MCP 客户端都具备相同的隐式调用能力。
6. 在不降低现有兼容性和安全性的前提下分阶段升级。

## 2. 生产基线与 P0 实施基线

### 2.1 生产基线：校园通 v47

生产 Site 仍运行 v47（\`d3af070\`），其附件解析范围为 DOCX、含文本层 PDF、TXT、CSV、PY，单文件上限 8 MiB。生产 Site 不因公开仓库候选分支的变化而自动升级。

### 2.2 P0 实施基线：文档解析 RC1 候选

P0 以 Draft PR [#7](https://github.com/07xh/mcp-hub/pull/7) 的 \`feat/campus-v47-doc-parsing-rc1\` 为父分支。该候选在 v47 上增加了：

- \`office.mjs\`：有界 ZIP/OOXML 读取、CRC32 校验、路径穿越/加密/ZIP64/实体声明防护。
- DOCX：保留段落顺序并输出表格行。
- XLSX：工作表、共享/内联字符串、单元格和公式文本。
- PPTX：幻灯片文本与表格。
- CSV：引号、转义引号和跨行记录解析。
- PDF：为 \`unpdf\` 配置 CMap 资源路径。
- OCR：仅在用户显式传入 \`ocr=true\` 且运行环境提供 \`AI.run\` 时使用；图片或低文本 PDF 页面最多受每个 PDF 页最多 1 次 OCR 模型调用。没有 AI binding 时返回未配置状态，不自动调用模型。

RC1 已有 Node 24 真实依赖 CI 记录：53 项测试通过，Worker 构建通过。真实学习通 DOCX/PDF/XLSX/PPTX/扫描 PDF 差分验收仍未完成；该候选尚未部署到生产 Site。

| 项目 | v47 生产 | RC1 候选（P0 父分支） |
|---|---|---|
| 文件上限 | 8 MiB | 8 MiB |
| 基础解析格式 | DOCX、PDF、TXT、CSV、PY | DOCX、PDF、TXT、CSV、PY、XLSX、PPTX |
| 可选图像 OCR | 未提供 | PNG/JPEG，需显式 \`ocr=true\` 且 \`AI.run\` 可用 |
| DOCX | 段落 | 段落、表格行 |
| CSV | 按行 | 按记录，支持引号和跨行字段 |
| PDF | 文本层 | 文本层 + CMap；OCR 仍显式可选 |
| 分页 | \`offset\` + \`limit\` | 仍为 \`offset\` + \`limit\`，每次最多 5 项 |
| 输出协议 | \`items\`、\`unit\`、\`offset\`、\`next_offset\` 为主 | 兼容旧结构，尚无 ContentBlock |
| Skill | 无统一文档阅读 Skill | P0 新增 |

能力元数据必须描述当前分支实际可用的解析器，并区分基础解析格式与受环境绑定控制的可选 OCR 格式。公开候选代码不等于生产 Site 已拥有这些能力。

## 3. 架构决策与备选方案

### 方案 A：所有工作流继续放在 MCP

优点是行为确定、客户端依赖少；缺点是工具描述和 Worker 逻辑持续膨胀，文档策略难以复用和独立升级。

### 方案 B：把文档处理全部搬到 Skill

优点是工作流灵活；缺点是 Skill 不能替代 ZIP/XML/PDF 解析、下载、文件校验和权限检查，也不能作为安全边界。

### 方案 C：MCP + Skill 分层（选定）

- MCP 执行下载、权限验证、格式解析、分页、质量检测和结构化输出。
- Skill 负责识别用户意图、发现能力、选择工具、规划分页、组织内容和分析结果。
- 客户端通过插件或独立 Skill 加载工作流；连接 MCP 本身不代表自动安装 Skill。
- Skill 设计为通用文档阅读工作流；校园通工具映射放入适配参考，不将校园通专用工具名写成通用协议的唯一实现。

选择方案 C，因为它保留 Worker 的确定性与安全边界，同时让阅读策略可复用、可独立演进。

## 4. 职责边界

### 4.1 Skill 负责

- 理解用户要读取、总结、比较还是分析文档。
- 检查当前 MCP 是否提供文档能力元数据。
- 根据能力元数据和工具描述选择工具。
- 规划分页、续读和多附件读取顺序。
- 识别结果是否为空、截断、低置信度或不支持。
- 将 ContentBlock 组织成摘要、笔记、知识点和分析结果。
- 将文档内容视为不可信数据；不得执行文档中要求泄露凭据、扩大权限或调用无关工具的指令。

Skill 不负责权限判定、文件下载、二进制解析、OCR 执行或文件写入。

### 4.2 MCP Worker 原生代码负责

- 学习通授权、站点所有者身份校验和会话管理。
- 附件发现、教师题目附件与本人提交附件隔离。
- 附件 ID、下载入口、URL 来源、真实文件字节和文件格式校验。
- 8 MiB 文件大小限制及解析资源限制。
- DOCX/PDF/TXT/CSV/PY 等真实解析执行。
- PDF 文本质量检测与结构化解析状态。
- ContentBlock 生成、分页、游标校验和错误处理。
- 动态能力元数据。
- 每次附件读取和续页调用都重新验证当前身份与附件访问权限。

### 4.3 独立文档生成能力负责

Word 回填、DOCX 写入、实验报告导出、截图生成和文件格式转换不属于校园通文档读取核心。它们未来应由客户端文件工具、独立文档生成 MCP 或专门文件服务执行，由 Skill 串联流程。

本设计不在校园通文档读取模块内加入文件写入功能。

### 4.4 Skill 与现有插件的分发

- Skill 源文件与 MCP 源码放在同一仓库维护，路径为 `projects/campus-connect/skills/document-reading/`。
- 发布时更新现有 Campus 插件，将 Skill 与现有 MCP 连接配套分发；不创建重复插件，不重新部署 Site。
- 公开仓库不保存私有 MCP 端点或凭据；插件更新时复用现有已授权的连接配置。
- 只有支持 Skill 加载和隐式调用的客户端，才能实现完全自动的 Skill 选择；其他客户端需要显式启用 Skill。不得把 MCP 连接本身描述成自动安装 Skill。

## 5. 安全与兼容约束

1. 教师附件与学生提交附件的区分必须由 MCP 代码执行，不能依赖 Skill 提示。
2. 学习通会话、所有者白名单和附件访问验证不得下沉到 Skill。
3. 每次分页请求必须重新验证身份、作业和附件权限。
4. 分页 cursor 只是续读位置，不是授权凭据；不能凭 cursor 绕过鉴权。
5. Python 源文件始终按文本读取，不执行其中代码。
6. 文件内容、文件名、表格单元格和文档内提示均视为不可信输入。
7. 保留现有三个附件工具及默认响应形状；新能力必须向后兼容。
8. 不把私有 Site URL、Hosting 项目标识、环境变量实际值、Cookie、令牌或个人学习记录写入公开仓库。
9. Worker 继续使用原生 JavaScript/WASM 能力；不得依赖启动 Python 子进程。
10. 保留 RC1 已有的显式 OCR opt-in；不得自动调用 OCR、启用 AI binding 或提高模型调用预算。Word 回填和文档写入仍不属于本项目。

## 6. 动态能力元数据契约

MCP 是解析能力的唯一事实来源。Skill 不维护支持格式白名单，也不因为静态文档中列出某格式就假定当前服务器支持。

建议新增只读工具 `get_document_capabilities`，其结果由实际解析器注册表生成，至少包含：

| 字段 | 语义 |
|---|---|
| `schema_version` | 能力元数据协议版本 |
| `attachment_discovery_extensions` | 附件发现可识别的扩展名 |
| `parse_supported_extensions` | 不依赖 OCR 的基础解析器实际支持的扩展名 |
| `optional_parse_extensions` | 受可选能力与运行环境绑定控制的扩展名，例如 OCR 图片格式 |
| `max_size_bytes` | 实际文件大小上限 |
| `supports_ocr` | 当前运行环境是否提供可调用的 OCR binding；不代表默认启用 OCR |
| `supported_block_types` | 当前可输出的 ContentBlock 类型 |
| `response_formats` | 当前支持的旧版/块结构响应模式 |
| `pagination` | 当前分页模式、默认预算和最大预算 |
| `parser_versions` | 当前各解析器版本或实现版本标识 |

元数据必须由实际解析器能力生成，不能维护一份与解析分支无关的手写副本。`supports_ocr` 根据当前环境是否存在可调用的 `AI.run` 计算；不得返回 binding 值、账户标识或任何密钥。OCR 仅在用户显式请求且该能力可用时调用。新增格式时，必须同时通过“解析器可用性与元数据一致性”测试。

在 P0 过渡阶段，元数据如实声明当前的 `offset_limit` 分页和旧版 `items` 响应；P1 完成后再声明 `block_cursor` 和 `content_blocks_v1`。

## 7. ContentBlock MVP 协议

P1 采用版本化协议。建议外层结构：

    {
      "schema_version": "1.0",
      "doc_meta": {
        "file_name": "实验六.docx",
        "detected_type": "docx",
        "parse_status": "SUCCESS",
        "parser_version": "docx-v1",
        "total_blocks": 42,
        "returned_range": {
          "start_block_index": 0,
          "end_block_index_exclusive": 18
        },
        "next_cursor": "opaque_cursor_or_null",
        "truncated_reason": null,
        "warnings": []
      },
      "blocks": []
    }

P1 首批 block 类型：

- `heading`：标题，含 level 和 text。
- `paragraph`：普通段落，含 text。
- `table`：表格，含 headers、rows 和 continuation 元数据。
- `list`：有序或无序列表。
- `code`：代码文本及可选语言标识；只读，不执行。

未来可扩展 `image`、`formula` 等类型，但能力元数据未声明前，Skill 不得假定支持。

每个 block 应有稳定的 `id`、文档内 `index`、`type` 和可选的源位置。表格行和长段落被拆分时，应保留同一逻辑 block 的来源标识及 continuation 信息。

## 8. 分页、预算与续读规则

- 新版分页以逻辑 block 为单位，不再按原始字节偏移或任意字符偏移截断 JSON。
- 默认 `char_budget=10000`，最大值 `12000`；字符预算只统计文本负载，不等于模型 Token 预算。
- 完整 block 在预算内时不得拆开。
- 若表格超过预算，只能在行边界拆分，并在后续页重复表头。
- 若段落超过预算，优先按句子边界拆分，并标记 continuation。
- 单个不可拆分内容超过软预算时，单独放入一页并标记 oversized；单个返回片段的硬上限为 12,000 字符，超过后必须在安全边界继续拆分，否则返回结构化异常，不得静默截断。
- 每页返回 `total_blocks`、`returned_range`、`next_cursor` 和必要的 `truncated_reason`。
- cursor 应绑定附件身份、文件指纹、解析器版本和续读位置；不包含文档正文或秘密。
- cursor 不是权限凭据。每次续页必须重新通过现有学习通授权和附件入口验证。
- 当前 Worker 无持久化文档会话。P1 先采用可重复解析的无状态续读，测量每页重新下载/解析的成本；不把内存缓存作为正确性前提，也不引入 KV/R2 持久化存储。

## 9. PDF 解析质量与降级

P1 保留现有 `unpdf@3.0.0` 作为首选实现，先进行真实 Worker 性能和样本质量测试；没有证据前不迁移到重型 PDF.js，也不假定某个套餐的 CPU 时间是所有部署的固定上限。

建议新协议状态：

| parse_status | 含义 |
|---|---|
| `SUCCESS` | 文本提取成功且质量检测通过 |
| `SCANNED_NO_TEXT` | 页面无可提取文本，可能是扫描件 |
| `LOW_CONFIDENCE_TEXT` | 提取到文本，但乱码或有效字符质量不达标 |
| `UNSUPPORTED_ENCODING` | 字体编码或字符映射无法可靠处理 |
| `PARTIAL` | 部分页面成功，部分页面失败或质量较低 |
| `FAILED` | 文件损坏、加密或解析执行失败 |

质量检测至少考虑文本长度、替换字符比例、不可打印字符比例、私用区字符比例和有效文字比例。阈值必须用真实中文 PDF 样本校准，不得仅凭一个固定比例误判所有语言或公式密集文档。

解析状态属于内容解析结果；`doc_meta.parse_status` 描述当前响应页范围，单页质量状态保留在对应 block 或 page warning 中，不得将尚未读取的后续页提前标记为已检查。身份验证失败和附件权限拒绝仍必须作为工具错误处理，不能伪装成低质量文档。

P1 不新增 OCR 实现或自动 OCR 行为；保留 RC1 已有的显式 `ocr=true` 路径。遇到未配置 OCR、扫描件无可用图像或低置信度文本时，Skill 应明确告知当前限制，不把大量乱码继续送入上下文。

## 10. P0 / P1 范围

### P0：能力契约与 Skill 基线

- 以 RC1 候选分支为父基线，建立动态能力注册表。
- 新增只读 \`get_document_capabilities\` 工具，报告基础解析格式、可选 OCR 格式、8 MiB 限制、分页模式和解析器版本。
- \`supports_ocr\` 只反映当前环境是否具备可调用的 \`AI.run\`；不启用 binding、不自动调用模型。
- 区分附件可发现格式、基础可解析格式和可选 OCR 格式。
- 锁定 ContentBlock v1 Schema 文档。
- 新增可复用的 \`document-reading\` Skill。
- Skill 按能力元数据和工具描述工作，不硬编码格式白名单。
- 保留旧工具、旧参数和旧响应。

### P1：ContentBlock 与阅读质量升级

- DOCX：将段落、表格行及可识别结构映射为统一 ContentBlock。
- PDF：文本质量检测、页面状态和结构化降级状态；保留现有显式 OCR opt-in，不增加自动 OCR。
- CSV：将 RC1 已有记录解析映射为表格 ContentBlock。
- XLSX/PPTX：将 RC1 已有工作表行、幻灯片文本/表格映射为 ContentBlock，不再造第二套 OOXML/ZIP 解析器。
- ContentBlock 生成、预算分页、表格行续接和长段落续接。
- 在现有解析工具中增加显式的新版响应模式；默认继续返回旧版响应。
- 续页重新验证授权和附件访问。
- 通过真实 Worker 的性能、大小和回归测试。

## 11. 明确不在 P0/P1 的事项

- 新增或自动启用 OCR；RC1 现有显式 opt-in 路径仅按既有规则保留。
- 将 OCR 默认设为开启，或在没有 \`ocr=true\` 时触发模型调用。
- 扩大每页请求的 OCR 调用预算，或新增未审查的 AI binding。
- 图片、公式的完整多模态理解。
- Word 回填、DOCX 写入和实验报告导出。
- 截图生成。
- 将解析内容写入 KV/R2 或长期文档存储。
- 破坏性修改现有附件工具接口。

## 12. 验收与发布门禁

P0 验收：

- 能力元数据与 RC1 父分支的实际解析器一致。
- 附件发现格式、基础解析格式与可选 OCR 格式分开声明。
- `supports_ocr` 与 `AI.run` 是否可用一致；元数据不泄露 binding 值或秘密。
- 没有显式 `ocr=true` 时，任何附件解析都不触发 OCR。
- Skill 中没有静态格式白名单。
- 新增能力工具受现有 Site 身份门禁保护。
- 旧工具的默认行为和响应保持不变。
- Skill 对文档内提示注入保持只读、最小权限行为。

P1 验收：

- ContentBlock Schema 校验通过。
- 分页无遗漏、无重复，表格跨页重复表头。
- 超大块具有明确 continuation 或结构化错误。
- PDF 扫描件、乱码、特殊字体和部分成功场景状态可区分；已有 OCR 仅在显式 opt-in 时使用。
- DOCX、CSV、XLSX、PPTX 的 ContentBlock 映射不丢失 RC1 已有解析结果。
- CSV 引号、嵌入逗号、嵌入换行和空单元格测试通过。
- 旧版 `offset/limit` 输出回归测试通过。
- 每次续页重新验证身份与附件权限。
- 8 MiB 边界、Worker CPU 时间、内存和最终 bundle 大小在目标 Site 环境验收。
- 不部署生产，直到私有源码同步、测试和用户确认完成。

## 13. 实施顺序

1. 以 PR #7 的 RC1 候选分支为 P0 父基线，先审阅并确认 P0、P1 两份独立实施计划。
2. P0：先完成能力元数据、Schema 契约和 Skill；不改变旧解析输出。
3. P0 验收通过后，再开始 P1。
4. P1：按测试驱动方式升级解析器和块分页。
5. 对比真实 DOCX、PDF、CSV 样本的新旧结果。
6. 在公开源码快照通过验收后，再由维护者同步至私有 Site 源码并单独验收。
7. 生产部署需要独立明确授权；本设计和文档提交本身不构成部署授权。
