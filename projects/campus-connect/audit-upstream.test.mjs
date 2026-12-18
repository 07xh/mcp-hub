import test from 'node:test';
import assert from 'node:assert/strict';
import {Campus} from './upstream.mjs';
test('an unexpected page is not an empty examination schedule',async()=>{
 const c=new Campus(async()=>new Response('<title>维护</title>'));
 await assert.rejects(c.exams(),{code:'upstream_unrecognized'});
});
test('schedule returns unknown dates for invalid epoch units or weekday',async()=>{
 for (const [epoch,day] of [[1796572800,1],[1796572800000,8]]) {
  const c=new Campus(async()=>Response.json({result:1,data:{curriculum:{firstWeekDate:epoch,currentWeek:1},lessonArray:[{name:'课程',dayOfWeek:day}]}}));
  assert.equal((await c.schedule()).lessons[0].date,null);
 }
});
test('session extraction handles spacing and requires a valid school identifier',async()=>{
 const c=new Campus(async()=>new Response("var fid='42'"));
 await c.verifySession();assert.equal(c.snapshot().fid,'42');
 const bad=new Campus(async()=>new Response("var uid='1'"));
 await assert.rejects(bad.verifySession(),{code:'session_expired'});
});
test('non-file response is bounded even without a Content-Length',async()=>{
 const data=new Uint8Array(1024*1024);
 let count=0,cancelled=false;
 const c=new Campus(async()=>new Response(new ReadableStream({
  pull(controller){if(count++<6)controller.enqueue(data);else controller.close()},
  cancel(){cancelled=true}
 })));
 await assert.rejects(c.exams(),{code:'response_too_large'});
 assert.equal(cancelled,true);
});
test('a pending homework read preserves the authorized listing without opening an unverified follow-up page',async()=>{
 let checks=0;
 const c=new Campus(async()=>{checks++;return new Response(null,{status:302,headers:{location:'/mooc-ans/mooc2/work/dowork?courseId=1&classId=2&workId=42'}})});
 const result=await c.homeworkQuestionList({courseid:'1',clazzid:'2'},{index:1,title:'作业',status:'未交',
   url:'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/task?courseId=1&classId=2&workId=42'});
 assert.equal(checks,1);
 assert.equal(result.question_access,'not_exposed');
 assert.deepEqual(result.questions,[]);
});

test('explicit opening reuses one teacher page and checks course and work identity',async()=>{
 const target={courseid:'1',clazzid:'2'};
 const item={title:'t3循环',status:'未交',index:2,url:'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/task?courseId=1&classId=2&workId=42'};
 let calls=0;
 const c=new Campus(async(url,init)=>{
   assert.equal(init.method??'GET','GET');
   calls++;
   if(calls===1)return new Response(null,{status:302,headers:{location:item.url.replace('/task','/dowork')}});
   return new Response('<div class="mark_table"><div class="questionLi"><div class="qtContent">循环练习</div><textarea>hidden</textarea></div></div>');
 });
 await assert.rejects(c.openTeacherPage({...target,clazzid:'3'},item));
 item.teacherPage=await c.openTeacherPage(target,item);
 const result=await c.homeworkQuestionList(target,item);
 assert.equal(result.questions.length,1);
 assert.doesNotMatch(JSON.stringify(result),/hidden/);
 await c.homeworkAttachmentList(item);
 assert.equal(calls,2);
});
