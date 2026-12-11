# 校园通 v47 文档解析升级候选版

基线：`d3af0702f9f203fa43e80e35f9a6f7e8eb50775d`（上传的 v47 源码包）。

## 本轮改动

- 新增 `office.mjs`：原生 Worker ZIP/OOXML 读取器，支持 Store/Deflate，校验 CRC32，拒绝加密、ZIP64、多磁盘、重复路径、路径穿越和超限解压。
- `attachments.mjs`：DOCX 表格行结构、XLSX 工作表行、PPTX 幻灯片文字/表格、CSV RFC4180 风格记录解析；保留既有 DOCX 段落、PDF 文本层、TXT/PY 分页返回形式。
- PDF CJK：按锁定的 `unpdf@3.0.0` 文档，将 CMap 资源版本固定为 PDF.js `6.5.438`；使用 Worker Fetch 读取远程 CMap，避免与库内 PDF.js 版本错配。
- OCR 不在 MCP 内置：PNG/JPEG 直接标记 `ocr_required`；PDF 页面文本层少于 17 个字符时标记 `ocr_required`，并返回 `ocr_required_pages`。不调用 Workers AI、不读取 `AI` binding，也不增加模型费用依赖。
- `worker.mjs`：原有 `parse_homework_attachment` 增加可选 `include_images`、`image_offset`、`image_limit` 参数；不新增 MCP 工具、不开放写入操作，也不增加 OCR 参数。
- 不新增 npm 依赖。

## 兼容性与安全边界

- 保留学习通附件发现、权限验证、教师/学生附件区分、站点所有者鉴权和下载流程。
- 8 MiB 原始附件上限不变；Office ZIP 增加 2048 项、单项 16 MiB、总解压 32 MiB、1000 倍压缩率上限，并校验 CRC32。
- Python 的 MarkItDown/Docling 没有被直接打包：当前 Sites Worker 运行 JavaScript，未提供 Python 运行进程。若未来需要 Docling 的高级版面分析，应部署独立受鉴权解析服务并单独审查数据流。
- `.openai/hosting.json` 无需配置 AI binding；当前 MCP 不负责 OCR 模型调用。扫描件需由用户在外部完成 OCR 后再导入，模型选择、费用和数据流由外部 OCR 工具单独管理。
- 不支持旧版二进制 DOC/XLS/PPT、加密/ZIP64 Office 文件；XLSX 不做完整 Excel 样式/日期格式还原；PPTX 不解析图表底层数据；DOCX 内嵌图片暂不 OCR。

## 真实样本差分验收（本地私有样本，不提交文件）

### 已验证的学习通真实附件

通过当前私有校园通只读 MCP 确认 Python 程序设计课程的「实验报告七（文件）」作业附件清单，包含本人提交 DOCX、教师 DOCX、Python 源码、两份 CSV 和 TXT。样本保留在本地，不上传公开仓库。

| 格式 | v47 旧解析器 | RC1 | 结果 |
|---|---:|---:|---|
| 本人提交 DOCX | 26 段 | 26 段 | 全部文本逐项一致 |
| 教师 DOCX | 24 段 | 24 段 | 全部文本逐项一致 |
| PY | 13 行 | 13 行 | 全部文本逐项一致 |
| CSV（样本 A） | 7 行 | 7 条记录 | 文本一致，4 列逐格一致 |
| CSV（样本 B） | 73 行 | 73 条记录 | 文本一致，5 列逐格一致 |
| TXT | 74 行 | 74 行 | 全部文本逐项一致 |

旧生产 MCP 的首屏解析结果与本地 v47 基线样本相符。分页回归中所有条目编号连续、无重复、无遗漏，未出现截断。

### Office 格式补充样本（来自用户文件库，非本次学习通作业附件）

- DOCX 表格：两份真实 Word 文件分别识别 9 行和 7 行表格；与旧版段落输出对照，旧版全部文本片段均在新版结构化段落/表格行中找到，缺失片段为 0。
- XLSX：2 个工作表、303 个非空行；与 openpyxl 对照后，303 行的工作表、行号、单元格引用和值全部一致，0 项差异。
- XLSX 曾发现空白自闭合单元格导致后续单元格列引用左移。已修复单元格 XML 匹配，并增加回归测试 `preserves XLSX cell coordinates after blank self-closing cells`。
- PPTX：175 张幻灯片；与 python-pptx 提取文本逐页对照，175/175 页一致，0 项文本差异。该样本不含图片或表格。

### 真实 PDF 样本检查与 Worker 验收边界

