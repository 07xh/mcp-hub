# Skills

This repository keeps reusable Skills alongside the MCP implementations they orchestrate.

## Document reading

- `document-reading/SKILL.md` contains the reusable workflow: source extraction is separate from model interpretation, and the assistant reads image content blocks with its own native multimodal capability.
- `campus-connect-document-reading/SKILL.md` is the Campus Connect adapter. It describes the exact read-only attachment tools, pagination, image-to-paragraph association, and current format limits.
- The Campus Connect adapter checks the live tool directory before calling `get_homework_attachment_images`. The tool is introduced by this PR but is not part of the current production v47 connection until that Site is updated.

## Design rules

- MCP owns authorization, deterministic retrieval, parsing, size limits, and source metadata.
- Skills own task selection, tool sequencing, interpretation instructions, and output verification.
- GPT owns semantic and visual interpretation of content actually delivered to it.
- Do not introduce a second OCR/vision service merely to interpret images that the model can already receive.
- A passing MCP test does not prove that a client forwards image content blocks to the model. Verify this in the target client before claiming end-to-end visual support.
