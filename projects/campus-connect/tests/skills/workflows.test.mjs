import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');

const rules = {
  'campus-briefing': {
    calls: ['get_schedule', 'list_pending_homework', 'list_homework', 'list_exams', 'get_progress'],
    evidence: ['next_course_offset', 'deadline_status', 'coverage', 'Asia/Shanghai', 'rate limit'],
  },
  'course-materials-tutor': {
    calls: ['list_courses', 'list_chapters', 'list_materials', 'find_materials'],
    evidence: ['metadata', 'do not expose general course-resource file bodies', 'document-reading'],
  },
  'campus-notices': {
    calls: ['list_notices', 'list_ncwu_notices', 'search_ncwu_notices', 'get_ncwu_notice', 'get_ncwu_calendar'],
    evidence: ['returned by the official notice list/search', 'attachment links', 'partial'],
  },
};

const mapping = await read('docs/SKILL_TOOL_MAPPING.md');
const routing = await read('docs/SKILL_ROUTING.md');
const allowed = new Set([...mapping.matchAll(/^\| \*\*([a-z][a-z_]+)\*\* \|/gm)].map(match => match[1]));
const allSkills = ['campus-briefing', 'assignment-coach', 'course-materials-tutor', 'document-reading', 'campus-notices'];

for (const [name, {calls, evidence}] of Object.entries(rules)) {
  test(name + ' uses only tools in the shared MCP contract', async () => {
    const skill = await read('skills/' + name + '/SKILL.md');
    assert.ok(skill.startsWith('---\nname: ' + name + '\ndescription: Use when '));
    assert.ok(skill.split('\n').length < 500);
    assert.match(skill, /references\/campus-workflows\.md/);
    assert.match(skill, /references\/tool-mapping\.md/);
    for (const call of calls) assert.ok(skill.includes(call), call);
    for (const match of skill.matchAll(/\`((?:list|get|search|find|parse|download|connection)_[a-z_]+)\`/g)) {
      assert.ok(allowed.has(match[1]), match[1]);
    }
    for (const phrase of evidence) assert.ok(skill.includes(phrase), phrase);
  });
}

test('the five Skill descriptions are bounded and mutually scoped', async () => {
  for (const name of allSkills) {
    const skill = await read('skills/' + name + '/SKILL.md');
    const fm = skill.match(/^---\n([\s\S]*?)\n---/);
    assert.ok(fm, name);
    assert.match(fm[1], new RegExp('^name: ' + name + '$', 'm'));
    const description = fm[1].match(/^description: (.+)$/m)?.[1] ?? '';
    assert.ok(description.length > 40 && description.length <= 500, name);
  }
});

test('the shared routing matrix resolves compound requests without a router Skill', async () => {
  assert.match(routing, /teacher’s experiment requirements/);
  assert.match(routing, /assignment-coach/);
  assert.match(routing, /course-materials-tutor/);
  assert.match(routing, /campus-notices/);
  assert.match(routing, /Do not add a `campus-router` Skill/);
  assert.doesNotMatch(allSkills.join('\n'), /campus-router/);
});

test('the mapping contains exactly 28 canonical tools and no stale schema labels', async () => {
  const rows = [...mapping.matchAll(/^\| \*\*([a-z][a-z_]+)\*\* \|/gm)].map(match => match[1]);
  assert.equal(rows.length, 28);
  assert.equal(new Set(rows).size, 28);
  assert.match(mapping, /deadline_status/);
  assert.doesNotMatch(mapping, /deadline_coverage|Site v49|Site v61/);
  assert.match(mapping, /get_homework_peer_review.*assignment-coach \(status only\)/);
});

test('the five Skill eval sets include positive and negative scenarios', async () => {
  for (const name of allSkills) {
    const data = JSON.parse(await read('evals/' + name + '/cases.json'));
    assert.equal(data.skill, name);
    assert.ok(data.cases.filter(item => item.negative !== true).length >= 5, name + ' positive cases');
    assert.ok(data.cases.filter(item => item.negative === true).length >= 3, name + ' negative cases');
  }
});

test('packaging stages the shared references for all five independent Skills', async () => {
  const script = await read('scripts/package-plugin.mjs');
  assert.match(script, /campus-workflows\.md/);
  assert.match(script, /tool-mapping\.md/);
  for (const name of allSkills) assert.ok(script.includes(name), name);
  assert.match(script, /symlink|isSymbolicLink/);
  assert.match(script, /secret|PRIVATE KEY|gh\[pousr\]/i);
});
