# Campus Document P1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add structured ContentBlock parsing and safe block-based pagination for the existing RC1 DOCX, PDF, CSV, XLSX, and PPTX parsers while preserving the legacy attachment parser contract.

**Architecture:** Build a versioned block normalization and pagination layer on top of the RC1 `office.mjs` and existing parser functions. Reuse the existing bounded ZIP/OOXML implementation; do not build a second Office parser. Expose blocks through an explicit `response_format="blocks"` mode on the existing parse tool. The default remains the current legacy `items` response, and every page request revalidates the attachment through the existing upstream access path.

**Tech Stack:** Cloudflare Workers, JavaScript ES modules, Web Streams / DecompressionStream, existing `unpdf@3.0.0`, Node.js test runner.

**Spec:** `docs/superpowers/specs/2026-12-10-campus-document-architecture-design.md`

**Prerequisite:** P0 implementation plan must be completed and accepted. P0's capability registry, `get_document_capabilities` tool, ContentBlock schema, and Skill files are the interfaces consumed here.

## Global Constraints

- Preserve the current default `parse_homework_attachment` response shape and legacy `offset/limit` behavior.
- New block mode is opt-in through `response_format="blocks"`; omission continues to mean legacy mode.
- Keep the 8 MiB attachment limit (8,388,608 bytes).
- Default `char_budget=10000`; maximum `char_budget=12000`.
- Character budget counts textual payload, not model tokens or JSON metadata.
- A full block that fits the page budget must not be split.
- Tables may split only between rows and must repeat headers; long paragraphs split at sentence boundaries where possible and carry continuation metadata.
- Oversized content must never be silently truncated.
- A cursor is a pagination pointer, not an authorization credential. Every page re-runs current Site identity and attachment access validation.
- Cursor state binds to the attachment identity, content fingerprint, parser version, and next block/continuation position; it contains no document text or secrets.
- No persistent document storage or correctness-dependent in-memory cache in P1.
- PDF parsing remains on `unpdf@3.0.0` with the existing RC1 CMap configuration unless Worker measurements and representative samples prove it unsuitable.
- Retain the existing explicit OCR opt-in from RC1; do not add automatic OCR, new model calls, or a larger call budget.
- XLSX/PPTX parsing already exists in `office.mjs`; P1 adds ContentBlock adapters rather than reimplementing ZIP/OOXML parsing.
- P1 does not implement Word writing, image layout analysis, formula evaluation, or report export.
- Do not add Python subprocesses or unreviewed heavy dependencies.
- Verify on Node 24 and the actual target Worker plan/configuration; do not treat one CPU-time limit as universal.
- Do not deploy to the production Site as part of this plan.

## Review Focus

1. Large DOCX tables must paginate without dropping rows, losing headers, or repeating rows.
2. PDFs with Chinese CID fonts, custom ToUnicode maps, math-heavy pages, scanned pages, and mixed-quality pages must receive accurate status and warnings.
3. CSV quoted fields may contain commas, escaped quotes, CRLF, and embedded newlines; line splitting must not corrupt row structure.
4. A cursor reused with another attachment, changed file, or parser version must fail safely; it must never grant access.
5. Repeated stateless page calls must stay within Worker CPU, memory, output-size, and 8 MiB file limits without depending on persistent storage.

---

### Task 1: Implement ContentBlock normalization and cursor primitives

**Files:**
- Create: `projects/campus-connect/document/blocks.mjs`
- Create: `projects/campus-connect/document/blocks.test.mjs`
- Verify: `projects/campus-connect/document/content-block.schema.json` (from P0)

**Interfaces:**
- `makeContentBlock(input: ContentBlockInput): ContentBlock`
- `countContentChars(blocks: ContentBlock[]): number`
- `encodeDocumentCursor(state: CursorState): string`
- `decodeDocumentCursor(cursor: string): CursorState`
- `paginateContentBlocks(blocks, options): BlockPage`

- [ ] **Step 1: Write failing normalization tests**

  Cover required `id`, `index`, `type`, type-specific fields, source location, and continuation metadata. Reject unknown block types and malformed table rows.

