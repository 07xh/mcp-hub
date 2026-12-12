import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const skillUrl = 'skills/assignment-coach/SKILL.md';
const mappingUrl = 'docs/SKILL_TOOL_MAPPING.md';
const evalUrl = 'evals/assignment-coach/cases.json';

const assignmentTools = [
  'list_courses', 'list_homework', 'get_homework_detail', 'list_homework_questions',
  'list_homework_answers', 'list_published_homework_answers', 'get_homework_grading',
  'search_homework_mistakes', 'get_homework_peer_review',
];

test('assignment-coach has portable frontmatter and shared references', async () => {
  const skill = await read(skillUrl);
  const frontmatter = skill.match(/^---\n([\s\S]*?)\n---/);
  assert.ok(frontmatter);
  assert.match(frontmatter[1], /^name: assignment-coach$/m);
  const description = frontmatter[1].match(/^description: (.+)$/m)?.[1] ?? '';
  assert.ok(description.length > 40 && description.length <= 500);
  assert.ok(skill.split('\n').length < 500);
  assert.match(skill, /references\/campus-workflows\.md/);
  assert.match(skill, /references\/tool-mapping\.md/);
});

test('assignment-coach uses only evidence-backed own-work tools', async () => {
  const skill = await read(skillUrl);
  const mapping = await read(mappingUrl);
  for (const tool of assignmentTools) {
    assert.ok(skill.includes(tool), tool);
    assert.ok(mapping.includes(tool), tool);
  }
  for (const field of ['attempt_scope', 'question_access', 'option_access', 'published', 'teacher comments']) {
    assert.ok(skill.includes(field), field);
  }
});

test('peer-review access is limited to the user’s own entry/status', async () => {
  const skill = await read(skillUrl);
  const mapping = await read(mappingUrl);
  assert.match(skill, /get_homework_peer_review/);
  assert.match(skill, /own peer-review entry/);
  assert.match(skill, /details_available: false/);
  assert.match(skill, /Never use it to score, rank/);
  assert.match(mapping, /assignment-coach \(status only\)/);
});

test('assignment-coach never submits work or fabricates missing evidence', async () => {
  const skill = await read(skillUrl);
  assert.match(skill, /Never submit\/resubmit coursework/);
  assert.match(skill, /Do not infer missing content/);
  assert.match(skill, /Never execute code/);
  assert.match(skill, /missing experiment measurements/);
});

test('assignment-coach evaluation cases include positive and negative boundaries', async () => {
  const data = JSON.parse(await read(evalUrl));
  assert.ok(data.cases.filter(item => item.negative !== true).length >= 5);
  assert.ok(data.cases.filter(item => item.negative === true).length >= 4);
  assert.ok(data.cases.some(item => /互评状态|peer-review status/i.test(item.prompt)));
  assert.ok(data.cases.some(item => /给同学打分|grade a classmate/i.test(item.prompt)));
});
