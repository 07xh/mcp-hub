---
name: campus-connect-document-reading
description: Use when the user asks to read or analyze their own Chaoxing/Learning Pass homework attachments through the Campus Connect MCP, especially DOCX reports containing screenshots, code, diagrams, or execution results. Coordinates read-only attachment tools; GPT itself interprets images only when the live MCP client actually delivers image content blocks.
---

# Campus Connect Document Reading

Use this skill together with the reusable `document-reading` skill when both are available. Campus Connect is the authorized read-only retrieval layer; GPT is the document and image interpreter.

## Required tool sequence

1. Call `list_homework_attachments` with the selected `course` and homework `index`.
2. Use only the exact attachment returned by that call. Confirm `downloadable: true`; do not guess attachment IDs or construct them. Respect the returned attachment source and scope.
3. For readable document content, call `parse_homework_attachment` with `course`, `index`, `attachment_id`, `offset`, and `limit`. The limit is at most 5. Start at offset 0 and continue with the returned `next_offset` until it is null.
4. **Check the live connected MCP tool directory before attempting image extraction.** Call `get_homework_attachment_images` only if that exact tool is actually exposed by the current Campus Connect connection and its live description confirms the expected arguments. A GitHub branch, test Worker, README, plugin package, or earlier conversation is not evidence that the connected Site has deployed the tool.
5. If the live tool is available and the attachment format is `docx`, call `get_homework_attachment_images` with the same `course`, `index`, and `attachment_id`, plus `offset` and `limit`. The image limit is at most 2 per call. Start at offset 0 and continue using the returned `next_offset` until it is null. Do not send `include_images`, `image_offset`, or `image_limit` to `parse_homework_attachment`; image extraction is a separate tool in this contract.
6. Inspect the actual image content blocks returned by `get_homework_attachment_images` with GPT's native image-understanding capability. Do not call an external OCR or vision API. If the live tool is absent, mark visual verification unavailable and continue with text only.
7. Combine the text and visual findings, retaining each image's `image_index`, `paragraph_index`, `text_paragraph_number`, `context`, `context_before`, and `context_after`.

## Important interpretation rules

- `paragraph_index` is the original Word document paragraph position. `text_paragraph_number` counts text-bearing paragraphs only; they are not interchangeable.
- The tool returns image metadata as text and the image itself as a separate MCP image content block. Metadata is not a substitute for visual inspection.
- A successful MCP response or CI test proves only that the server emitted an image content block. It does not prove the current ChatGPT Site/client forwarded the image to GPT. Visual verification requires the actual image block to be present in the model's tool result.
- For code screenshots, report only code that is visibly legible. Do not complete cropped or unreadable lines from assumptions.
- For execution-result screenshots, distinguish visible output from expected output. Never claim a program ran successfully unless the evidence shows it.
- For diagrams and charts, read visible titles, labels, axes, legends, and values before interpreting them. Mark unreadable details explicitly.
- Keep image observations linked to their source paragraph and surrounding text. If the relationship is ambiguous, state that instead of inventing one.
- If an image item has a status other than `ok`, report the status and do not infer its contents.
- If the MCP host does not pass image content blocks through to GPT, explain that only text was available and request the user to attach the original document or relevant images directly. Do not pretend the image was inspected.

## Current tool limitations

- The candidate embedded-image extractor applies to DOCX only.
- Supported raster formats are PNG, JPEG, GIF, and WebP.
- The candidate extractor reads images referenced from the main document body. Do not claim support for header/footer images, scanned PDF pages, SVG, EMF, WMF, or other unsupported Office drawing formats.
- The extractor does not perform OCR. GPT reads the actual returned image when the client supplies it.
- The current production Campus Connect v47 connection has 24 read-only tools and does **not** expose `get_homework_attachment_images`. Until the live tool directory changes, do not call it and report visual verification as unavailable.
- Use `download_homework_attachment` only when the user asks to download the file; it is not needed for ordinary parsing.
- This skill and the tools are read-only. Never submit, edit, grade, or otherwise write to a Learning Platform account.

## Response quality

When producing a report or analysis, separate source text, direct visual observations, and your interpretation. Include image/paragraph references where useful. State any missing pages, unsupported images, unreadable regions, or client-side image-delivery limitations.
