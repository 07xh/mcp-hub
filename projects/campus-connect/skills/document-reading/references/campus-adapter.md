# Campus MCP adapter

This reference maps the generic document-reading workflow to the Campus MCP tools. Runtime capability metadata remains authoritative; this file is not a second parser allowlist.

## Capability discovery

Call \`get_document_capabilities\` with no arguments before selecting a parser.

- The tool is read-only and available only to the signed-in Campus Site owner.
- It does not require a Learning Platform login or read course content.
- \`parse_supported_extensions\` lists base parsers; \`optional_parse_extensions\` lists optional formats available only when the relevant runtime binding is configured.
- \`supports_ocr\` is a boolean availability signal. It does not mean OCR is enabled by default.
- The response includes the 8 MiB limit and the currently supported response and pagination modes.
- The tool must not return the binding value, credentials, cookies, account IDs, or private Site settings.

## Attachment reading sequence

1. Call \`list_homework_attachments\` with the selected \`course\` and \`index\`.
2. Select an exact returned \`attachment_id\` where \`downloadable\` is \`true\`.
3. Preserve the returned \`source\` label. Teacher question attachments and the student's own submission attachments are separate scopes; never substitute one for the other.
4. Call \`parse_homework_attachment\` with \`course\`, \`index\`, and \`attachment_id\` to read content. Use \`offset\` and \`limit\` only within the advertised bounds.
5. Continue with the returned \`next_offset\` until it is \`null\`. Do not infer completion from an empty-looking first page.
6. Use \`download_homework_attachment\` only when the user actually needs the original file or a download link. A returned link is not parsed file content; \`size_bytes\` may remain unknown until the file is fetched.

Every attachment read is revalidated by the Worker. Do not reconstruct upstream URLs, reuse another attachment's ID, or bypass the server's teacher/student separation.

## OCR

The existing parser accepts an optional \`ocr\` boolean.

- Only pass \`ocr=true\` when the user explicitly asks for OCR and \`get_document_capabilities\` reports \`supports_ocr: true\`.
- OCR availability depends on a callable runtime \`AI.run\` binding.
- Without that binding, image OCR is not configured; do not try a different model, provider, or external service.
- Respect the server's per-page call budget and report the returned OCR status.
- With no explicit request, OCR must not run.

## P0 response contract

P0 exposes the legacy \`items\` response and \`offset_limit\` pagination. Do not send \`response_format="blocks"\` or invent a cursor parameter until runtime capability metadata advertises the ContentBlock response and block cursor mode. The ContentBlock reference describes the future contract only.
