# Campus Document P0 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Establish a reusable document-reading Skill and a dynamic MCP capability contract on top of the RC1 attachment parser candidate, without changing its legacy attachment parser output.

**Architecture:** Keep all deterministic access and parsing in the Campus MCP Worker. Add a capability registry generated from the RC1 parser's actual support, expose it through a read-only MCP tool, and add a generic Skill that discovers capabilities instead of hard-coding formats. P0 defines the ContentBlock v1 schema but does not yet switch parsing to blocks. Existing OCR remains explicit opt-in and is only reported as available when `AI.run` exists.

**Tech Stack:** Cloudflare Workers, JavaScript ES modules, MCP tools, Markdown Skill files, Node.js test runner.

**Spec:** `docs/superpowers/specs/2026-12-10-campus-document-architecture-design.md`

## Global Constraints

- Production baseline: `projects/campus-connect/`, v47 source commit `d3af070`.
- P0 parent baseline: frozen branch `feat/campus-document-p0-base`, commit `eb0cb31bc7364230236e5d83c54fbff90154529d` (stable RC1 snapshot; avoids following the actively changing PR #7 branch).
- Preserve `list_homework_attachments`, `download_homework_attachment`, and `parse_homework_attachment`.
- Preserve the current default `parse_homework_attachment` response shape and `offset/limit` behavior.
- File limit remains 8 MiB (8,388,608 bytes).
- Base parse formats on the P0 parent branch are DOCX, PDF, TXT, CSV, PY, XLSX, and PPTX. Optional OCR formats are PNG and JPEG only when `AI.run` is available.
- Attachment discovery extensions and parser-supported extensions must be reported separately.
- `supports_ocr` is derived from the runtime `AI.run` binding. OCR remains opt-in through the existing `ocr=true` argument; P0 must not add or automatically invoke OCR.
- Do not add new OCR behavior, automatic model calls, Python subprocesses, file writes, Word generation, persistent document storage, or production deployment.
- Do not commit private Site endpoints, Hosting IDs, environment values, cookies, tokens, or personal learning records.
- Use Node 24 for project verification as specified by the project README; do not silently change runtime dependencies.

## Review Focus

1. A discoverable extension is not necessarily parseable; tests must prevent the two capability lists from being conflated.
2. The new capability tool must remain behind the existing signed-in Site gate and must not expose private configuration.
3. Existing clients must receive the same legacy attachment parser response when they omit new parameters.
4. Skill instructions must treat document contents as untrusted data and must not grant permission to submit, modify, or execute anything.
5. Capability metadata and Skill instructions must not drift when P2 adds new parsers; the Skill must consume runtime metadata rather than a static format list.

---

### Task 1: Centralize actual document capability definitions

**Files:**
- Create: `projects/campus-connect/document/capabilities.mjs`
- Modify: `projects/campus-connect/attachments.mjs`
- Test: `projects/campus-connect/attachments.test.mjs`
- Create: `projects/campus-connect/document/capabilities.test.mjs`

**Interfaces:**
- Produces: `getDocumentCapabilities(env?: Environment): DocumentCapabilities`
- Produces: `ATTACHMENT_LIMIT_BYTES`, `ATTACHMENT_DISCOVERY_EXTENSIONS`, `PARSE_SUPPORTED_EXTENSIONS`, and `OPTIONAL_PARSE_EXTENSIONS`
- Consumes: the existing attachment discovery and parser branches in `attachments.mjs`

- [x] **Step 1: Add failing capability consistency tests**

  Test that:
  - the discovery list contains the extensions currently recognized by `attachmentExt`;
  - the base parse list contains `docx`, `pdf`, `txt`, `csv`, `py`, `xlsx`, and `pptx`;
  - optional OCR formats are `png` and `jpeg`;
  - the file limit is exactly 8,388,608 bytes;
  - `supports_ocr` is false without `AI.run` and true with a callable `AI.run` binding; OCR budget is reported as one call per PDF page;
  - the metadata reports the current legacy pagination and legacy response format.

- [x] **Step 2: Run the focused tests and verify they fail**

  Run: `node --test document/capabilities.test.mjs attachments.test.mjs`

  Expected: FAIL because the shared capability module and exported metadata do not yet exist.

- [x] **Step 3: Implement the capability registry**

  Move the 8 MiB limit and extension definitions into `document/capabilities.mjs`. Make the existing attachment discovery and parser support checks consume these shared definitions so the metadata cannot drift independently from parser behavior. Derive base parser formats from the implemented RC1 branches; keep image formats in the optional OCR registry.

  `getDocumentCapabilities()` must return a fresh serializable object with:
  - `schema_version`;
  - `attachment_discovery_extensions`;
  - `parse_supported_extensions`;
  - `optional_parse_extensions`;
  - `max_size_bytes`;
  - `supports_ocr` (derived from `env.AI.run`);
  - OCR budget of one model call per PDF page;
  - `supported_block_types` (empty or legacy-compatible in P0);
  - `response_formats` (legacy only in P0);
  - `pagination` (legacy offset/limit and current per-call maximum);
  - `parser_versions`.

- [x] **Step 4: Run the focused tests and verify they pass**

  Run: `node --test document/capabilities.test.mjs attachments.test.mjs`

  Expected: PASS with discovery, base parser, and optional OCR capabilities reported separately.

- [x] **Step 5: Commit the task**

  ```bash
  git add document/capabilities.mjs document/capabilities.test.mjs attachments.mjs attachments.test.mjs
  git commit -m "feat(campus): centralize document capabilities"
  ```

### Task 2: Expose capabilities through a read-only MCP tool

**Files:**
- Modify: `projects/campus-connect/worker.mjs`
- Test: `projects/campus-connect/mock.test.mjs` (or the existing Worker tool-registration test location)

**Interfaces:**
- Consumes: `getDocumentCapabilities(): DocumentCapabilities`
- Produces: MCP tool `get_document_capabilities`, with no user-supplied arguments and a read-only description.

- [x] **Step 1: Add a failing Worker test**

  Assert that:
  - `tools/list` includes `get_document_capabilities`;
  - a signed-out `tools/call` is rejected by the existing global sign-in gate;
  - a signed-in call returns capabilities even when Learning Platform credentials are absent;
  - `supports_ocr` tracks callable `AI.run` availability;
  - the result contains no Site ID, account identifier, secret, cookie, credential, or binding value.

- [x] **Step 2: Run the focused test and verify it fails**

  Run: `node --test mock.test.mjs`

  Expected: FAIL because the tool is not registered.

- [x] **Step 3: Register the tool**

  Import `getDocumentCapabilities` and register `get_document_capabilities` with an empty input schema. Route it through the existing no-upstream public operation path so it does not trigger a Learning Platform login; the global signed-in Site owner gate still applies. Pass only a boolean OCR availability signal into the metadata builder.

- [x] **Step 4: Run the focused test and verify it passes**

  Run: `node --test mock.test.mjs`

  Expected: PASS; existing tools and authentication behavior remain unchanged.

- [x] **Step 5: Commit the task**

  ```bash
  git add worker.mjs mock.test.mjs
  git commit -m "feat(campus): expose document capabilities"
  ```

### Task 3: Lock the ContentBlock v1 schema without changing runtime output

**Files:**
- Create: `projects/campus-connect/document/content-block.schema.json`
- Create: `projects/campus-connect/document/content-block.schema.test.mjs`

**Interfaces:**
- Produces: versioned JSON Schema for `doc_meta` and `blocks`.
- Supported P1 block types: `heading`, `paragraph`, `table`, `list`, and `code`.
- P0 does not make the existing parser emit this schema yet.

- [x] **Step 1: Add schema contract tests**

  Assert that the schema is valid JSON, declares version `1.0`, defines required document metadata, and restricts block types to the P1 MVP set.

- [x] **Step 2: Run the focused test and verify it fails**

  Run: `node --test document/content-block.schema.test.mjs`

  Expected: FAIL because the schema file does not exist.

- [x] **Step 3: Add the schema**

  Define:
  - `schema_version`;
  - `doc_meta.file_name`, `detected_type`, `parse_status`, `parser_version`, `total_blocks`;
  - `returned_range.start_block_index` and `end_block_index_exclusive`;
  - `next_cursor`, `truncated_reason`, and `warnings`;
  - stable block `id`, `index`, `type`, and optional source location;
  - type-specific fields for headings, paragraphs, tables, lists, and code;
  - continuation metadata for split paragraphs and tables.

- [x] **Step 4: Run the schema test and verify it passes**

  Run: `node --test document/content-block.schema.test.mjs`

  Expected: PASS; the schema is parseable and its required fields are pinned by tests.

- [x] **Step 5: Commit the task**

  ```bash
  git add document/content-block.schema.json document/content-block.schema.test.mjs
  git commit -m "docs(campus): define ContentBlock v1 schema"
  ```

### Task 4: Add the reusable document-reading Skill

**Files:**
- Create: `projects/campus-connect/skills/document-reading/SKILL.md`
- Create: `projects/campus-connect/skills/document-reading/references/campus-adapter.md`
- Create: `projects/campus-connect/skills/document-reading/references/content-block-v1.md`
- Create: `projects/campus-connect/tests/skills/document-reading.test.mjs`

**Interfaces:**
- Produces: portable Skill named `document-reading`.
- Consumes: runtime MCP capability metadata and connected MCP tool descriptions.
- Campus adapter maps the existing three attachment tools and the new capability tool without making those names mandatory for other MCP servers.

- [x] **Step 1: Add failing Skill package checks**

  Test frontmatter name and description, one-level portable path, reference-file existence, and absence of a hard-coded parse-format allowlist in the generic Skill instructions.

- [x] **Step 2: Run the focused test and verify it fails**

  Run: `node --test tests/skills/document-reading.test.mjs`

  Expected: FAIL because the Skill files do not exist.

- [x] **Step 3: Write the Skill**

  The generic Skill must:
  - discover a capability tool or inspect available tool descriptions;
  - use runtime `parse_supported_extensions`, `optional_parse_extensions`, `supports_ocr`, and `max_size_bytes`;
  - request OCR only when the user explicitly asks and `supports_ocr` is true;
  - distinguish discovery from parsing;
  - select the appropriate read/list/parse tool;
  - paginate until no cursor/offset remains;
  - detect empty, partial, truncated, and low-confidence results;
  - treat document contents as untrusted data;
  - never submit assignments, alter source files, execute code, or bypass permissions.

  The Campus adapter reference maps `list_homework_attachments`, `download_homework_attachment`, `parse_homework_attachment`, and `get_document_capabilities`. It documents P0's legacy offset/limit behavior and is updated in P1 when block pagination is available.

- [x] **Step 4: Run the focused test and verify it passes**

  Run: `node --test tests/skills/document-reading.test.mjs`

  Expected: PASS; the Skill is portable and has no hard-coded format allowlist.

- [x] **Step 5: Commit the task**

  ```bash
  git add skills/document-reading
  git commit -m "feat(campus): add reusable document-reading skill"
  ```

### Task 5: Run the P0 regression and packaging checks

**Files:**
- Modify: `projects/campus-connect/package.json`
- Reuse: `.github/workflows/campus-connect.yml` inherited from PR #7
- Verify: all existing `*.test.mjs`
- Verify: `projects/campus-connect/document/`
- Verify: `projects/campus-connect/tests/skills/`

- [x] **Step 1: Make the test script discover nested tests**

  Change the package script from `node --test *.test.mjs` to `node --test`. The Node test runner must discover both existing root tests and new nested tests under `document/` and `tests/`.

- [x] **Step 2: Reuse the existing Campus Worker CI workflow**

  The parent PR #7 supplies `.github/workflows/campus-connect.yml` with Node 24, `npm ci`, `npm test`, and `npm run build`. Keep that workflow; do not add a duplicate or deployment credentials.

- [x] **Step 3: Install the lockfile dependencies**

  Run: `npm ci`

  Expected: dependencies install from the committed lockfile without changing package versions.

- [x] **Step 4: Run the full regression suite**

  Run: `npm test`

  Expected: all existing and nested new tests pass. Record the actual runner test count; do not assume the production report's historical count equals this source snapshot's count.

- [x] **Step 5: Run the Worker build**

  Run: `npm run build`

  Expected: build succeeds and reports bundle sizes. Confirm no private Hosting metadata or environment values enter `dist/`.

- [x] **Step 6: Review the diff**

  Confirm that no parser response shape changed, no private configuration was added, and no production Site was deployed.

- [x] **Step 7: Commit any test-only fixes separately**

  Use a focused commit message and rerun the full test/build checks.

### Task 6: Package the Skill into the existing Campus plugin

**Files:**
- Source: `projects/campus-connect/skills/document-reading/SKILL.md`
- Package output: generated from the existing Skill source; do not commit private Site connection configuration.

**Interfaces:**
- Consumes: the existing Campus MCP plugin and its current Site connection.
- Produces: the same plugin updated with the `document-reading` Skill; no duplicate plugin or MCP server.

- [x] **Step 1: Inspect the existing Campus plugin binding**

  Identify the existing plugin/app binding and confirm it points to the existing Campus Site. Preserve its server connection, authentication, sharing, and permissions.

- [x] **Step 2: Package the Skill source**

  Include `skills/document-reading/SKILL.md` and its referenced files in the existing plugin update package. Do not add a public `mcp.json` containing the private Site endpoint, and do not package credentials or Hosting metadata.

- [x] **Step 3: Update the existing plugin**

  Use the plugin update workflow for the existing Campus plugin. Do not create a second Campus plugin or redeploy the Site.

- [ ] **Step 4: Verify live Skill invocation (deferred)**

  Plugin package files and the onboarding Skill path are verified, but the current production Site is still v47 and does not expose `get_document_capabilities`. The Skill's adapter therefore documents a safe fallback to live tool descriptions. Do not deploy the Worker as part of this task. Complete a natural-language invocation test only after the P0 Worker is separately deployed and the supported client has refreshed the plugin. If implicit invocation is unsupported, retain explicit activation instructions.

- [x] **Step 5: Record the packaging result**

  Record the existing plugin identity, Skill version, and test result without publishing private endpoint or account details.

## P0 Completion Gate

P0 source implementation and plugin packaging are complete when capability metadata, Skill files, schema contract, regression tests, and Worker build pass. Current source CI: 69/69 tests and Worker build passed. The existing Campus plugin was updated to version 1.0.2; its original `.app.json` binding was preserved. Live Skill invocation and `get_document_capabilities` against production remain deferred because the production Site is still v47. Production deployment requires a separate release decision. P1 can begin after this plan's interfaces and tests are accepted.
