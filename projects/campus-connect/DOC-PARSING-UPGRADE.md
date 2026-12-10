# 校园通 v47 文档解析升级候选版

基线：`d3af0702f9f203fa43e80e35f9a6f7e8eb50775d`（上传的 v47 源码包）。

## 本轮改动

- 新增 `office.mjs`：原生 Worker ZIP/OOXML 读取器，支持 Store/Deflate，校验 CRC32，拒绝加密、ZIP64、多磁盘、重复路径、路径穿越和超限解压。
- `attachments.mjs`：DOCX 表格行结构、XLSX 工作表行、PPTX 幻灯片文字/表格、CSV RFC4180 风格记录解析；保留既有 DOCX 段落、PDF 文本层、TXT/PY 分页返回形式。
- PDF CJK：为 PDF.js 配置 CMap 资源路径，改善 Worker 环境中的中文字体映射。
- OCR：新增显式 `ocr=true` 路径；对 PNG/JPEG 直接识别，对 PDF 仅在文本极少的页面尝试提取一张内嵌图像并识别；每次分页请求最多触发 5 次模型调用。未提供 `AI` binding 时返回 `ocr_not_configured`，不会自动发起模型调用。
- `worker.mjs`：在原 `parse_homework_attachment` 工具增加可选 `ocr` 布尔参数；不增加新工具、不开放写入操作。
- 不新增 npm 依赖。

## 兼容性与安全边界

- 保留学习通附件发现、权限验证、教师/学生附件区分、站点所有者鉴权和下载流程。
- 8 MiB 原始附件上限不变；Office ZIP 增加 2048 项、单项 16 MiB、总解压 32 MiB、1000 倍压缩率上限，并校验 CRC32。
- Python 的 MarkItDown/Docling 没有被直接打包：当前 Sites Worker 运行 JavaScript，未提供 Python 运行进程。若未来需要 Docling 的高级版面分析，应部署独立受鉴权解析服务并单独审查数据流。
- `.openai/hosting.json` 没有 AI binding 配置；OCR 代码是可选接入点，生产是否可调用仍需在实际托管环境确认。Workers AI 视觉模型还需要接受模型许可。
- 不支持旧版二进制 DOC/XLS/PPT、加密/ZIP64 Office 文件；XLSX 不做完整 Excel 样式/日期格式还原；PPTX 不解析图表底层数据；DOCX 内嵌图片暂不 OCR。

## 测试状态

- 新增覆盖 XLSX 共享字符串/内联字符串/公式、PPTX 幻灯片/表格、DOCX 表格行、CSV 引号与跨行字段、图片 OCR opt-in 的测试。
- 在离线环境下使用临时 `unpdf` 测试替身运行 `node --test *.test.mjs`：53 项通过。此结果验证了其余 Worker 与 Office 解析逻辑，但 PDF 测试替身只模拟文本层返回，**不能替代真实 `unpdf@3.0.0` 集成测试**。
- 使用 `openpyxl`、`python-pptx`、`python-docx` 生成的真实 XLSX/PPTX/DOCX 样本完成离线冒烟测试：工作表数据/公式、幻灯片文字/表格、Word 段落/表格均可读。该样本验证不等于学习通真实附件验收。
- `npm ci` 在当前环境超时，未获得真实依赖；`npm run build` 已尝试，但因 `esbuild` 未安装而失败。因此本候选版尚未达到生产部署门槛。部署前必须在可安装锁定依赖的 Node 24 环境重新执行 `npm ci`、`npm test`、`npm run build`，再用真实 DOCX/PDF/XLSX/PPTX/扫描 PDF 样本验收。