- [ ] **Step 2: Run tests and verify they fail**

  Run: `node --test document/blocks.test.mjs`

  Expected: FAIL because block helpers do not exist.

- [ ] **Step 3: Implement block normalization**

  Implement the P1 MVP types: `heading`, `paragraph`, `table`, `list`, and `code`. Keep the helpers independent of DOCX/PDF-specific extraction.

- [ ] **Step 4: Write failing cursor tests**

  Verify valid cursors round-trip; malformed, oversized, wrong-version, and unexpected-field cursors are rejected. Verify cursor payload does not contain document text or credentials.

- [ ] **Step 5: Implement cursor encoding/decoding**

  Encode only versioned pagination state: document fingerprint, attachment identity, parser version, next block index, optional in-block continuation state, and budget. Treat the cursor as untrusted input and validate every field. Do not use it as an authorization token.

- [ ] **Step 6: Run focused tests**

  Run: `node --test document/blocks.test.mjs`

  Expected: PASS.

- [ ] **Step 7: Commit**

  ```bash
  git add document/blocks.mjs document/blocks.test.mjs
  git commit -m "feat(campus): add ContentBlock primitives"
  ```

### Task 2: Add structured DOCX extraction

**Files:**
- Create: `projects/campus-connect/document/parsers/docx.mjs`
- Create: `projects/campus-connect/document/parsers/docx.test.mjs`
- Modify: `projects/campus-connect/attachments.mjs` only to share safe ZIP/XML extraction helpers where necessary.

**Interfaces:**
- `parseDocxBlocks(file): Promise<{blocks: ContentBlock[], warnings: string[]}>`
- Consumes: existing DOCX byte validation and bounded `word/document.xml` extraction.

- [ ] **Step 1: Add failing DOCX fixtures**

  Cover:
  - heading styles;
  - ordinary paragraphs and runs;
  - ordered/unordered list numbering;
  - tables with header rows and multiple cells;
  - nested tables or unsupported nested structures;
  - tabs, line breaks, empty cells, and XML entities;
  - malformed, encrypted, and expansion-limit ZIP files.

- [ ] **Step 2: Run tests and verify they fail**

  Run: `node --test document/parsers/docx.test.mjs`

  Expected: FAIL because the structured parser does not exist.

- [ ] **Step 3: Implement structured extraction**

  Reuse `createOfficeZip` and `decodeOfficeXml` from `office.mjs` for all ZIP entry reads and XML entity rejection. Extract the main document body and the minimum supporting parts required for semantics: `word/styles.xml` for heading styles and `word/numbering.xml` for ordered/unordered list numbering. Preserve heading/paragraph/list/table order. Detect table header rows only when the DOCX marks them (for example `w:tblHeader`) or the structure provides reliable evidence; otherwise return `headers: []` and keep every row as data. Preserve merged-cell information where practical, or emit an explicit warning rather than silently flattening it. Keep the RC1 ZIP entry/expanded-size/CRC32/path checks and the existing 8 MiB input cap.

  P1 does not extract embedded images, headers/footers, footnotes, comments, or equation semantics; return explicit warnings if such content is detected and cannot be represented.

- [ ] **Step 4: Verify DOCX tests and legacy behavior**

  Run: `node --test document/parsers/docx.test.mjs attachments.test.mjs`

  Expected: PASS; existing legacy paragraph results remain byte-for-byte/shape compatible for existing fixtures.

- [ ] **Step 5: Commit**

  ```bash
  git add document/parsers/docx.mjs document/parsers/docx.test.mjs attachments.mjs
  git commit -m "feat(campus): parse DOCX into structured blocks"
  ```

### Task 3: Add PDF text-quality detection and structured page blocks

**Files:**
- Create: `projects/campus-connect/document/parsers/pdf.mjs`
- Create: `projects/campus-connect/document/parsers/pdf.test.mjs`
- Modify: `projects/campus-connect/attachments.mjs` only for shared parser helpers if required.

