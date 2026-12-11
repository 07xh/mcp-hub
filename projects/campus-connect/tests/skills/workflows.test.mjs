import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const root=new URL('../../',import.meta.url);
const read=path=>readFile(new URL(path,root),'utf8');
const rules={
  'campus-briefing': {
    calls:['get_schedule','list_pending_homework','list_homework','list_exams','get_progress'],
    evidence:['next_course_offset','deadline_coverage','coverage','rate_limited','Asia/Shanghai','not_exposed'],
  },
  'course-materials-tutor': {
    calls:['list_courses','list_chapters','list_materials','find_materials'],
    evidence:['metadata only','do not claim to have read','document-reading'],
  },
  'campus-notices': {
    calls:['list_notices','list_ncwu_notices','search_ncwu_notices','get_ncwu_notice','get_ncwu_calendar'],
    evidence:['do not construct','returned URL','partial','cannot claim','attachment links'],
  },
};
const mapping=await read('docs/SKILL_TOOL_MAPPING.md');
const allowed=new Set([...mapping.matchAll(/^\| \*\*([a-z][a-z_]+)\*\* \|/gm)].map(m=>m[1]));
for(const [name,{calls,evidence}] of Object.entries(rules)){
  test(name+' only directs calls available in the MCP contract',async()=>{
    const skill=await read('skills/'+name+'/SKILL.md');
    assert.ok(skill.startsWith('---\nname: '+name+'\ndescription: Use when '));
    assert.ok(skill.split('\n').length<500);
    assert.match(skill,/references\/tool-mapping\.md/);
    for(const call of calls) assert.ok(skill.includes(call),call);
    for(const match of skill.matchAll(/`((?:list|get|search|find|parse|download)_[a-z_]+)`/g)){
      assert.ok(allowed.has(match[1]),match[1]);
    }
    for(const phrase of evidence) assert.ok(skill.includes(phrase),phrase);
  });
}
