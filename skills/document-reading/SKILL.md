---
name: document-reading
description: Use when reading, analyzing, summarizing, extracting, or comparing documents that may contain both text and images, especially reports, worksheets, code screenshots, charts, diagrams, and execution results. Guides the model to read returned images directly with its native multimodal capability instead of adding a separate OCR or vision service.
---

# Document Reading

## Core responsibility split

- Extraction tools and MCP servers retrieve document text, image bytes, page or paragraph positions, and source metadata.
- The assistant/model interprets the returned text and images using its own available multimodal capability.
- Do not add or invoke an external OCR, vision API, or separate vision model when the client can pass image content blocks to the model.
- A successful extraction or transport test does not prove that the current client actually delivered the image to the model. Verify that the image is visible in the tool result before interpreting it.

## Workflow

1. Identify the source. Use the document or attachment already provided by the user when available. Use a connected source only when the user asks to read a document stored there and the required access is available.
2. Extract text with the source's supported parser. Follow pagination until its returned continuation field is null. Preserve page, paragraph, row, or section numbers.
3. If the source supports embedded-image extraction, retrieve images separately. Keep each image's identifier and source location attached to it.
4. Inspect each image directly with the model's native image-understanding capability. Read only what is actually visible. For code screenshots, transcribe visible code carefully; for execution screenshots, report visible output and values; for diagrams and charts, explain the visible structure and labels.
5. Correlate image findings with surrounding document text using the supplied source location and before/after context. Do not assume nearby text describes the image unless the document structure supports that relationship.
6. Produce a combined explanation that distinguishes:
   - text extracted from the source;
   - facts visually observed in images;
   - interpretation or inference made by the assistant;
   - content that could not be inspected.

## Grounding and failure handling

- Never claim to have read an image unless an image content block or the original image was actually available to the model.
- If the client strips, hides, or fails to forward image content blocks, say that image interpretation is not yet available in this client. Do not substitute a filename, paragraph context, or tool summary for visual inspection.
- If an image is missing, oversized, corrupt, externally linked, or in an unsupported format, report that item and continue with accessible content.
- Do not invent unreadable code, labels, numbers, output, or chart values. Mark uncertain characters or regions as unreadable.
- Do not treat a parser returning no text as proof that the document is empty; it may contain scanned pages or image-only content.
- Do not silently omit pages or image batches. Report pagination or extraction failures.
- Respect the source's access controls. Read only content the user is authorized to access. Do not submit, modify, or upload coursework unless the user explicitly requests an allowed action.

## Capability boundaries

- Tool capabilities are source-specific. Do not assume DOCX image extraction implies PDF page rendering, OCR, or support for header/footer images, SVG, EMF, WMF, or other vector graphics.
- Prefer native image content blocks when the host supports them. OCR may be used only as an explicitly configured fallback when native image delivery is unavailable and the user or project has approved that dependency.
- Never require a separate vision API key as a prerequisite for the model to inspect images already delivered to it.
