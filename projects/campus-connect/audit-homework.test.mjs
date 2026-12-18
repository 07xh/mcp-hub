import assert from 'node:assert/strict';
import test from 'node:test';
import {listHomework,pendingAcrossCourses} from './homework-service.mjs';
import {CampusError} from './shared.mjs';

function fakeClient(rowsByCourse,detail = async () => ({deadline:'2026-12-19'})) {
  const courses=rowsByCourse.map((_,i)=>({id:String(i),name:`课程 ${i+1}`}));
  const calls=[];
  const client={courses:async()=>courses,course:async()=>courses[0],homework:async c=>rowsByCourse[Number(c.id)].map((status,i)=>({
    index:i+1,title:`作业 ${i+1}`,status,url:`https://fixture.invalid/${i+1}`,
  })),deadlineClient:()=>({detail:async (...args)=>{calls.push(args);return detail(...args);}})};
  return {client,calls};
}

test('unknown or overdue homework cannot yield a false empty complete result',async()=>{
  const {client}=fakeClient([['已批阅','新状态','逾期未交','逾期未提交']]);
  const page=await pendingAcrossCourses(client,{});
  assert.equal(page.coverage,'partial');
  assert.equal(page.courses[0].unknown_status_count,1);
  assert.deepEqual(page.items.map(i=>i.status),['逾期未交','逾期未提交']);
  const empty=await pendingAcrossCourses(fakeClient([['已批阅']]).client,{});
  assert.equal(empty.coverage,'complete');
  assert.deepEqual(empty.items,[]);
});

test('pagination does not imply all-course coverage in either direction',async()=>{
  const {client}=fakeClient([[],[]]);
  for(const course_offset of [0,1]){
    const page=await pendingAcrossCourses(client,{course_offset,course_limit:1,include_deadlines:true});
    assert.equal(page.coverage,'partial');
    assert.equal(page.page_coverage,'complete');
    assert.equal(page.deadline_coverage,'partial');
    assert.equal(page.next_course_offset,course_offset===0?1:null);
  }
});

test('bulk deadlines only fetch finalized work and keep blocked deadlines explicit',async()=>{
  const {client,calls}=fakeClient([['未交','逾期未交','未知','已提交','待批阅','已批改']]);
  const page=await pendingAcrossCourses(client,{include_deadlines:true});
  assert.equal(page.deadline_coverage,'partial');
  assert.deepEqual(page.items.map(i=>i.deadline_status),Array(2).fill('not_checked_readonly'));
  assert.deepEqual(calls,[]);
  const list=await listHomework(client,{include_deadlines:true});
  assert.deepEqual(list.items.map(i=>i.deadline_status),[...Array(5).fill('not_checked_readonly'),'known']);
  assert.deepEqual(calls.map(([i])=>i.status),['已批改']);
  assert.ok(list.items.every(i=>!Object.hasOwn(i,'url')));
});

test('simultaneous expired session and throttling signal invalidation without retry',async()=>{
  const {client,calls}=fakeClient([['已批改','已批改']],async item=>{
    throw item.index===1?new CampusError('expired','session_expired'):new CampusError('throttled','upstream_rate_limited');
  });
  await assert.rejects(listHomework(client,{include_deadlines:true}),e=>e.code==='upstream_rate_limited'&&e.sessionExpired===true);
  assert.equal(calls.length,2);
});
