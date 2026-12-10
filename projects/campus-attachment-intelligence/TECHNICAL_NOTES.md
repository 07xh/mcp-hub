# Integration design and verification notes

## Scope and architecture

This is an adapter-neutral component, not a replacement MCP server. The intended data path is:

`existing authorized attachment download -> existing parser -> normalized attachment adapter -> structured blocks -> semantic region hints -> ChatGPT analysis`

A later Word export adapter may consume the render plan, but must run separately from the Cloudflare Worker unless a supported, bounded Worker-compatible DOCX library is selected and tested.

## Data contracts

### Normalized attachment

Every document carries `fileName`, `fileType`, `parseSuccess`, `encoding`, `metadata`, `structure`, `blocks`, and `warnings`. A warning is a first-class result: missing page boundaries, unavailable DOCX body order, and upstream parse failure are not silently hidden.

### Source references

Blocks retain a source locator (`paragraph`, `table`, `page`, `line`, `csv`, `file`, or `document`). These references are only as accurate as the upstream adapter. Do not fabricate page/paragraph offsets when the parser did not provide them.

### Content blocks

- `TEXT`: textual content.
- `CODE`: source code with a language label; never executed by this package.
- `IMAGE`: requires a real asset reference or URL. `evidence: "illustrative"` and simulated terminal/editor source kinds trigger warnings.
- `TABLE`: rows and optional headers.
- `FORMULA`: LaTeX string; a downstream renderer is not included.

### Semantic regions

The detector returns advisory regions, trigger text, paragraph index, confidence, status, and source reference. Status is `blank-target-found`, `review-required`, or `ignored`. It does not mutate documents. Existing non-empty answer paragraphs are treated as review-required rather than replaced. Teacher-comment regions are ignored by the merge step.

The rule-based detector is intentionally conservative and must be calibrated against the user's real templates before production use. Confidence values are heuristic scores, not probabilities.

### DOCX render plan

The render plan emits a `replace-paragraph` for the first block and `insert-after-previous-block` operations for subsequent blocks. This avoids the V3.3.1 pattern of repeatedly clearing the same paragraph. It is a plan, not a DOCX writer; the eventual writer must preserve order and document relationships.

## Known limitations

- DOCX/DOC binary/OOXML extraction is delegated to the existing upstream parser. This package does not unzip DOCX, parse text boxes, footnotes, comments, headers/footers, or embedded objects.
- PDF extraction/OCR is delegated upstream. Page-aware results require `pages[]` from the parser.
- Text encoding detection/decoding is delegated upstream; this package preserves the reported encoding.
- CSV parser supports common delimiters and RFC-style quoting but does not infer data types or locale conventions.
- Semantic rules are Chinese-focused and heuristic. They must not be used as an automatic document-editing authorization.
- No screenshot generator is included. Real execution evidence must originate from a real execution environment and carry a verifiable asset reference.
- No file writing, network requests, Chaoxing calls, login, assignment submission, or grading mutation occurs here.

## Test plan before private Worker integration

| Area | Required corpus cases | Acceptance |
|---|---|---|
| DOCX | paragraphs, interleaved tables, merged cells, nested tables, headings, blank answer regions, already-filled answers | stable source order and no destructive false fill target |
| PDF | text PDFs, multi-page PDFs, rotated pages, encrypted PDFs, image-only scans | page mapping retained; OCR absence reported honestly |
| CSV | BOM, CRLF, escaped quotes, quoted commas/newlines, duplicate headers, inconsistent rows, tab/semicolon delimiters | deterministic cells and explicit warnings |
| TXT | UTF-8, UTF-8 BOM, UTF-16, GB18030/GBK, CRLF, empty lines | encoding is provided by upstream and line positions remain stable |
| PY | Unicode source, long files, syntax errors, arbitrary source text | treated as text only; never executed |
| Semantics | teacher comments, chapter headings, code/screenshot headings, question prompts, existing answers | teacher content ignored; existing answers not overwritten |
| Render plan | multiple ordered blocks, duplicate targets, unsupported blocks, missing image references | ordered plan; conflicts fail closed |
| Security | oversized attachments, malformed parser output, path-like names, HTML/XML payloads | upstream limits retained; no execution or unsafe HTML insertion |

## Release gates

- Unit tests pass on Node 20 and 22.
- Differential corpus test results are recorded without publishing personal attachment contents.
- Existing Worker tool names, parameter schemas, permissions, 8 MiB per-file limit, pagination and error contracts remain unchanged.
- Full existing Worker tests and build pass.
- A separate review approves private-source integration.
- Production deployment is a separate, explicitly authorized action.
