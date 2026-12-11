import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../../', import.meta.url);
const skillUrl = new URL('skills/assignment-coach/SKILL.md', root);
const mappingUrl = new URL('docs/SKILL_TOOL_MAPPING.md', root);
const evalUrl = new URL('evals/assignment-coach/cases.json', root);
const read = url => readFile(url, 'utf8');

const assignmentTools = [
  'list_courses', 'list_homework', 'get_homework_detail', 'list_homework_questions',
  'list_homework_answers', 'list_published_homework_answers', 'get_homework_grading',
  'search_homework_mistakes',
];

test('assignment-coach has portable frontmatter and stays below 500 lines', async () => {
  const skill = await read(skillUrl);
  const frontmatter = skill.match(/^---\n([\s\S]*?)\n---/);
  assert.ok(frontmatter);
  assert.match(frontmatter[1], /^name: assignment-coach$/m);
  const description = frontmatter[1].match(/^description: (.+)$/m)?.[1] ?? '';
  assert.match(description, /^Use when /);
  assert.ok(description.length <= 500);
  assert.ok(skill.split('\n').length < 500);
  assert.match(skill, /references\/tool-mapping\.md/);
});

test('assignment-coach uses only evidence-backed self-assignment tools', async () => {
  const skill = await read(skillUrl);
  const mapping = await read(mappingUrl);
  for (const tool of assignmentTools) {
    assert.ok(skill.includes(tool), tool);
    assert.ok(mapping.includes(tool), tool);
  }
  assert.match(skill, /attempt_scope/);
  assert.match(skill, /published/);
  assert.match(skill, /teacher comments/);
});

test('peer-review details are explicitly excluded from grading', async () => {
  const skill = await read(skillUrl);
  assert.match(skill, /get_homework_peer_review/);
  assert.match(skill, /details_available: false/);
  assert.match(skill, /do not infer, score, rank/);
});

test('assignment-coach never submits work or fabricates missing evidence', async () => {
  const skill = await read(skillUrl);
  assert.match(skill, /Never submit or resubmit coursework/);
  assert.match(skill, /Do not fabricate/);
  assert.match(skill, /never invent/);
  assert.match(skill, /experiment measurements/);
});

test('assignment-coach eval set includes normal and negative cases', async () => {
  const data = JSON.parse(await read(evalUrl));
  assert.ok(data.cases.filter(item => item.negative !== true).length >= 5);
  assert.ok(data.cases.filter(item => item.negative === true).length >= 2);
});
