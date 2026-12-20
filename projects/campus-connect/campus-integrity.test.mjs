import test from 'node:test';
import assert from 'node:assert/strict';
import {operations,valid} from './tools.mjs';
import {Campus} from './upstream.mjs';
import {weeklyBriefing} from './weekly-briefing.mjs';
import {buildInfo} from './worker.mjs';

const run=(name,c,args={})=>{
  const op=operations.get(name);
  assert.ok(valid(args,op.schema.inputSchema));
  return op.run(c,args,{origin:'https://example.org'});
};
function fixture(){
  const rows=['已互评','已完成'].map((status,i)=>({index:i+1,status,title:'实验八',url:'https://example.org/work?workId=42&enc=temporary'}));
  const c={course:async()=>({id:'c',name:'Python'}),homework:async()=>rows,detail:async item=>item.title};
  return {rows,c};
}
test('same title and work ID, distinct roles, no signed URL, stale index stops before detail',async()=>{
  const {rows,c}=fixture();
  const {items}=await run('list_homework',c,{course:'c'});
  assert.notEqual(items[0].homework_id,items[1].homework_id);
  assert.ok(!JSON.stringify(items).includes('temporary'));
  const args={course:'c',index:2,homework_id:items[1].homework_id};
  rows[1].url=rows[1].url.replace('temporary','rotated');
  assert.equal(await run('get_homework_detail',c,args),'实验八');
  rows.reverse();
  await assert.rejects(run('get_homework_detail',c,args),{code:'homework_changed'});
  assert.equal(await run('get_homework_detail',c,{course:'c',index:1}),'实验八');
});
test('ambiguous identities do not mint misleading IDs',async()=>{
  const {rows,c}=fixture();
  rows[0].status='已完成';
  assert.ok((await run('list_homework',c,{course:'c'})).items.every(x=>!x.homework_id));
});
test('peer attachment list stops before reading files',async()=>{
  const {c}=fixture();
  const result=await run('list_homework_attachments',c,{course:'c',index:1});
  assert.equal(result.attachment_status,'unsupported_peer_review');
  assert.deepEqual(result.items,[]);
});
test('question pages bind visible text and choices, not private answers',async()=>{
  const {c}=fixture();
  const questions=[{number:1,text:'  a',student_answer:'private'},{number:2,text:'b'}];
  c.homeworkQuestionList=async()=>({questions});
  const args={course:'c',index:2,limit:1};
  const first=await run('list_homework_questions',c,args);
  assert.ok(!JSON.stringify(first).includes('private'));
  questions[0].student_answer='other';
  const next={...args,offset:1,question_set:first.question_set};
  assert.equal((await run('list_homework_questions',c,next)).items[0].number,2);
  questions[0].text='a';
  await assert.rejects(run('list_homework_questions',c,next),{code:'question_set_changed'});
});
test('attachment link carries the identity guard',async()=>{
  const {c}=fixture();
  c.homeworkAttachmentEntry=async()=>({name:'a.txt'});
  const {homework_id}=(await run('list_homework',c,{course:'c'})).items[1];
  const data=await run('download_homework_attachment',c,{course:'c',index:2,homework_id,attachment_id:'a'.repeat(24)});
  assert.equal(new URL(data.download_url).searchParams.get('homework_id'),homework_id);
});
test('zero task points are not evidence of an empty syllabus',async()=>{
  const c=new Campus();
  c.coursePage=async()=>'<input id="enc" value="fixture">';
  c.request=async()=>'已完成任务点：<span>0</span>/0';
  assert.equal((await c.chapters({},false)).progress_status,'no_task_points_reported');
  assert.equal((await c.chapters({},true)).chapters_status,'empty_unverified');
  c.request=async()=>'<html></html>';
  await assert.rejects(c.chapters({},true),{code:'upstream_unrecognized'});
});
test('empty schedule cannot produce a complete weekly briefing',async()=>{
  const c=new Campus();
  c.request=async()=>JSON.stringify({result:1,data:{lessonArray:[]}});
  c.exams=async()=>[];
  c.courses=async()=>[];
  const report=await weeklyBriefing(c);
  assert.equal(report.sources.schedule.reason,'empty_unverified');
  assert.equal(report.coverage,'partial');
});
test('concurrent reads share one request, failures never persist',async()=>{
  const c=new Campus();
  let calls=0;
  c.coursePage=async()=>{calls++;throw new Error('offline')};
  const read=()=>c.homework({id:'a'});
  await Promise.all([assert.rejects(read(),/offline/),assert.rejects(read(),/offline/)]);
  assert.equal(calls,1);
  await assert.rejects(read(),/offline/);
  assert.equal(calls,2);
});
test('runtime advertises the shared tool count',()=>assert.equal(buildInfo.shared_tools,operations.size));