**Interfaces:**
- `parsePdfPageBlocks(file, pageRange): Promise<{blocks: ContentBlock[], pageStatuses: PageParseStatus[], totalPages: number}>`
- `assessPdfTextQuality(text): PdfTextQuality`

- [ ] **Step 1: Add failing PDF fixtures**

  Cover:
  - normal Chinese/Latin text;
  - empty text layer / scanned-like page;
  - replacement characters;
  - private-use characters;
  - unusual font mappings;
  - math-heavy pages;
  - mixed good and bad pages;
  - encrypted/corrupt PDFs.

- [ ] **Step 2: Run tests and verify they fail**

  Run: `node --test document/parsers/pdf.test.mjs`

  Expected: FAIL because the quality detector and block parser do not exist.

- [ ] **Step 3: Implement quality metrics**

  Measure text length, replacement-character ratio, non-printable/control-character ratio, private-use-area ratio, and valid printable text ratio. Calibrate thresholds against the fixture corpus; do not use one unvalidated threshold for every language or formula-heavy document.

- [ ] **Step 4: Implement page-level block extraction**

  Continue using `unpdf@3.0.0` and extract only the requested page range where possible. Return one logical page block per PDF page. Include page-level quality status and warnings. Distinguish `SCANNED_NO_TEXT`, `LOW_CONFIDENCE_TEXT`, `UNSUPPORTED_ENCODING`, and successful text extraction.

  Do not add OCR. Do not send large low-confidence text payloads to the Skill.

- [ ] **Step 5: Verify PDF tests and Worker constraints**

  Run: `node --test document/parsers/pdf.test.mjs attachments.test.mjs`

  Expected: PASS; normal text is preserved and low-quality pages are marked without silently becoming SUCCESS.

- [ ] **Step 6: Commit**

  ```bash
  git add document/parsers/pdf.mjs document/parsers/pdf.test.mjs attachments.mjs
  git commit -m "feat(campus): detect PDF text quality"
  ```

### Task 4: Add structured CSV parsing

**Files:**
- Create: `projects/campus-connect/document/parsers/csv.mjs`
- Create: `projects/campus-connect/document/parsers/csv.test.mjs`

**Interfaces:**
- `parseCsvBlocks(file): {blocks: ContentBlock[], warnings: string[], delimiter: string}`

- [ ] **Step 1: Add failing CSV fixtures**

  Cover quoted commas, escaped quotes, embedded CRLF/newlines, empty cells, uneven row widths, UTF-8 BOM, UTF-16 BOM, GB18030 input, and malformed unterminated quotes.

- [ ] **Step 2: Run tests and verify they fail**

  Run: `node --test document/parsers/csv.test.mjs`

  Expected: FAIL because structured CSV parsing does not exist.

- [ ] **Step 3: Implement CSV parsing**

  Reuse the RC1 CSV record state machine in `attachments.mjs` rather than creating a second parser. Convert its rows and cells into a `table` ContentBlock while preserving quoted commas, escaped quotes, CRLF, embedded newlines, empty cells, and existing encoding behavior. Do not execute cell content.

- [ ] **Step 4: Verify CSV tests**

  Run: `node --test document/parsers/csv.test.mjs`

  Expected: PASS; quoted fields and embedded newlines remain within the correct cells.

- [ ] **Step 5: Commit**

  ```bash
  git add document/parsers/csv.mjs document/parsers/csv.test.mjs
  git commit -m "feat(campus): parse CSV into table blocks"
  ```

### Task 5: Add XLSX and PPTX ContentBlock adapters

**Files:**
- Create: `projects/campus-connect/document/parsers/xlsx-pptx.mjs`
- Create: `projects/campus-connect/document/parsers/xlsx-pptx.test.mjs`
- Reuse: `projects/campus-connect/office.mjs`

**Interfaces:**
- `parseXlsxBlocks(file): Promise<{blocks: ContentBlock[], warnings: string[]}>`
- `parsePptxBlocks(file): Promise<{blocks: ContentBlock[], warnings: string[]}>`

