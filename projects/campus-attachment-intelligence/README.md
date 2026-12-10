# Campus Attachment Intelligence

- Version: `0.1.0`
- Runtime target: JavaScript ES modules; Node.js 20+ for tests; dependency-free core suitable for adapter integration in Cloudflare Workers.
- Status: isolated prototype; not connected to the private Campus MCP Site and not deployed to production.

## Purpose

Provide a small, deterministic layer between the existing attachment parsers and downstream learning assistance. It normalizes parser output into structured blocks, preserves source locations where the upstream parser supplies them, detects likely fill regions without changing the source document, and produces a safe DOCX insertion plan.

This project does **not** implement Chaoxing login, attachment download, authorization, PDF OCR, DOCX ZIP extraction, Word file mutation, LLM calls, screenshot generation, or assignment submission. Existing Campus MCP parsers remain the source of file bytes and parser truth.

## Capabilities

| Input | Current behavior | Important limitation |
|---|---|---|
| DOCX/DOC | Normalize ordered paragraphs and tables into `TEXT`/`TABLE` blocks | Requires the upstream adapter to supply `body[]` in document order; does not unzip or parse OOXML itself |
| PDF | Preserve page-level text and page numbers when supplied | Does not invent page boundaries when upstream returns flat text; no OCR |
| CSV | Parse quoted fields, escaped quotes, embedded newlines, BOM, CRLF, common delimiters and duplicate headers | Assumes decoded text; does not infer locale-specific number/date types |
| TXT | Preserve line numbers and blank lines after newline normalization | Character decoding remains the upstream parser's responsibility |
| PY | Represent source as a Python `CODE` block | Never executes source code |

Semantic detection is conservative and advisory. It labels likely code, image, summary, question-answer, result-analysis and teacher-comment regions. It never fills a document or overwrites an existing answer. Teacher-comment regions are excluded from fill candidates.

Content blocks support `TEXT`, `CODE`, `IMAGE`, `TABLE` and `FORMULA`. Image blocks require an existing asset reference; illustrative or simulated terminal/editor images are explicitly warned against being treated as experiment evidence.

## API

```js
import {
  normalizeAttachment,
  parseCsv,
  detectSemanticRegions,
  mergeFillRegions,
  validateContentBlocks,
  buildDocxRenderPlan,
  summarizeDocument,
} from "./src/index.mjs";
```

`normalizeAttachment()` accepts the normalized parser adapter shape:

- DOCX: `body: [{type: "paragraph", text, style, source}, {type: "table", rows}]` in original order; alternatively `paragraphs[]` and `tables[]`, with an explicit warning that interleaving order is unavailable.
- PDF: `pages: [{pageNumber, text}]`; flat `text` is accepted but marked `text-only`.
- CSV/TXT/PY: decoded `text`.
- All formats: `fileName`, optional `fileType`, `parseSuccess`, `encoding`, `parser`, and `parserVersion`.

`buildDocxRenderPlan()` returns ordered operations only. A future DOCX adapter must apply them with a real document library and preserve run styles, tables, headers/footers, hyperlinks, images, and relationships. This prototype intentionally does not claim to edit Word files.

## Run tests

```bash
npm test
npm run check
```

The test suite uses only Node's built-in test runner and has no third-party runtime dependencies.

## Integration gate

Before integrating into the private Campus MCP Worker:

1. Obtain the actual v47 source and adapt its existing parser outputs into the documented input shape.
2. Run a differential corpus against real DOCX, PDF, CSV, TXT and PY attachments, including the previously verified experiment-report-seven sample set where permission allows.
3. Verify source references, table order, PDF page boundaries, CSV quoting, encoding metadata and size limits.
4. Compare old and new tool outputs; preserve the existing 24 read-only tool names, parameters, permissions, pagination and download protections.
5. Run all existing Worker tests and build; do not deploy until a separate release decision.

No private Site identifiers, account data, cookies, tokens, attachment contents or credentials belong in this public repository.