- 本轮在本地文件库中检查了一份 2 页文本型 PDF：使用 pypdf/Poppler 提取到第 1、2 页分别为 716、689 个字符，未发现页面图像对象。
- 同时检查了一份 1 页扫描 PDF：文本层仅有 16 个字符，包含 1 张 JPEG 页面图像，尺寸为 1535×2048。
- 上述是对真实文件的本地结构与文本层检查；原始 PDF 未提交到公开仓库。当时的 Poppler/pypdf 检查不代表 Worker 验收；后续单独执行了下述真实文件回归。
- GitHub Actions 使用锁定的真实 `unpdf@3.0.0` 依赖运行 PDF.js 集成测试：文本 PDF 保持原生文本提取；扫描 PDF 文本层不足时返回 `ocr_required` 和页码。测试夹具为生成式 PDF，不替代上述真实文件的 Worker 差分。
- 2026-12-11 私有样本回归：同一份两页文本 PDF 经 v47 和 RC1 的 Worker MCP 入口逐页解析，文本哈希完全一致。私有样本包内的一页扫描 PDF 在 v47 返回 `no_text`，RC1 返回 `ocr_required`；第一页无文本，分页无差异。测试用本地 Worker 和模拟上游，并非正式 Site 实测。
- 扫描 PDF 需要外部 OCR；MCP 不调用 Workers AI，也不需要配置 `AI` binding。文本层不足的页面保留原有可提取文字并标记 `ocr_required`，由外部 OCR 工具处理。

### DOCX 内嵌图片提取

- 在用户文件库中的真实实验报告 DOCX 做了本地 OOXML 检查：正文包含 13 个唯一图片关系，均为 PNG；图片总计 113,232 bytes，最大单张 15,560 bytes。按每次最多 3 张分页，实际最大一批为 32,273 bytes，低于 36 KiB 响应预算。原始 DOCX 和图片没有提交到公开仓库。
- RC1 现已从 `word/document.xml` 中按引用顺序提取正文图片，只跟随内部关系读取 `word/media/` 项；忽略外部关系、路径穿越和不支持的格式。支持 PNG/JPEG/GIF/WebP；单张超过 20 KiB 的图片只返回元数据，不回传图像内容。
- 仍使用原有 `parse_homework_attachment`，不增加 MCP 工具。默认只返回图片元数据；传入 `include_images=true` 后以标准 MCP image content blocks 返回图片，使用 `image_offset` / `image_limit` 分页，每次最多 3 张、累计图像原始字节不超过 36 KiB。
- 每个图片元数据项增加 `locations` 与 `association_status`：位置包含 `block_number`、`block_kind`，段落还包含 `paragraph_number`，表格行还包含 `table` / `row`；文本块通过 `image_numbers` 反向引用图片编号。同一媒体文件在多个位置复用时，保留全部位置。仅含图片的段落也保留为空文本锚点块，避免图片失去段落归属。
- 图片提取不等于 OCR：MCP 不识别图片文字、不调用模型、不需要 AI binding。当前只解析 DOCX 正文中的图片关系，不处理页眉/页脚图片、SVG/EMF/WMF 或文档外部链接图片。
- 合成 DOCX 回归夹具验证图片分页、原生 MCP image block 转换、图片与段落/表格行关联、同一媒体跨多个位置复用，以及外部关系和路径穿越关系被忽略。真实 DOCX 的本地 OOXML 结构检查与 CI 合成夹具测试分开记录，不混写成真实 Worker 文件端到端验收。

- 真实 DOCX 样本随后通过本地 Worker MCP 工具回归：修复前 13 张图均返回，但都未关联；修复后 13 张均关联到正确段落。合成回归覆盖 `w:pPr` 和 `w:trPr`，原始附件未提交。ChatGPT 客户端的图片显示仍需独立 Site 验收。

## 测试状态

- GitHub Actions：Run [#48550154541](https://github.com/07xh/mcp-hub/actions/runs/48550154541) 在 Node 24 下完成，真实锁定依赖安装、`npm test`、`npm run build` 均成功。
- Node 24 真实依赖 CI：PR Run [#48571976353](https://github.com/07xh/mcp-hub/actions/runs/48571976353) 通过；59 项测试通过、0 失败，Worker 构建成功。Office 专项本地回归 6 项通过，包含空白 XLSX 单元格列引用修复。
- Worker 构建：`dist/server/index.js` 为 1,502,302 bytes，gzip 后 478,880 bytes。移除 OCR 模型调用后，构建体积较前一候选明显下降。
- 最新 CI 已不再出现 `TypeError: Failed to parse URL from nullLiberationSans-Regular.ttf`；仍有 `punycode`、`url.parse()` 依赖弃用提示及 GitHub Actions Node 20 兼容提示。Registry 校验 [#48571975970](https://github.com/07xh/mcp-hub/actions/runs/48571975970) 通过；真实 PDF 文件的本地 Worker 差分结果见上。
- 8 MiB 原始附件上限、原有附件权限和只读工具边界保持不变。

## 当前发布状态

RC1 源码已提交到公开仓库分支 `feat/campus-v47-doc-parsing-rc1`，对应 Draft PR [#7](https://github.com/07xh/mcp-hub/pull/7)。私有生产 Site 仍运行 v47 原部署；扫描件 OCR 明确留给外部工具，不配置 AI binding、不产生模型调用。