- [ ] **Step 1: Add failing fixtures**

  Cover multiple worksheets, empty cells, formulas as text (never evaluated), shared/inline strings, slide ordering, slide text, and table rows.

- [ ] **Step 2: Run tests and verify they fail**

  Run: `node --test document/parsers/xlsx-pptx.test.mjs`

  Expected: FAIL because ContentBlock adapters do not exist.

- [ ] **Step 3: Implement adapters over existing RC1 parsers**

  Call the existing `parseXlsx` and `parsePptx` functions from `office.mjs` or the existing attachment parser. Normalize worksheet rows and slide tables into `table` blocks; normalize slide text into `paragraph` blocks. Do not create another ZIP reader, reparse untrusted relationships independently, evaluate formulas, or alter the legacy parser output.

- [ ] **Step 4: Verify adapter tests**

  Run: `node --test document/parsers/xlsx-pptx.test.mjs`

  Expected: PASS with legacy OOXML regression tests unchanged.

- [ ] **Step 5: Commit**

  ```bash
  git add document/parsers/xlsx-pptx.mjs document/parsers/xlsx-pptx.test.mjs
  git commit -m "feat(campus): adapt XLSX and PPTX to ContentBlocks"
  ```

### Task 6: Implement block-budget pagination

**Files:**
- Modify: `projects/campus-connect/document/blocks.mjs`
- Test: `projects/campus-connect/document/blocks.test.mjs`

**Interfaces:**
- `paginateContentBlocks(blocks, {charBudget, cursorState, documentFingerprint, attachmentIdentity, parserVersion}): BlockPage`
- Default `charBudget=10000`; maximum `12000`.

- [ ] **Step 1: Add failing pagination tests**

  Cover:
  - multiple atomic blocks fitting one page;
  - next block deferred when the current page budget is reached;
  - full table in one page when it fits;
  - table split only between rows with headers repeated;
  - long paragraph split at sentence boundaries with continuation metadata;
  - one oversized block returned alone with an oversized marker when within the hard limit;
  - hard-limit overflow returns a structured error, never silent truncation;
  - stable indices and no duplicate/omitted rows across all pages;
  - cursor rejected for another attachment or parser version.

- [ ] **Step 2: Run tests and verify they fail**

  Run: `node --test document/blocks.test.mjs`

  Expected: FAIL because pagination behavior is not implemented.

- [ ] **Step 3: Implement deterministic pagination**

  Count Unicode code points in textual payload (not JSON metadata). Keep complete blocks together when they fit. Split tables at row boundaries and repeat headers. Split long paragraphs at sentence boundaries where possible. Preserve logical block identity and part/row ranges in continuation metadata.

  If an indivisible item exceeds the soft budget but is below the hard limit, return it alone and mark it oversized. If it exceeds the hard limit and cannot be safely segmented, return a structured parse error.

- [ ] **Step 4: Implement cursor binding**

  Compute a SHA-256 content fingerprint with Worker Web Crypto, then bind cursor state to attachment identity, that fingerprint, parser version, next block index, any in-block continuation state, and budget. Measure the hashing cost on near-limit files. Re-fetch and re-validate the attachment on every request before accepting cursor state. Reject stale or cross-document cursors.

  The cursor must never authorize access. It only identifies where reading should continue after the current request independently passes authorization.

- [ ] **Step 5: Verify pagination tests**

  Run: `node --test document/blocks.test.mjs`

  Expected: PASS; concatenating every page reconstructs the complete logical document without loss or duplication.

- [ ] **Step 6: Commit**

  ```bash
  git add document/blocks.mjs document/blocks.test.mjs
  git commit -m "feat(campus): paginate ContentBlocks safely"
  ```

### Task 7: Integrate opt-in block mode without breaking legacy clients

**Files:**
- Modify: `projects/campus-connect/attachments.mjs`
- Modify: `projects/campus-connect/worker.mjs`
- Test: `projects/campus-connect/attachments.test.mjs`
- Test: `projects/campus-connect/mock.test.mjs`
- Modify: `projects/campus-connect/document/capabilities.mjs`

