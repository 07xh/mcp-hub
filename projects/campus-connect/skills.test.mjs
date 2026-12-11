import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const core = await readFile(new URL('../../skills/document-reading/SKILL.md', import.meta.url),'utf8');
const adapter = await readFile(new URL('../../skills/campus-connect-document-reading/SKILL.md', import.meta.url),'utf8');

test('Campus Connect image workflow is gated by the live parser schema',()=>{
  assert.match(adapter,/Gate image reading on the live tool schema/i);
  assert.match(adapter,/actually exposes all of.*include_images.*image_offset.*image_limit/s);
  assert.match(adapter,/Current production Campus Connect v49 exposes 24 read-only tools/i);
  assert.match(adapter,/visual_status: unavailable only if neither live path/);
});

test('Campus Connect uses the existing parse tool, not a duplicate image tool',()=>{
  assert.match(adapter,/parse_homework_attachment/);
  assert.match(adapter,/include_images=true/);
  assert.match(adapter,/image_offset=0/);
  assert.match(adapter,/image_limit.*1 to 3/s);
  assert.doesNotMatch(adapter,/get_homework_attachment_images/);
});

test('Image pagination and source association are explicit',()=>{
  assert.match(adapter,/embedded_images\.next_offset/);
  assert.match(adapter,/embedded_images\.next_image_attachment_id/);
  assert.match(adapter,/image_numbers/);
  assert.match(adapter,/paragraph_number/);
  assert.match(adapter,/table\/row/);
  assert.match(adapter,/visual_verified=true/);
});

test('GPT reads delivered image blocks without a separate vision service',()=>{
  assert.match(core,/its own available multimodal capability/);
  assert.match(adapter,/GPT reads the delivered images with its own native multimodal capability/);
  assert.match(adapter,/Do not call an external OCR or vision API/);
  assert.match(adapter,/MCP does not call a vision model or OCR service/);
});

test('Protocol tests are not presented as client-side visual verification',()=>{
  assert.match(core,/does not prove that the current client delivered the image to the model/);
  assert.match(adapter,/A repository branch, PR, CI run, test Worker, or plugin Skill does not prove the production Site has been updated/);
});

test('Attachment workflow remains read-only and preserves source scopes',()=>{
  assert.match(adapter,/downloadable: true/);
  assert.match(adapter,/teacher question files are not confused with the user's own submission/);
  assert.match(adapter,/Never submit coursework, modify answers, grades, or peer-review results/);
});
