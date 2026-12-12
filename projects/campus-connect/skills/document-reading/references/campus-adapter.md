# Campus Connect attachment adapter

This reference adapts the generic document-reading workflow to the currently connected Campus Connect parser. The shared tool map is at `references/tool-mapping.md`. The runtime tool schema and each response remain authoritative; this document does not assert a Site deployment version.

## Live parser tools

- `list_homework_attachments(course,index)`: discovers exact attachments visible to the current account.
- `parse_homework_attachment(course,index,attachment_id,offset?,limit?,include_images?,image_offset?,image_limit?)`: reads text pages and can optionally return native DOCX image blocks when the live schema exposes the image arguments.
- `download_homework_attachment(course,index,attachment_id)`: returns a site-owner-only download link after access validation; it does not return parsed text. Use only when the user explicitly needs the original file/link.

Use the exact returned attachment ID. Preserve `source` so teacher question files are not confused with the user’s own submission. An attachment is eligible for parsing only when discovery returns `downloadable=true`.

## Parser units and limits

- Raw attachment size limit: 8 MiB.
- DOCX: paragraph/block; preserve returned paragraph/table-row locations.
- PDF: page; text-layer extraction only.
- TXT/PY: line. PY is never executed.
- CSV: record, including quoted multiline fields.
- XLSX: row; preserve worksheet/row fields when returned.
- PPTX: slide; preserve slide/table context when returned.
- Start text pagination at `offset=0`, use `limit<=5`, and follow `next_offset` unchanged until null or the requested range is complete.

A format name or extension does not guarantee a successful parse. Preserve `status`, `truncated`, `total`, `unit`, and returned location fields.

## Native image delivery

The current connected schema exposes `include_images`, `image_offset`, and `image_limit`:

1. Use the original attachment ID with `include_images=true`, `image_offset=0`, and `image_limit=1..3`.
2. Follow `embedded_images.next_offset` unchanged. It is independent of text `next_offset`.
3. Inspect actual native MCP image blocks, not metadata or a download URL.
4. Match image numbers with text `image_numbers`; preserve all returned `locations`, `block_number`, `block_kind`, paragraph, table, and row coordinates.
5. Preserve `omitted_reason`; do not claim omitted images were inspected.

If another client’s live schema lacks the image arguments, do not send them. If discovery or a prior parse response provides an exact `image_attachment_id` for the same attachment, pass that selector as `attachment_id` to the same parser and follow `embedded_images.next_image_attachment_id`. Never construct or reuse a selector across attachments, assignments, courses, or accounts.

## Evidence states

For each attachment:

- `text_parsed=true` only after all relevant text pages are read with no relevant truncation and a usable parser status.
- `visual_verified=true` only after the complete image inventory is delivered as native MCP image blocks, every image is visually inspected, and every image is mapped to a returned source location.
- `visual_status=not_applicable` only when a complete inventory reports zero embedded images.
- `visual_status=unavailable` when neither live image path delivers native images.
- `visual_status=partial` when images are omitted, unmapped, truncated, or not inspected.
- `visual_status=verified` only when every visual check passes.

These are Skill-level assessments, not MCP response fields. If there are no images, keep `visual_verified=false` and explain that visual review was not applicable.

## OCR and protocol boundaries

The current live schema has no OCR argument and no Worker OCR. `ocr_required` and `partial_ocr_required` indicate insufficient text-layer extraction; they are not OCR output. A returned native image may be visually described if it is legible, but do not claim OCR was run or describe unseen content.

The current live schema does not expose a ContentBlock v1 response format or block cursor. Do not send `response_format=blocks`, `block_cursor`, or any undocumented parameter. If the live schema changes, update this adapter and its regression tests before adopting the new contract.

## Authorization and failure handling

Every attachment read is revalidated by the Worker. Do not reconstruct upstream URLs, reuse another attachment’s ID, or bypass teacher/student separation. A tool/JSON-RPC error is a failed request. `status=no_text` and `truncated=true` are content-quality signals, not proof of a blank or fully-read document.