**Interfaces:**
- Existing: `parseAttachment(file, offset, limit)` remains the legacy path.
- New: `parseAttachmentBlocks(file, {cursor, charBudget, attachmentIdentity}): Promise<BlockPage>`.
- Tool: `parse_homework_attachment` adds optional `response_format`, `cursor`, and `char_budget`.
- `response_format` enum: `legacy` or `blocks`; omission defaults to `legacy`.

- [ ] **Step 1: Add failing Worker compatibility tests**

  Assert that:
  - calls omitting `response_format` return the existing legacy shape;
  - explicit `response_format="legacy"` returns the same shape;
  - explicit `response_format="blocks"` returns ContentBlock v1;
  - block mode accepts `cursor` and bounded `char_budget`;
  - existing `ocr` remains optional and explicit; capability metadata reports whether the binding is available;
  - conflicting legacy `offset/limit` inputs in block mode are rejected with an actionable validation error;
  - every block page re-runs `selectedHomework` and `homeworkAttachment`;
  - invalid, stale, and cross-attachment cursors fail safely.

- [ ] **Step 2: Run tests and verify they fail**

  Run: `node --test attachments.test.mjs mock.test.mjs`

  Expected: FAIL because the opt-in block response mode is not registered.

- [ ] **Step 3: Implement block-mode dispatch**

  Keep the existing parser path as the default. When `response_format="blocks"`, call `parseAttachmentBlocks` after the existing `homeworkAttachment` access path has revalidated the current attachment. Preserve the RC1 `ocr` opt-in parameter; block mode must never call OCR unless the caller explicitly sets it and the runtime binding is available. Do not weaken `attachmentArgs`, the global Site sign-in gate, or the upstream attachment checks.

- [ ] **Step 4: Update dynamic capability metadata**

  Declare `content_blocks_v1`, `block_cursor`, the supported block types, default/max char budget, and the new parser versions only after the implementation is present and tested.

- [ ] **Step 5: Verify legacy and block-mode tests**

  Run: `npm test`

  Expected: PASS; old callers remain unchanged and Skill callers can opt into blocks.

- [ ] **Step 6: Commit**

  ```bash
  git add attachments.mjs worker.mjs document
  git commit -m "feat(campus): add opt-in ContentBlock parsing"
  ```

### Task 8: Full regression, Worker performance, and rollout review

**Files:**
- Verify: all `projects/campus-connect/*.test.mjs`
- Verify: all `projects/campus-connect/document/**/*.test.mjs`
- Verify: `projects/campus-connect/package.json`
- Update: `projects/campus-connect/README.md` with actual supported formats and pagination modes.

- [ ] **Step 1: Run the full regression suite**

  Run: `npm ci && npm test`

  Expected: all legacy and new tests pass. Record the actual runner output and test count.

- [ ] **Step 2: Run the Worker build**

  Run: `npm run build`

  Expected: build succeeds; record raw and gzip bundle sizes.

- [ ] **Step 3: Run performance fixtures**

  Test near-limit 8 MiB DOCX/PDF/CSV inputs, long PDFs, large tables, and repeated stateless page calls in the actual target Worker plan/configuration. Record CPU time, memory behavior, output size, and failure modes.

- [ ] **Step 4: Review security and compatibility**

  Confirm per-page reauthorization, teacher/student separation, cursor non-authority, untrusted document handling, no file writes, and exact legacy response compatibility.

- [ ] **Step 5: Update docs and capability tests**

  Update README and metadata from the implemented parser registry only. Do not list OCR, XLSX, or PPTX as supported unless their parsers actually exist.

- [ ] **Step 6: Prepare synchronization handoff**

  Record source commit, test/build evidence, and the exact changes that must be synchronized to the private Site source repository. Do not deploy production from this plan.

## P1 Completion Gate

P1 is complete only when legacy compatibility, ContentBlock schema validation, DOCX/PDF/CSV quality tests, full regression, Worker build, 8 MiB boundary tests, and target-runtime performance checks all pass. Production synchronization and deployment require a separate release decision.
