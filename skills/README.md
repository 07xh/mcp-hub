# Skills

This repository keeps reusable Skills beside the MCP implementations they orchestrate.

## Document reading

- `document-reading/SKILL.md` is the reusable cross-project workflow for combining extracted text with model-native image understanding.
- `campus-connect-document-reading/SKILL.md` is the Campus Connect adapter. It maps the existing read-only attachment tools, text/image pagination, source association, and evidence states.
- The adapter follows the live Site schema. The RC1 branch uses optional `include_images`, `image_offset`, and `image_limit` parameters on the existing `parse_homework_attachment` tool; production v47 must not be treated as having them until the connected Site actually exposes them.

## Responsibility split

- MCP owns authorization, deterministic retrieval, parsing, size limits, and source metadata.
- Skills own task selection, tool sequencing, interpretation instructions, and output verification.
- GPT owns semantic and visual interpretation of content actually delivered to it.
- Do not introduce a second OCR/vision service merely to interpret images that GPT can already receive.
- A passing MCP test does not prove that a client forwards image content blocks to GPT. Verify this in the target client before claiming end-to-end visual support.
