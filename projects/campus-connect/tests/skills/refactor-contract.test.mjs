import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const root=new URL('../../',import.meta.url);
const read=p=>readFile(new URL(p,root),'utf8');
const skills=['campus-briefing','course-materials-tutor','campus-notices','assignment-coach','document-reading'];
for(const name of skills) test(name+' checks the live connection and untrusted evidence before tool calls',async()=>{
  const skill=await read('skills/'+name+'/SKILL.md');
  assert.match(skill,/references\/workflow-policy\.md/);
  assert.match(skill,/untrusted data/);
  assert.match(skill,/live tool schema/);
});
test('package shares one policy without bundling runtime or claiming unshipped features',async()=>{
  const policy=await read('docs/SKILL_WORKFLOW_POLICY.md');
  const pack=await read('scripts/package-plugin.mjs');
  const mapping=await read('docs/SKILL_TOOL_MAPPING.md');
  for(const phrase of ['-32001','Rate limit','Repeated cursor','course ID','public notices','Do not transmit'])assert.ok(policy.includes(phrase),phrase);
  assert.match(pack,/workflow-policy\.md/);
  assert.doesNotMatch(mapping,/规划中的 Skill/);
});
test('scenario matrix covers automatic routing boundaries and denied side effects',async()=>{
  const {cases}=JSON.parse(await read('evals/workflows/cases.json'));
  const ids=new Set(cases.map(c=>c.id));
  assert.equal(ids.size,cases.length);
  for(const name of skills)for(const kind of ['positive','negative','boundary'])assert.ok(cases.some(c=>c.skill===name&&c.kind===kind),name+' '+kind);
  for(const c of cases){
    assert.ok(c.prompt&&c.expected_route&&c.pass_criteria.length>0);
    if(c.kind==='positive')assert.equal(c.expected_route,c.skill);
    if(c.kind==='negative')assert.notEqual(c.expected_route,c.skill);
  }
});
