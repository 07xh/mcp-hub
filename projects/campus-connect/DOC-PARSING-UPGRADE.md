# 校园通 v47 文档解析升级候选版

基线：`d3af0702f9f203fa43e80e35f9a6f7e8eb50775d`（上传的 v47 源码包）。

## 本轮改动

- 新增 `office.mjs`：原生 Worker ZIP/OOXML 读取器，支持 Store/Deflate，校验 CRC32，拒绝加密、ZIP64、多磁盘、重复路径、路径穿越和超限解压。
- `attachments.mjs`：DOCX 表格行结构、XLSX 工作表行、PPTX 幻灯片文字/表格、CSV RFC4180 风格记录解析；保留既有 DOCX 段落、PDF 文本层、TXT/PY 分页返回形式。
- PDF CJK：按锁定的 `unpdf@3.0.0` 文档，将 CMap 资源版本固定为 PDF.js `6.5.438`；使用 Worker Fetch 读取远程 CMap，避免与库内 PDF.js 版本错配。
- OCR：新增显式 `ocr=true` 路径；对 PNG/JPEG 直接识别，对 PDF 仅在文本极少的页面尝试提取一张内嵌图像并识别；通过 `extractImages(..., {format:'png'})` 获取 PNG 字节，再传给视觉模型；每次分页请求最多触发 5 次模型调用。未提供 `AI` binding 时返回 `ocr_not_configured` 或 `ocr_status=not_configured`，不会自动发起模型调用。
- `worker.mjs`：在原 `parse_homework_attachment` 工具增加可选 `ocr` 布尔参数；不增加新工具、不开放写入操作。
- 不新增 npm 依赖。

## 兼容性与安全边界

- 保留学习通附件发现、权限验证、教师/学生附件区分、站点所有者鉴权和下载流程。
- 8 MiB 原始附件上限不变；Office ZIP 增加 2048 项、单项 16 MiB、总解压 32 MiB、1000 倍压缩率上限，并校验 CRC32。
- Python 的 MarkItDown/Docling 没有被直接打包：当前 Sites Worker 运行 JavaScript，未提供 Python 运行进程。若未来需要 Docling 的高级版面分析，应部署独立受鉴权解析服务并单独审查数据流。
- `.openai/hosting.json` 没有 AI binding 配置；OCR 代码是可选接入点，生产是否可调用仍需在实际托管环境确认。Workers AI 视觉模型还需要接受模型许可。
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

### PDF 与图片限制

- 已检查两份真实 PDF：一份文本型 PDF 为 2 页，文本层分别约 929、721 字符；一份扫描 PDF 为 1 页，仅有约 15 个可提取字符和 1 张页面图像。
- 这两份真实 PDF 尚未通过 Worker 的 `unpdf` 路径完成旧/新解析器差分；当前本地运行环境提供的是明确标记的 `unpdf` 测试替身，不能用于声称真实 PDF.js 已在本机解析通过。GitHub Actions 使用锁定的真实 `unpdf@3.0.0` 依赖运行 PDF 测试，但生成式 PDF 样本仍不能完全代替这两份真实 PDF 验收。
- 扫描 PDF 需要 OCR；本轮没有调用真实 Workers AI。新增的 CI 集成测试使用模拟 `AI.run` 验证 PDF 图像提取、PNG 数据 URL 和 OCR 返回路径，不代表真实模型识别质量。目标部署配置的 `AI` binding 仍需单独核实，未配置时 OCR 不会运行。
- 新增扫描 PDF 回归夹具：以含 FlateDecode RGB 图像 XObject 的单页 PDF 验证默认不触发 OCR、`ocr=true` 时由 PDF.js 提取 PNG 并传入模拟 AI binding，以及缺少 `AI` binding 时明确返回 `not_configured`。该测试验证调用链，不代表真实模型识别质量。
- 本人提交的实验报告 DOCX 含 13 张内嵌图片。当前 RC1 仍只解析 DOCX 文本与表格，不提取这些图片，也不读取截图内文字；如需理解实验截图，需要另行实现并验收 DOCX 图片提取/OCR。

## 测试状态

- GitHub Actions：Run [#48550154541](https://github.com/07xh/mcp-hub/actions/runs/48550154541) 在 Node 24 下完成，真实锁定依赖安装、`npm test`、`npm run build` 均成功。
- Node 24 真实依赖 CI：PR Run [#48557469691](https://github.com/07xh/mcp-hub/actions/runs/48557469691) 与 Push Run [#48557458505](https://github.com/07xh/mcp-hub/actions/runs/48557458505) 均通过；56 项测试通过、0 失败，Worker 构建成功。Office 专项本地回归 6 项通过，包含空白 XLSX 单元格列引用修复。
- Worker 构建：`dist/server/index.js` 为 2,422,380 bytes，gzip 后 773,899 bytes。
- 最新 CI 已不再出现 `TypeError: Failed to parse URL from nullLiberationSans-Regular.ttf`；仍有 `punycode`、`url.parse()` 依赖弃用提示及 GitHub Actions Node 20 兼容提示。真实 PDF 的 Worker 差分仍未完成。
- 8 MiB 原始附件上限、原有附件权限和只读工具边界保持不变。

## 当前发布状态

RC1 源码已提交到公开仓库分支 `feat/campus-v47-doc-parsing-rc1`，对应 Draft PR [#7](https://github.com/07xh/mcp-hub/pull/7)。私有生产 Site 仍运行 v47 原部署；OCR 还需要单独确认/配置 `AI` binding，默认关闭。
