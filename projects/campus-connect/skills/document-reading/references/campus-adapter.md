# Campus Connect v47 adapter

This reference adapts the generic document-reading workflow to the current production Site. For the full 24-tool map, parameter limits, and Skill boundaries, read **references/tool-mapping.md**.

## Current live tools

- list_homework_attachments(course, index) discovers the exact attachments visible to the current account.
- parse_homework_attachment(course, index, attachment_id, offset?, limit?) reads the supported attachment content in pages.
- download_homework_attachment(course, index, attachment_id) returns a site-owner-only download link; it does not return parsed text.

Use the exact returned attachment ID. Preserve source so teacher question files are not confused with the user's own submission. An attachment is eligible for parsing only when the discovery response says downloadable: true.

## Production parser contract

The live production Site is Worker v47. It currently describes these parser units:

- DOCX: paragraph (unit: paragraph, item number is the paragraph number).
- PDF: page (unit: page, item number is the PDF page number).
- TXT, CSV, PY: line (unit: line, item number is the line number).

The parser returns a legacy paginated response with name, format, unit, total, offset, items, next_offset, and status. Each item carries number, text, and truncated. Start at offset zero, set limit no higher than five, and follow the returned next_offset unchanged until it is null.

The raw attachment limit is 8 MiB. The parser does not return a separate page field, block index, or attachment ID inside each item. Use filename · format · unit number as the evidence locator.

## Not available in the current production tool description

The current live parser has no OCR argument. Do not pass ocr=true. Do not claim support for XLSX, PPTX, ContentBlock v1, cursor pagination, or structured CSV records. These appear in public candidate work, not in the current v47 production tool description. A future capability may be used only after it appears in the actual connected tool directory and its response is verified.

## Authorization and failures

Every attachment read is revalidated by the Worker. Do not reconstruct upstream URLs, reuse another attachment's ID, or bypass teacher/student separation. An isError: true result or JSON-RPC error is a failed request. status: no_text and truncated: true are content-quality signals, not proof of a blank or fully-read document.
