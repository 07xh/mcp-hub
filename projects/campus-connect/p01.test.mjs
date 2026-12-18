import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorker} from './worker.mjs';
import {weeklyBriefing} from './weekly-briefing.mjs';
import {CampusError} from './shared.mjs';
import {Campus} from './upstream.mjs';

test('week dates use Beijing Monday and preserve unknown data',async()=>{
  const client={
    schedule:async()=>({lessons:[{name:'周五课',date:'2026-12-11',first_section:2},{name:'未标日期',date:null},{name:'下周课',date:'2026-12-14'}]}),
    exams:async()=>[{name:'周三考试',time:'2026-12-09 14:00'},{name:'日期不详考试',time:'12-10'}],
    courses:async()=>[{id:'1-2-3',name:'课'}],homework:async()=>[{index:2,title:'本周作业',status:'未交',url:'private',deadline:'2026年12月10日20:00',deadline_status:'known'},{index:3,title:'日期不详作业',status:'未交',url:'private2'}],
    deadlineClient:()=>({detail:async a=>({deadline:a.index===2?'2026-12-10 20:00':null})}),
  };
  const x=await weeklyBriefing(client,{},new Date('2026-12-11T20:00:00Z'));
  assert.deepEqual(x.week,{start:'2026-12-07',end:'2026-12-13',timezone:'Asia/Shanghai'});
  assert.deepEqual(x.items.map(a=>a.title),['周三考试','本周作业','周五课']);
  assert.equal(x.undated.length,3);
  assert.equal(x.date_coverage,'partial');
  assert.doesNotMatch(JSON.stringify(x),/private/);
});
test('preserves years only when shown on the homework page',()=>{
  const c=new Campus();
  const i={index:1,title:'小测',status:'未交'};
  assert.equal(c.homeworkMetadata(i,'作答时间：2026-12-9 09:00 至 2026-12-12 20:00').deadline,'2026-12-12 20:00');
  assert.equal(c.homeworkMetadata(i,'作答时间：12-9 09:00 至 12-12 20:00').deadline,'12-12 20:00');
});
test('weekly briefing distinguishes failed and rate-limited sources from empty results',async()=>{
  const c={schedule:async()=>{throw new CampusError('暂时不可用');},exams:async()=>{throw new CampusError('限流','upstream_rate_limited');},courses:async()=>assert.fail('should stop after rate limit')};
  const x=await weeklyBriefing(c,{},new Date('2026-12-11T20:00:00Z'));
  assert.equal(x.coverage,'partial');
  assert.deepEqual(Object.values(x.sources).map(s=>s.status),['failed','rate_limited','not_checked']);
});
const signed='https://d0.cldisk.com/download/lesson?sig=MOCK-SENSITIVE';
const row=(title,id,link,attrs='download')=>`<dt onclick="toOpen('${title}','txt',${id},'','','',0,0,'','fixture')">${link?`<a ${attrs} href="${link}">下载</a>`:''}</dt>`;
const directory=row('公开讲义.txt',4,signed)+row('只有标题.txt',5,null)+row('私密讲义.txt',6,signed,'download hidden')+row('外链.txt',7,'https://example.test/file')+
  row('不支持格式.zip',8,signed)+row('只可预览.txt',9,signed,'')+row('导出重定向.txt',10,'https://d0.cldisk.com/redirect');
const cfg={ALLOWED_USER_IDS:'mock-user',CHAOXING_PHONE:'demo',CHAOXING_PASSWORD:'demo'};
const run=async(allowed=true)=>{
  let hits=0;
  const worker=createWorker(async(target,init)=>{
    const u=new URL(target);
    if(u.pathname==='/login')return new Response('login');
    if(u.pathname==='/fanyalogin')return Response.json({status:true},{headers:{'set-cookie':'sid=mock; Domain=.chaoxing.com; Path=/'}});
    if(u.pathname==='/base')return new Response("var fid = '42'");
    if(u.pathname.endsWith('/courselistdata'))return new Response('<a href="stucoursemiddle?courseid=1&clazzid=2&cpi=3"></a><span class="course-name" title="模拟课"></span>');
    if(u.pathname.endsWith('/stu-datalist'))return new Response(directory);
    if(u.hostname==='d0.cldisk.com'){
      assert.equal(init.method,'GET');assert.equal(init.headers.has('cookie'),false);hits++;
      if(u.pathname==='/redirect')return new Response(null,{status:302,headers:{location:'https://example.test/redir'}});
      return new Response('第一行\n第二行\n第三行',{headers:{'content-type':'text/plain'}});
    }
    assert.fail('unexpected fetch '+u.origin+u.pathname);
  });
  const rpc=async(name,args)=>worker.fetch(new Request('https://campus.test/mcp',{method:'POST',headers:{'content-type':'application/json',...(allowed?{'oai-authenticated-user-id':'mock-user'}:{})},body:JSON.stringify({id:1,jsonrpc:'2.0',method:'tools/call',params:{name,arguments:args}})}),cfg).then(r=>r.json());
  return {rpc,hits:()=>hits};
};
test('only an explicit visible supported link can be discovered and fetched by exact scoped handle',async()=>{
  const t=await run();
  const listing=await t.rpc('list_readable_course_materials',{course:'模拟课'});
  assert.equal(listing.result.isError,undefined,listing.result.content[0].text);
  const {items}=JSON.parse(listing.result.content[0].text);
  assert.deepEqual(items.map(x=>x.name),['公开讲义.txt','导出重定向.txt']);
  assert.doesNotMatch(JSON.stringify(items),/MOCK-SENSITIVE|cldisk/);
  assert.equal(t.hits(),0);
  const invalid=await t.rpc('parse_course_material',{course:'模拟课',material_id:'a'.repeat(24)});
  assert.equal(invalid.result.isError,true);
  const valid=await t.rpc('parse_course_material',{course:'模拟课',material_id:items[0].material_id,offset:1,limit:1});
  const file=JSON.parse(valid.result.content[0].text);
  assert.equal(file.items[0].text,'第二行');
  assert.equal(file.next_offset,2);
  const redirected=await t.rpc('parse_course_material',{course:'模拟课',material_id:items[1].material_id});
  assert.equal(redirected.result.isError,true);
  assert.equal(t.hits(),2);
  const unauthorized=await run(false);
  assert.equal((await unauthorized.rpc('parse_course_material',{course:'模拟课',material_id:items[0].material_id})).error.code,-32001);
  assert.equal(unauthorized.hits(),0);
});
