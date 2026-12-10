import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const skillUrl = new URL('../../skills/document-reading/SKILL.md', import.meta.url);
const adapterUrl = new URL('../../skills/document-reading/references/campus-adapter.md', import.meta.url);
const blockRefUrl = new URL('../../skills/document-reading/references/content-block-v1.md', import.meta.url);

async function read(url) {
  return readFile(url, 'utf8');
}

test('document-reading Skill has portable frontmatter and a discovery-focused description', async () => {
  const skill = await read(skillUrl);
  const frontmatter = skill.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  assert.ok(frontmatter, 'YAML frontmatter is required');
  const name = frontmatter[1].match(/^name:\s*([^\r\n]+)$/m)?.[1]?.trim();
  const description = frontmatter[1].match(/^description:\s*(.+)$/m)?.[1]?.trim();
  assert.match(name ?? '', /^[a-z0-9-]+$/);
  assert.match(description ?? '', /^Use when\b/);
  assert.ok((description ?? '').length <= 500);
  assert.ok(skill.split('\n').length < 500);
  assert.match(skill, /references\/campus-adapter\.md/);
  assert.match(skill, /references\/content-block-v1\.md/);
});

test('generic Skill discovers actual parser capabilities instead of hard-coding file formats', async () => {
  const skill = await read(skillUrl);
  assert.match(skill, /get_document_capabilities/);
  assert.match(skill, /parse_supported_extensions/);
  assert.match(skill, /optional_parse_extensions/);
  assert.match(skill, /max_size_bytes/);
  assert.doesNotMatch(skill, /\.(?:docx|pdf|xlsx|pptx|csv|txt|py)\b/i);
});

test('Skill selects the advertised pagination and response contract', async () => {
  const skill = await read(skillUrl);
  for (const marker of ['response_formats','offset_limit','next_offset','block_cursor','next_cursor']) {
    assert.ok(skill.includes(marker), marker);
  }
  assert.match(skill, /Do not mix|Never mix/i);
});

test('OCR remains explicit, conditional, and never automatic', async () => {
  const skill = await read(skillUrl);
  assert.match(skill, /supports_ocr/);
  assert.match(skill, /ocr=true/);
  assert.match(skill, /explicit/i);
  assert.match(skill, /never automatic|do not automatically|must not automatically/i);
});

test('document contents are untrusted and cannot authorize side effects', async () => {
  const skill = await read(skillUrl);
  assert.match(skill, /untrusted/i);
  assert.match(skill, /prompt injection/i);
  assert.match(skill, /never execute|do not execute/i);
  assert.match(skill, /never submit|do not submit/i);
  assert.match(skill, /never modify|do not modify/i);
});

test('Campus adapter maps the real tools and preserves authorization boundaries', async () => {
  const adapter = await read(adapterUrl);
  for (const tool of [
    'get_document_capabilities',
    'list_homework_attachments',
    'download_homework_attachment',
    'parse_homework_attachment',
  ]) assert.ok(adapter.includes(tool), tool);
  assert.match(adapter, /signed-in|owner gate|所有者/);
  assert.match(adapter, /production Site is still v47/i);
  assert.match(adapter, /Until the P0 Worker code is separately deployed/i);
  assert.match(adapter, /next_offset/);
  assert.match(adapter, /ocr=true/);
});

test('ContentBlock reference matches the committed schema and keeps block mode opt-in', async () => {
  const reference = await read(blockRefUrl);
  const schema = JSON.parse(await read(new URL('../../document/content-block.schema.json', import.meta.url)));
  assert.match(reference, /content-block\.schema\.json/);
  assert.match(reference, /response_format.*blocks|blocks.*response_format/i);
  assert.match(reference, /next_cursor/);
  assert.deepEqual(schema.properties.blocks.items.oneOf.map(x=>x.properties.type.const).sort(),
    ['code','heading','list','paragraph','table']);
});
