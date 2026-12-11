# Skills

This repository keeps reusable Skills alongside the MCP implementations they orchestrate.

## Document reading

- `document-reading/SKILL.md` contains the reusable workflow: source extraction is separate from model interpretation, and the assistant reads image content blocks with its own native multimodal capability.
- `campus-connect-document-reading/SKILL.md` is the Campus Connect adapter. It describes the exact read-only attachment tools, pagination, image-to-paragraph association, and current format limits.

The adapter depends on the Campus Connect image tool `get_homework_attachment_images`, introduced by the DOCX image-extraction change. Keep the skill's declared capabilities aligned with the MCP tool schemas and regression tests.

## Design rules

- MCP owns authorization, deterministic retrieval, parsing, size limits, and source metadata.
- Skills own task selection, tool sequencing, interpretation instructions, and output verification.
- GPT owns semantic and visual interpretation of content actually delivered to it.
- Do not introduce a second OCR/vision service merely to interpret images that the model can already receive.
- A passing MCP test does not prove that a client forwards image content blocks to the model. Verify this in the target client before claiming end-to-end visual support.
