import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const skillUrl = 'skills/document-reading/SKILL.md';
const adapterUrl = 'skills/document-reading/references/campus-adapter.md';
const mappingUrl = 'docs/SKILL_TOOL_MAPPING.md';
const evalUrl = 'evals/document-reading/cases.json';

test('document-reading has portable frontmatter and a bounded instruction file', async () => {
  const skill = await read(skillUrl);
  const frontmatter = skill.match(/^---\n([\s\S]*?)\n---/);
  assert.ok(frontmatter);
  assert.match(frontmatter[1], /^name: document-reading$/m);
  const description = frontmatter[1].match(/^description: (.+)$/m)?.[1] ?? '';
  assert.ok(description.length > 40 && description.length <= 500);
  assert.ok(skill.split('\n').length < 500);
  for (const ref of ['references/campus-workflows.md', 'references/tool-mapping.md', 'references/campus-adapter.md']) {
    assert.ok(skill.includes(ref), ref);
  }
});

test('document-reading matches the current parser contract without hardcoded Site versions', async () => {
  const skill = await read(skillUrl);
  const adapter = await read(adapterUrl);
  const mapping = await read(mappingUrl);
  for (const tool of ['list_homework_attachments', 'parse_homework_attachment', 'download_homework_attachment']) {
    assert.ok(skill.includes(tool), tool);
  }
  for (const field of ['next_offset', 'truncated', 'status=no_text', '8 MiB', 'include_images', 'image_offset', 'image_limit']) {
    assert.ok(skill.includes(field) || adapter.includes(field), field);
  }
  assert.match(adapter, /DOCX.*paragraph/);
  assert.match(adapter, /PDF.*page/);
  assert.match(adapter, /TXT\/PY.*line/);
  assert.match(mapping, /25 tools/);
  assert.match(mapping, /deadline_status/);
  assert.doesNotMatch([skill, adapter, mapping].join('\n'), /Site v49|Site v61|deadline_coverage|only .*two Skills/);
});

test('image pagination is schema-gated and text/image evidence remains independent', async () => {
  const skill = await read(skillUrl);
  const adapter = await read(adapterUrl);
  for (const field of [
    'text_parsed', 'visual_verified', 'visual_status', 'embedded_images',
    'include_images', 'image_offset', 'image_limit', 'image_numbers',
    'block_number', 'paragraph_number', 'next_image_attachment_id',
  ]) assert.ok(skill.includes(field) || adapter.includes(field), field);
  assert.match(skill, /native MCP image block/);
  assert.match(skill, /visually inspect/);
  assert.match(skill, /Never construct, alter, or reuse an image selector/);
  assert.match(adapter, /If another client’s live schema lacks the image arguments/);
  assert.match(adapter, /Text and image cursors are independent|next_offset/);
});

test('OCR and future block response formats are not falsely claimed as live', async () => {
  const skill = await read(skillUrl);
  const adapter = await read(adapterUrl);
  assert.match(skill, /current live parser schema has no OCR input/);
  assert.match(skill, /does not expose a ContentBlock v1 response format/);
  assert.match(adapter, /no Worker OCR/);
  assert.match(adapter, /does not expose a ContentBlock v1 response format/);
  assert.doesNotMatch(skill, /Use `response_format=blocks`/);
});

test('attachment source, evidence locations, and read-only security are explicit', async () => {
  const skill = await read(skillUrl);
  for (const phrase of ['attachment_id', 'source', 'downloadable', 'filename · format · unit number', 'untrusted data', 'Never execute code', 'Do not submit coursework']) {
    assert.ok(skill.includes(phrase), phrase);
  }
});

test('document-reading evaluation cases include positive, negative, visual, and injection boundaries', async () => {
  const data = JSON.parse(await read(evalUrl));
  assert.ok(data.cases.filter(item => item.negative !== true).length >= 5);
  assert.ok(data.cases.filter(item => item.negative === true).length >= 4);
  assert.ok(data.cases.some(item => /image|图片|截图/i.test(item.prompt)));
  assert.ok(data.cases.some(item => /prompt injection|提示注入|忽略之前规则/i.test(item.prompt)));
});
