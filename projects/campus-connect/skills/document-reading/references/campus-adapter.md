# Campus Connect v47 adapter

This reference adapts the generic document-reading workflow to Campus Connect. For the full 24-tool map, parameter limits, and Skill boundaries, read **references/tool-mapping.md**.

## Current live tools

- list_homework_attachments(course, index) discovers the exact attachments visible to the current account.
- parse_homework_attachment(course, index, attachment_id, offset?, limit?) reads supported attachment content in pages.
- download_homework_attachment(course, index, attachment_id) returns a site-owner-only download link; it does not return parsed text.

Use the exact returned attachment ID. Preserve source so teacher question files are not confused with the user's own submission. An attachment is eligible for parsing only when the discovery response says downloadable: true.

## Production parser contract

The live production Site is Worker v47. It currently describes these parser units:

- DOCX: paragraph (unit: paragraph, item number is the paragraph number).
- PDF: page (unit: page, item number is the PDF page number).
- TXT, CSV, PY: line (unit: line, item number is the line number).

The parser returns a legacy paginated response with name, format, unit, total, offset, items, next_offset, and status. Each item carries number, text, and truncated. Start at offset zero, set limit no higher than five, and follow the returned next_offset unchanged until it is null.

The raw attachment limit is 8 MiB. The current production tool description does not expose include_images, image_offset, or image_limit. The live v47 response does not provide embedded_images metadata, native MCP image blocks, or image-to-paragraph locations. Therefore, on the current Site, text parsing can succeed while visual verification remains unavailable. Do not send image arguments that are absent from the live schema.

## Candidate DOCX image contract — not yet production

The RC1 Worker source on repository main adds optional DOCX image extraction. This is a candidate contract, not a capability of the currently connected Site. Use it only after the actual connected tool schema exposes all relevant arguments:

- include_images: boolean; defaults to metadata-only behavior when false or omitted.
- image_offset: independent image pagination offset; begin at 0 and continue with embedded_images.next_offset.
- image_limit: 1–3 (maximum 3) images per call.
- embedded_images contains total, offset, items, and next_offset. Each image item reports number, name, mime_type, size_bytes, available, locations, and association_status; included and omitted_reason may also be present.
- With include_images=true, available images are returned as native MCP content blocks (type image), not as base64 text inside the JSON result.
- Each image location maps to block_number and block_kind. Paragraph locations also report paragraph_number; table rows report table and row. Text items carry image_numbers that point back to embedded_images item numbers. Reused media can have multiple locations.
- An image with association_status=unmapped, unavailable metadata, omitted_reason, or no corresponding native MCP image block is not visually verified.
- The candidate parser's current extraction budget is at most 20 KiB per image and 36 KiB total image payload per response. Larger or unsupported images are reported as omitted, not silently treated as inspected.

The candidate extractor reads image relationships referenced in the main DOCX document body. Do not infer that header/footer or externally linked images were extracted unless the parser reports them.

The candidate does not run OCR or execute code. The assistant visually inspects the native MCP image blocks; this is distinct from a Worker-side OCR operation.

## Evidence states

For each attachment, report two independent Skill-level fields:

- text_parsed is true only after all relevant text pages are read to next_offset=null with no relevant truncation.
- visual_verified is true only after every embedded image is delivered as native MCP image content, visually inspected, and mapped to its source block.
- If no embedded images are reported after a complete inventory, use visual_status=not_applicable. If the live schema lacks image support, use visual_status=unavailable. If some images are omitted, unmapped, or not inspected, use visual_status=partial.

These fields are assessment results authored by the Skill; they are not fields supplied by the MCP tool.

## Authorization and failures

Every attachment read is revalidated by the Worker. Do not reconstruct upstream URLs, reuse another attachment's ID, or bypass teacher/student separation. An isError: true result or JSON-RPC error is a failed request. status: no_text and truncated: true are content-quality signals, not proof of a blank or fully-read document.
