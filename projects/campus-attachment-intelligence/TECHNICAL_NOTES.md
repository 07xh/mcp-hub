# Integration design and verification notes

## Scope and architecture

This is an adapter-neutral parser/normalizer component, not a replacement MCP server. The intended data path is:

`existing authorized attachment download -> existing 8 MiB/type/auth guard -> bounded OOXML parser or upstream PDF parser -> normalized attachment adapter -> structured blocks -> semantic region hints -> ChatGPT analysis`

A later Word export adapter may consume the render plan, but must run separately from the Cloudflare Worker unless a supported, bounded Worker-compatible DOCX writer is selected and tested.

## Data contracts

Every document carries `fileName`, `fileType`, `parseSuccess`, `encoding`, `metadata`, `structure`, `blocks`, and `warnings`. A warning is a first-class result: missing page boundaries, unavailable DOCX body order, and upstream parse failure are not silently hidden.

DOCX parser items use `paragraph` and `table_row` kinds. XLSX items identify worksheet, row, cell reference, value and optional formula. PPTX items identify slide, extracted text, table count and image count. These locators are source hints, not guarantees of exact visual coordinates.

## OOXML ZIP safety

- Maximum 2,048 archive entries.
- Maximum expanded size per entry: 16 MiB; total expanded size: 32 MiB.
- Rejects encrypted entries, unsupported compression methods, ZIP64, multi-disk archives, duplicate names, absolute paths, traversal segments and backslashes.
- Verifies local/central entry metadata and CRC32 after decompression.
- Rejects XML DOCTYPE and ENTITY declarations.
- The parser does not execute macros, embedded scripts, or Python source.

The Worker must still enforce its existing 8 MiB raw attachment limit before calling this module. The ZIP-level bounds are defense in depth, not a replacement for the Worker download limit.

## Content blocks

- `TEXT`: textual content.
- `CODE`: source code with a language label; never executed by this package.
- `IMAGE`: requires a real asset reference or URL. `evidence: "illustrative"` and simulated terminal/editor source kinds trigger warnings.
- `TABLE`: rows and optional headers.
- `FORMULA`: LaTeX string; a downstream renderer is not included.

## Semantic regions and DOCX render plan

The detector returns advisory regions, trigger text, paragraph index, confidence, status, and source reference. Status is `blank-target-found`, `review-required`, or `ignored`. It does not mutate documents. Existing non-empty answer paragraphs are treated as review-required rather than replaced. Teacher-comment regions are ignored by the merge step.

The render plan emits a `replace-paragraph` for the first block and `insert-after-previous-block` operations for subsequent blocks. It is a plan, not a DOCX writer; the eventual writer must preserve order and document relationships.

## Known limitations

- DOCX/DOC legacy binary formats are not supported. OOXML parser currently reads the main document body; headers/footers, comments, footnotes, embedded images and complex drawing text require separate work.
- XLSX parser returns cell values/formulas; it does not evaluate formulas or restore formatting/date/number display.
- PPTX parser reads slide text and table cells, not chart data, speaker notes or embedded media.
- PDF extraction/OCR is delegated upstream. Page-aware results require `pages[]` from the parser.
- Text encoding detection/decoding is delegated upstream; this package preserves the reported encoding.
- OCR is not included in this reusable module. Any Workers AI OCR binding is a separate optional integration with its own cost, privacy and model-license review.
- Semantic rules are Chinese-focused and heuristic. Confidence values are not probabilities and must not authorize automatic document editing.
- No screenshot generator, file writing, network requests, Chaoxing calls, login, assignment submission, or grading mutation occurs here.

## Test plan before private Worker integration

| Area | Required corpus cases | Acceptance |
|---|---|---|
| DOCX | paragraphs, interleaved tables, merged cells, nested tables, headings, blank answer regions, already-filled answers | stable source order and no destructive false fill target |
| XLSX | shared/inline strings, formulas, blank rows, multiple sheets, large worksheet, malformed ZIP | stable worksheet/row/cell references and bounded pagination |
| PPTX | slide text, tables, image placeholders, missing slides, chart-only slides | stable slide order; chart/image omissions reported |
| PDF | text PDFs, multi-page PDFs, rotated pages, encrypted PDFs, image-only scans | page mapping retained; OCR absence reported honestly |
| CSV | BOM, CRLF, escaped quotes, quoted commas/newlines, duplicate headers, inconsistent rows, tab/semicolon delimiters | deterministic cells and explicit warnings |
| Semantics | teacher comments, chapter headings, code/screenshot headings, question prompts, existing answers | teacher content ignored; existing answers not overwritten |
| Render plan | multiple ordered blocks, duplicate targets, unsupported blocks, missing image references | ordered plan; conflicts fail closed |
| Security | oversized attachments, malformed parser output, path-like names, HTML/XML payloads, ZIP bombs | upstream limits retained; no execution or unsafe HTML insertion |

## Release gates

- Unit tests pass on Node 20, 22 and 24.
- Differential corpus test results are recorded without publishing personal attachment contents.
- Existing Worker tool names, parameter schemas, permissions, 8 MiB per-file limit, pagination and error contracts remain unchanged.
- Full existing Worker tests and build pass with the real locked dependencies.
- A separate review approves private-source integration.
- Production deployment is a separate, explicitly authorized action.
