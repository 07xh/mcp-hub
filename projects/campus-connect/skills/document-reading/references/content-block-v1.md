# ContentBlock v1 reference

The normative schema is \`document/content-block.schema.json\`. This file explains how to consume it when a server advertises the corresponding response capability.

## Activation

ContentBlock v1 is a contract in P0, not an active parser response. Use it only when the server's runtime metadata explicitly advertises \`content_blocks_v1\`, a block response format, and \`block_cursor\`. Otherwise follow the server's legacy response shape.

## Envelope

- \`schema_version\`: the schema version string.
- \`doc_meta\`: filename, detected format, parser status/version, total block count, returned index range, next cursor, truncation reason, and warnings.
- \`blocks\`: ordered semantic content blocks.

## Block types

| Type | Meaning | Important fields |
|---|---|---|
| \`heading\` | Document heading | \`level\`, \`text\` |
| \`paragraph\` | Ordinary prose | \`text\` |
| \`table\` | Tabular data | \`headers\`, \`rows\` |
| \`list\` | Ordered or unordered list | \`ordered\`, \`items\` |
| \`code\` | Source text | \`text\`, optional \`language\` |

Every block has a stable \`id\`, document \`index\`, and \`type\`. Optional \`source_location\` records where the content came from. Optional \`continuation\` links parts of a long paragraph or table across pages.

An empty \`headers\` array means the parser could not reliably identify a header row; do not invent one. Code blocks are data only and must never be executed.

## Cursor and continuation

Use the returned \`next_cursor\` unchanged. It is a continuation pointer, not authorization. Every subsequent request must independently pass the MCP server's current identity and attachment-access checks. A cursor for a different attachment, changed file, or parser version is invalid.

Tables split only at row boundaries and repeat headers when the parser contract says so. Paragraph fragments retain their logical block identity and continuation metadata. Never remove continuation markers or claim a partial block is complete.
