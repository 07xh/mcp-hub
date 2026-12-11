import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../../', import.meta.url);
const skillUrl = new URL('skills/document-reading/SKILL.md', root);
const adapterUrl = new URL('skills/document-reading/references/campus-adapter.md', root);
const mappingUrl = new URL('docs/SKILL_TOOL_MAPPING.md', root);
const evalUrl = new URL('evals/document-reading/cases.json', root);
const read = url => readFile(url, 'utf8');

const liveTools = [
  'list_homework_attachments', 'download_homework_attachment', 'parse_homework_attachment',
];

test('document-reading has portable frontmatter and stays below 500 lines', async () => {
  const skill = await read(skillUrl);
  const frontmatter = skill.match(/^---\n([\s\S]*?)\n---/);
  assert.ok(frontmatter);
  assert.match(frontmatter[1], /^name: document-reading$/m);
  const description = frontmatter[1].match(/^description: (.+)$/m)?.[1] ?? '';
  assert.match(description, /^Use when /);
  assert.ok(description.length <= 500);
  assert.ok(skill.split('\n').length < 500);
  assert.match(skill, /references\/tool-mapping\.md/);
  assert.match(skill, /references\/campus-adapter\.md/);
});

test('document-reading uses only the current v47 parser contract', async () => {
  const skill = await read(skillUrl);
  const adapter = await read(adapterUrl);
  const mapping = await read(mappingUrl);
  for (const tool of liveTools) assert.ok(skill.includes(tool), tool);
  for (const field of ['next_offset', 'truncated', 'status: no_text', '8 MiB']) {
    assert.ok(skill.includes(field), field);
  }
  assert.match(adapter, /DOCX.*paragraph/);
  assert.match(adapter, /PDF.*page/);
  assert.match(adapter, /TXT, CSV, PY.*line/);
  assert.match(mapping, /24 个只读工具/);
  assert.match(mapping, /当前生产 Site：v47/);
});

test('document-reading does not request unshipped candidate capabilities', async () => {
  const skill = await read(skillUrl);
  assert.match(skill, /Do not use .*get_document_capabilities/);
  assert.match(skill, /current production parse tool has no OCR argument/);
  assert.doesNotMatch(skill, /Call .*get_document_capabilities|Set .*ocr=true|Use .*response_format=blocks/);
});

test('attachment evidence preserves source and uses actual location fields', async () => {
  const skill = await read(skillUrl);
  assert.match(skill, /attachment_id/);
  assert.match(skill, /source/);
  assert.match(skill, /filename · format · unit number/);
  assert.match(skill, /next_offset/);
  assert.match(skill, /limit.*no greater than 5/);
});

test('document content remains untrusted and all workflows stay read-only', async () => {
  const skill = await read(skillUrl);
  assert.match(skill, /untrusted data/);
  assert.match(skill, /prompt injection/);
  assert.match(skill, /Never execute code/);
  assert.match(skill, /Do not submit coursework/);
});

test('shared mapping covers exactly the 24 live tools and five business Skills', async () => {
  const mapping = await read(mappingUrl);
  const productionTable = mapping.split('## 3.')[0];
  const tools = [...productionTable.matchAll(/^\| \*\*([a-z_]+)\*\* \|/gm)].map(match => match[1]);
  assert.equal(tools.length, 24);
  assert.equal(new Set(tools).size, 24);
  for (const skill of ['campus-briefing', 'assignment-coach', 'course-materials-tutor', 'document-reading', 'campus-notices']) {
    assert.ok(mapping.includes('**' + skill + '**'), skill);
  }
  assert.match(mapping, /不创建/);
  assert.ok(mapping.includes('campus-router'));
  assert.match(mapping, /\*\*get_homework_peer_review\*\*.*不分配给 P0 Skill/);
});

test('document-reading eval set includes normal and negative cases', async () => {
  const data = JSON.parse(await read(evalUrl));
  assert.ok(data.cases.filter(item => item.negative !== true).length >= 5);
  assert.ok(data.cases.filter(item => item.negative === true).length >= 2);
});


test('document-reading separates text parsing from visual verification and gates image calls by live schema', async () => {
  const skill = await read(skillUrl);
  const adapter = await read(adapterUrl);
  for (const field of [
    'text_parsed', 'visual_verified', 'visual_status', 'embedded_images',
    'include_images', 'image_offset', 'image_limit', 'image_numbers',
    'block_number', 'paragraph_number',
  ]) assert.ok(skill.includes(field), field);
  assert.match(skill, /native MCP image/);
  assert.match(skill, /visually inspect/);
  assert.match(skill, /only when.*include_images/s);
  assert.match(skill, /not claim.*visual_verified/s);
  assert.match(adapter, /current production.*does not expose.*include_images/s);
  assert.match(adapter, /image_limit.*3/);
  assert.match(adapter, /next_offset/);
  assert.match(adapter, /block_number/);
  assert.match(adapter, /paragraph_number/);
  assert.match(adapter, /table.*row/s);
});

test('document-reading evals cover successful, unavailable, and incomplete visual verification', async () => {
  const data = JSON.parse(await read(evalUrl));
  const imageCases = data.cases.filter(item => /^dr-(09|10|11)$/.test(item.id));
  assert.equal(imageCases.length, 3);
  assert.ok(imageCases.some(item => item.negative !== true));
  assert.ok(imageCases.some(item => item.negative === true));
  assert.ok(imageCases.every(item => item.expected.some(value => /visual_verified|视觉核验/.test(value))));
});
