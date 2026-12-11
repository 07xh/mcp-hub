import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const skill = await readFile(new URL('../../skills/campus-connect-document-reading/SKILL.md', import.meta.url),'utf8');
const reusable = await readFile(new URL('../../skills/document-reading/SKILL.md', import.meta.url),'utf8');

test('Campus Connect skill gates candidate image tool on the live tool directory',()=>{
  assert.match(skill,/Check the live connected MCP tool directory before attempting image extraction/i);
  assert.match(skill,/only if that exact tool is actually exposed by the current Campus Connect connection/i);
  assert.match(skill,/current production Campus Connect v47 connection has 24 read-only tools and does \*\*not\*\* expose/i);
  assert.match(skill,/mark visual verification unavailable/i);
});

test('Campus Connect image extraction is a separate tool with bounded pagination',()=>{
  assert.match(skill,/get_homework_attachment_images/);
  assert.match(skill,/image limit is at most 2 per call/i);
  assert.match(skill,/Do not send.*include_images.*image_offset.*image_limit/s);
  assert.match(skill,/parse_homework_attachment.*limit.*at most 5/s);
});

test('GPT interprets actual image blocks without requiring external vision or OCR',()=>{
  assert.match(skill,/GPT's native image-understanding capability/);
  assert.match(skill,/Do not call an external OCR or vision API/);
  assert.match(skill,/does not perform OCR/);
  assert.match(reusable,/model's own available multimodal capability/);
});

test('Skill distinguishes protocol tests from end-to-end visual verification',()=>{
  assert.match(skill,/does not prove the current ChatGPT Site\/client forwarded the image to GPT/i);
  assert.match(skill,/actual image block to be present in the model's tool result/i);
});

test('Skill preserves read-only and source-location boundaries',()=>{
  assert.match(skill,/paragraph_index/);
  assert.match(skill,/context_before/);
  assert.match(skill,/Never submit, edit, grade, or otherwise write/i);
});
