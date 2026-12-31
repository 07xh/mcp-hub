import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {createWorker} from './worker.mjs';
import {contextBlock,describe,detailFields,dateLabel} from './chat/model.mjs';
import {connectHost,latestSelection,payload} from './chat/bridge.mjs';
import {pendingAcrossCourses} from './homework-service.mjs';
import {CampusError} from './shared.mjs';

const env={ALLOWED_USER_IDS:'owner',CHAOXING_PHONE:'mock-phone',CHAOXING_PASSWORD:'mock-password'};
const next=()=>new Promise(resolve=>setImmediate(resolve));
const rpc=async(worker,method,params={},user='')=>{
  const request=new Request('https://test.invalid/mcp',{method:'POST',headers:{'content-type':'application/json','oai-authenticated-user-id':user},
    body:JSON.stringify({jsonrpc:'2.0',method,params,id:1})});
  const result=await worker.fetch(request,env);
  assert.equal(result.headers.get('cache-control'),'no-store');
  return result.json();
};
test('a self-contained app covers exactly the nine read-only lists',async()=>{
  const worker=createWorker(()=>assert.fail('resource discovery must not fetch user data'));
  const info=(await rpc(worker,'server/discover')).result;
  assert.ok(info.capabilities.resources);
  assert.deepEqual(info.capabilities.extensions['io.modelcontextprotocol/ui'].mimeTypes,['text/html;profile=mcp-app']);
  const list=(await rpc(worker,'tools/list')).result.tools;
  assert.equal(list.length,36);
  const cards=list.filter(t=>t._meta?.ui.resourceUri);
  assert.equal(cards.length,9);
  const [resource]=(await rpc(worker,'resources/list')).result.resources;
  const init=(await rpc(worker,'initialize')).result;
  assert.deepEqual(info.serverInfo.icons,init.serverInfo.icons);
  assert.deepEqual(resource.icons,info.serverInfo.icons);
  assert.match(resource.icons[0].src,/^data:image\/png;base64,iVBOR/);
  for (const card of cards) assert.deepEqual(card.icons,resource.icons);
  assert.equal(resource.uri,'ui://campus/agenda-v6.html');
  assert.equal(resource.mimeType,'text/html;profile=mcp-app');
  for (const t of cards){
    assert.equal(t._meta.ui.resourceUri,resource.uri);
    assert.ok(t.annotations.readOnlyHint);
    assert.equal(t._meta['openai/outputTemplate'],undefined);
    assert.equal(t._meta['openai/ui'].preferredModelDisplayMode,'inline');
  }
  const readRes=(await rpc(worker,'resources/read',{uri:resource.uri})).result;
  assert.equal(readRes.ttlMs,300000);
  assert.equal(readRes.cacheScope,'public');
  const {contents:[item]}=readRes;
  assert.equal(item.mimeType,resource.mimeType);
  assert.deepEqual(item._meta.ui.csp.connectDomains,[]);
  assert.deepEqual(item._meta['openai/ui'].availableDisplayModes,['inline','fullscreen']);
  assert.equal(item._meta['openai/widgetCSP'],undefined);
  assert.ok(gzipSync(item.text).length<15000);
  assert.match(item.text,/ui\/update-model-context/);
  assert.doesNotMatch(item.text,/mock-phone|mock-password|CHAOXING_|innerHTML|document\.cookie|localStorage|<script\s+src=|\bfetch\(/);
  for(const uri of ['ui://campus/../.env',resource.uri+'?url=bad','https://example.test',null]){
    assert.equal((await rpc(worker,'resources/read',{uri})).error.code,-32002);
  }
  for(const uri of ['ui://campus/agenda-v1.html','ui://campus/agenda-v2.html','ui://campus/agenda-v3.html','ui://campus/agenda-v4.html','ui://campus/agenda-v5.html','ui://campus/course-card.html']){
    const legacy=(await rpc(worker,'resources/read',{uri})).result;
    assert.equal(legacy.contents[0].uri,uri);
    assert.equal(legacy.cacheScope,'public');
  }
  for(const t of cards)assert.equal((await rpc(worker,'tools/call',{name:t.name},'unknown')).error.code,-32001);
  assert.equal((await rpc(worker,'tools/call',{name:'get_schedule',arguments:{week:999}},'owner')).result.isError,true);
});

test('an authenticated chat returns the same data as legacy text and no session values',async()=>{
  const w=createWorker(async url=>{
    const path=new URL(url).pathname;
    if(path==='/login')return new Response('');
    if(path==='/fanyalogin')return Response.json({status:true},{headers:{'set-cookie':'sid=super-private; Path=/; Domain=.chaoxing.com'}});
    if(path==='/base')return new Response("var fid = '10'");
    if(path.endsWith('/getMyLessons'))return Response.json({result:1,data:{curriculum:{firstWeekDate:Date.parse('2026-09-07T00:00:00+08:00')},
      lessonArray:[{name:'测试',teacherName:'甲',dayOfWeek:3,beginNumber:1,length:2,location:'301'}]}});
    throw Error('unexpected');
  });
  const {result}=await rpc(w,'tools/call',{name:'get_schedule',arguments:{week:1}},'owner');
  assert.deepEqual(result.structuredContent.data,JSON.parse(result.content[0].text));
  assert.doesNotMatch(JSON.stringify(result),/super-private|mock-phone|mock-password/);
  const model=describe(payload(result));
  assert.equal(model.info,'9月7日 — 9月13日');
  assert.equal(model.rows[0].right,'第1–2节');
  assert.match(contextBlock(model.rows[0]).text,/2026-09-09/);
  const legacy=payload({content:result.content},{tool:'get_schedule',query:{week:1}});
  assert.deepEqual(legacy.data,result.structuredContent.data);
  assert.throws(()=>payload({isError:true,content:[{text:'读取失败'}]}),/读取失败/);
});
test('preserves zero points, partial coverage, no-year dates and guarded item references',()=>{
  assert.equal(dateLabel('1-3 18:00'),'1月3日\n18:00');
  const x={tool:'list_pending_homework',query:{},data:{items:[{title:'作业一',course_id:'abc',course:'数学',index:3,deadline:'12-31 09:00'}],
    total_courses:6,next_course_offset:4,coverage:'partial',courses:[{course:'英语',status:'read_failed'}]}};
  const {rows,warning,next}=describe(x);
  assert.match(warning,/英语/);
  assert.equal(next.course_offset,4);
  assert.match(contextBlock(rows[0]).text,/"index":3/);
  assert.throws(()=>detailFields(rows[0],{index:3,title:'新作业'}),/刷新/);
  assert.equal(detailFields(rows[0],{index:3,title:'作业一',score:0}).at(-1)[1],0);
  const [exam]=describe({tool:'list_exams',query:{},data:[{name:'测试',score:70,time:'待定',status:'未开始'}]}).rows;
  assert.doesNotMatch(contextBlock(exam).text,/70/);
  assert.equal(exam.phase,'未开始');
});
test('notices, courses, weekly briefing and unknown dates have usable empty and partial states',()=>{
  const make=(tool,data)=>describe({tool,query:{},data});
  assert.equal(make('list_notices',[{unread:true,summary:'正文'}]).rows[0].phase,'未读');
  assert.equal(make('list_courses',[{id:'xyz',name:'课'}]).rows[0].more.query.course,'xyz');
  const page=make('search_ncwu_notices',{sources:[{error:'failed',name:'教务处'}],items:[],next_page:3});
  assert.equal(page.next.page,3);assert.match(page.warning,/教务处/);
  const week=make('get_weekly_briefing',{week:{start:'2026-12-28',end:'2027-01-03'},sources:{exams:{status:'failed'}},
    items:[],overdue:[{kind:'homework',title:'已过期'}],undated:[{kind:'exam',title:'未知'}]});
  assert.deepEqual(week.phases,['往期待交','日期待定']);assert.match(week.warning,/考试/);
  assert.equal(make('list_homework',{items:[],total:0}).rows.length,0);
});

test('burst selections send only the latest update after a slow acknowledgement',async()=>{
  const calls=[],acks=[];let release;
  const state=latestSelection(async items=>{calls.push(items);if(calls.length===1)await new Promise(r=>release=r)},ok=>acks.push(ok));
  state.set(['a']);await next();
  state.set(['a','b']);state.set(['b']);state.set([]);
  assert.equal(state.busy(),true);release();await next();
  assert.deepEqual(calls,[['a'],[]]);assert.deepEqual(acks,[true]);assert.equal(state.busy(),false);
});
function fakeHost() {
  const calls=[],events={},outputs=[],contexts=[];
  const parent={postMessage:m=>calls.push(m)};
  const win={parent,setTimeout,clearTimeout,addEventListener:(key,fn)=>events[key]=fn,removeEventListener:key=>delete events[key]};
  const input=(data,source=parent,origin='https://host.example')=>events.message({source,origin,data:{jsonrpc:'2.0',...data}});
  const bridge=connectHost(win,{output:r=>outputs.push(r),context:r=>contexts.push(r)});
  return {bridge,calls,events,outputs,contexts,input};
}
test('the app handshake ignores other frames, handles context removal and never sends a chat message',async()=>{
  const {bridge,calls,events,outputs,contexts,input}=fakeHost();
  assert.equal(calls[0].method,'ui/initialize');
  input({id:calls[0].id,result:{}},{});await next();assert.equal(calls.length,1);
  input({id:calls[0].id,result:{hostCapabilities:{updateModelContext:{text:{}},serverTools:{}},hostContext:{theme:'dark'}}});
  await next();assert.equal(calls[1].method,'ui/notifications/initialized');
  input({method:'ui/notifications/tool-result',params:1},undefined,'https://other.example');
  input({method:'ui/notifications/tool-result',params:2});
  assert.deepEqual(outputs,[2]);
  const attach=bridge.attach([{type:'text',text:'选择'}]);
  const c=calls.at(-1);assert.equal(c.method,'ui/update-model-context');input({id:c.id,result:{}});await attach;
  input({method:'ui/notifications/host-context-changed',params:{'openai/modelContext':null}});
  assert.deepEqual(contexts,[{theme:'dark'},{'openai/modelContext':null}]);
  const read=bridge.call('list_courses',{});const r=calls.at(-1);
  assert.equal(r.method,'tools/call');input({id:r.id,result:{content:[]}});await read;
  bridge.size(350);assert.equal(calls.at(-1).params.height,350);
  const modeReq=bridge.displayMode('fullscreen');
  const dm=calls.at(-1);assert.equal(dm.method,'ui/request-display-mode');assert.equal(dm.params.mode,'fullscreen');
  input({id:dm.id,result:{mode:'fullscreen'}});await modeReq;
  const linkReq=bridge.openLink('https://www2.ncwu.edu.cn/test.htm');
  const lk=calls.at(-1);assert.equal(lk.method,'ui/open-link');assert.equal(lk.params.url,'https://www2.ncwu.edu.cn/test.htm');
  input({id:lk.id,result:{}});await linkReq;
  await bridge.openLink('javascript:alert(1)');assert.equal(calls.at(-1).id,lk.id);
  assert.ok(!calls.some(m=>m.method==='ui/message'));
  input({method:'ui/resource-teardown',id:23});assert.equal(events.message,undefined);
});
test('legacy hosts still get a usable card and never claim a selection was attached without support',async()=>{
  const {bridge,calls,input,events,outputs}=fakeHost();
  input({id:calls[0].id,result:{hostCapabilities:{}}});await next();
  const out={tool:'list_courses',data:[]};
  events['openai:set_globals']({detail:{globals:{toolOutput:out}}});
  events['openai:set_globals']({detail:{globals:{toolOutput:out}}});
  assert.equal(outputs.length,1);
  assert.equal(outputs[0].tool,'list_courses');
  await assert.rejects(bridge.attach([]),/不支持/);bridge.dispose();
});

test('older clients can negotiate resources and open the cached v1 URI',async()=>{
  const w=createWorker(()=>assert.fail());
  const init=await rpc(w,'initialize',{protocolVersion:'2025-06-18'});
  assert.equal(init.result.protocolVersion,'2025-06-18');
  assert.ok(init.result.capabilities.resources);
  const uri='ui://campus/agenda-v1.html';
  const [r]=(await rpc(w,'resources/read',{uri})).result.contents;
  assert.equal(r.uri,uri);assert.match(r.text,/正在连接聊天窗口/);
});
