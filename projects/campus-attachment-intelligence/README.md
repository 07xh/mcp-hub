# Campus Attachment Intelligence

- Version: `0.2.0`
- Runtime target: JavaScript ES modules; Node.js 20+ for tests; dependency-free core suitable for adapter integration in Cloudflare Workers.
- Status: isolated reusable parser module; not connected to the private Campus MCP Site and not deployed to production.

## Purpose

Provide a deterministic layer between authorized attachment retrieval, document parsing, and downstream learning assistance. It normalizes parser output into structured blocks, preserves source locations, detects likely fill regions without changing source documents, and produces a safe DOCX insertion plan.

This repository contains reusable parser and adapter code only. It does not mirror the complete private v47 Worker or any private Site deployment configuration.

## Capabilities

| Input | Current behavior | Important limitation |
|---|---|---|
| DOCX | OOXML ZIP parsing; ordered paragraphs and table rows; paginated blocks | Does not parse headers/footers, footnotes, comments, embedded images, or preserve Word run styling |
| XLSX | Worksheet names, rows/cells, shared and inline strings, formulas, paginated rows | Does not reproduce Excel styles, locale-specific date/currency formatting, charts, macros, or calculation results |
| PPTX | Slide text and table rows, slide-aware pagination | Does not extract chart data, speaker notes, embedded media, or OCR slide images |
| PDF | Normalize upstream page-level text and page numbers | PDF extraction remains upstream; this module does not render pages or provide OCR |
| CSV | Parse quoted fields, escaped quotes, embedded newlines, BOM, CRLF, common delimiters and duplicate headers | Assumes decoded text; does not infer locale-specific number/date types |
| TXT | Preserve line numbers and blank lines after newline normalization | Character decoding remains the upstream parser's responsibility |
| PY | Represent source as a Python `CODE` block | Never executes source code |

The OOXML ZIP reader accepts Store/Deflate entries and validates central/local headers, CRC32, paths, entry counts, per-entry/total expanded size and compression ratio. It rejects encrypted, ZIP64, multi-disk, duplicate-path, traversal and XML entity/DOCTYPE payloads.

Semantic detection is conservative and advisory. It labels likely code, image, summary, question-answer, result-analysis and teacher-comment regions. It never fills a document or overwrites an existing answer. Teacher-comment regions are excluded from fill candidates.

Content blocks support `TEXT`, `CODE`, `IMAGE`, `TABLE` and `FORMULA`. Image blocks require an existing asset reference; illustrative or simulated terminal/editor images are explicitly warned against being treated as experiment evidence.

## API

```js
import {
  normalizeAttachment,
  parseDocx,
  parseXlsx,
  parsePptx,
  detectSemanticRegions,
  mergeFillRegions,
  validateContentBlocks,
  buildDocxRenderPlan,
  summarizeDocument,
} from "./src/index.mjs";

const page = await parseXlsx(bytes, 0, 20);
const document = normalizeAttachment({ fileName: "scores.xlsx", items: page.items });
```

DOCX/XLSX/PPTX parsers return paginated `items[]` with source locators. Pass those items to `normalizeAttachment()` to obtain `TEXT` and `TABLE` blocks. PDF remains an upstream parser input using `pages[]`.

`buildDocxRenderPlan()` returns ordered operations only. A future Word export adapter must apply them with a real document library and preserve run styles, tables, headers/footers, hyperlinks, images, and relationships. This prototype intentionally does not edit Word files.

## Run tests

```bash
npm test
npm run check
```

The test suite uses only Node's built-in test runner and has no third-party runtime dependencies.

## Integration gate

Before integrating into the private Campus MCP Worker:

1. Adapt the v47 attachment parser to call these pure parser functions after the existing authorization and 8 MiB download checks.
2. Run a differential corpus against real DOCX, PDF, CSV, TXT, XLSX and PPTX attachments, including the previously verified experiment-report samples where permission allows.
3. Verify source references, table order, PDF page boundaries, CSV quoting, encoding metadata and size limits.
4. Compare old and new tool outputs; preserve existing read-only tool names, parameters, permissions, pagination and download protections.
5. Run all existing Worker tests and build; do not deploy until a separate release decision.

No private Site identifiers, account data, cookies, tokens, attachment contents or credentials belong in this public repository.
