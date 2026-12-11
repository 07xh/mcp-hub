# Campus Connect v49 adapter

This reference adapts the generic document-reading workflow to Campus Connect. For the full 24-tool map, parameter limits, and Skill boundaries, read **references/tool-mapping.md**.

## Current live tools

- list_homework_attachments(course, index) discovers the exact attachments visible to the current account.
- parse_homework_attachment(course, index, attachment_id, offset?, limit?) reads supported attachment content in pages.
- download_homework_attachment(course, index, attachment_id) returns a site-owner-only download link; it does not return parsed text.

Use the exact returned attachment ID. Preserve source so teacher question files are not confused with the user's own submission. An attachment is eligible for parsing only when the discovery response says downloadable: true.

## Production parser contract

The production baseline is v49; verify the actual connected schema and response. Parser units:

- DOCX: paragraph or block (ordered paragraphs and table rows; use returned locations).
- PDF: page (unit: page, item number is the PDF page number).
- TXT, PY: line. CSV: record. XLSX: row. PPTX: slide. Preserve the returned unit.

The parser returns a legacy paginated response with name, format, unit, total, offset, items, next_offset, and status. Each item carries number, text, and truncated. Start at offset zero, set limit no higher than five, and follow the returned next_offset unchanged until it is null.

The raw attachment limit is 8 MiB. Scanned PDF pages and standalone images can require OCR; the Worker does not perform OCR.

## v49 image delivery through the existing parse tool

- If the live schema exposes all three image inputs, use the base attachment ID with include_images=true, image_offset=0, and image_limit from 1 to 3. Continue with embedded_images.next_offset. This cursor is independent of the text next_offset.
- If the optional fields are absent or do not deliver native images, use the exact image_attachment_id from the matching downloadable attachment in discovery, or from its embedded_images object. Pass that selector as attachment_id to the same parse tool, with the same course and index and no optional image inputs. Follow embedded_images.next_image_attachment_id until null. Never generate, modify, or reuse selectors across source attachments, courses, assignments, or accounts. Selector pages do not complete text pagination.
- If both image retrieval paths are unavailable, report visual_status=unavailable. If there are native MCP image blocks but the inventory is incomplete, omitted, unmapped or uninspected, report partial.
- Inspect actual native MCP image blocks. Match embedded_images.items[].number with text image_numbers. Each location carries block_number and block_kind and may carry paragraph_number or table and row. Reused images may have multiple locations.
- Images from the main DOCX body use response size and format limits; preserve omitted_reason rather than claiming all images were seen. No inference about headers, footers, externally linked images or OCR.

## Evidence states

For each attachment, report two independent Skill-level fields:

- text_parsed is true only after all relevant text pages are read to next_offset=null with no relevant truncation.
- visual_verified is true only after every embedded image is delivered as native MCP image content, visually inspected, and mapped to its source block.
- If no embedded images are reported after a complete inventory, use visual_status=not_applicable. If neither live path yields native images, use visual_status=unavailable. If some images are omitted, unmapped, or not inspected, use visual_status=partial.

These fields are assessment results authored by the Skill; they are not fields supplied by the MCP tool.

## Authorization and failures

Every attachment read is revalidated by the Worker. Do not reconstruct upstream URLs, reuse another attachment's ID, or bypass teacher/student separation. An isError: true result or JSON-RPC error is a failed request. status: no_text and truncated: true are content-quality signals, not proof of a blank or fully-read document.
