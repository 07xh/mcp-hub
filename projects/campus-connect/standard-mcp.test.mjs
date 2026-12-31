import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createStandardWorker} from './standard-mcp.mjs';
import {createWorker} from './worker.mjs';
const base='https://campus-test.example';
const token='aB42Z9_0'.repeat(5);
const headers={'authorization':'Bearer '+token,'content-type':'application/json','accept':'application/json, text/event-stream'};
const env={CAMPUS_MCP_ORIGIN:base,CAMPUS_MCP_TOKEN:token};
const rpc=(method,params,id=1)=>({jsonrpc:'2.0',id,method,params});
const request=(body,override={},path='/mcp')=>new Request(base+path,{method:'POST',headers:{...headers,...override},body:JSON.stringify(body)});
const build=()=>{const calls=[];return {calls,worker:createStandardWorker({service:{async invoke(...args){calls.push(args);return {source:'synthetic',ok:true}},async attachment(){return {bytes:new Uint8Array([65]),name:'练习.txt'}}}})}};
test('private by default, Sites header spoofing and absent token rejected before dispatch',async()=>{
 const {worker,calls}=build();
 for(const bad of [{authorization:''},{authorization:'Bearer wrong','oai-authenticated-user-id':'trusted'}])assert.equal((await worker.fetch(request(rpc('tools/list'),bad),env)).status,401);
 assert.equal(calls.length,0);
});
test('initialize, notifications, optional GET, unsupported protocol and Origin',async()=>{
 const {worker}=build();
 const call=await worker.fetch(request(rpc('initialize',{protocolVersion:'2025-11-25'})),env);
 assert.equal((await call.json()).result.protocolVersion,'2025-11-25');
 for(const m of ['notifications/initialized','notifications/cancelled'])assert.equal((await worker.fetch(request({jsonrpc:'2.0',method:m}),env)).status,202);
 assert.equal((await worker.fetch(new Request(base+'/mcp',{headers}),env)).status,405);
 assert.equal((await worker.fetch(request(rpc('ping'),{'MCP-Protocol-Version':'1900-01-01'}),env)).status,400);
 assert.equal((await worker.fetch(request(rpc('ping'),{origin:'https://other.example'}),env)).status,403);
 assert.equal((await worker.fetch(request(rpc('ping'),{origin:'https://gemini.google.com'}),env)).headers.get('access-control-allow-origin'),'https://gemini.google.com');
});
test('public tools only; private calls and unrecognized arguments are blocked',async()=>{
 const {worker,calls}=build();
 const list=await (await worker.fetch(request(rpc('tools/list')),env)).json();
 assert.deepEqual(list.result.tools.map(t=>t.name).sort(),['get_ncwu_calendar','get_ncwu_notice','list_ncwu_notices','search_ncwu_notices']);
 let x=await (await worker.fetch(request(rpc('tools/call',{name:'list_courses',arguments:{}})),env)).json();
 assert.equal(x.error.code,-32602);
 x=await (await worker.fetch(request(rpc('tools/call',{name:'get_ncwu_calendar',arguments:{toString:'x'}})),env)).json();
 assert.equal(x.error.code,-32602);
 assert.equal(calls.length,0);
 const y=await (await worker.fetch(request(rpc('tools/call',{name:'get_ncwu_calendar',arguments:{}})),env)).json();
 assert.equal(JSON.parse(y.result.content[0].text).source,'synthetic');
});
test('private attachment checks permission, later text parsing intact; direct link carries no credentials',async()=>{
 const {worker}=build(),url=base+'/mcp/attachment?course=c1&index=1&attachment_id=aaaaaaaaaaaaaaaaaaaaaaaa';
 assert.equal((await worker.fetch(new Request(url,{headers}),env)).status,404);
 const real={...env,CAMPUS_ALLOW_PRIVATE:'true'};
 assert.equal((await worker.fetch(new Request(url),real)).status,401);
 const res=await worker.fetch(new Request(url,{headers}),real);
 assert.equal(res.status,200); assert.equal(res.headers.get('cache-control'),'no-store');
 assert.equal(res.headers.get('content-type'),'application/octet-stream');
 assert.equal(await res.text(),'A');
 const parse=await(await worker.fetch(request(rpc('tools/call',{name:'parse_homework_attachment',arguments:{course:'c1',index:1,attachment_id:'aaaaaaaaaaaaaaaaaaaaaaaa'}})),real)).json();
 assert.equal(parse.result.isError,undefined);
});
test('oversize input prevented without invoking business',async()=>{
 const {worker,calls}=build();
 const res=await worker.fetch(request(rpc('tools/call',{name:'get_ncwu_calendar',arguments:{anything:'x'.repeat(40000)}})),env);
 assert.equal(res.status,413);assert.equal(calls.length,0);
});
test('public OAuth grant does not gain access when deployment later enables private',async()=>{
 const {worker,calls}=build();
 const noBearer={authorization:''};
 const active={...env,CAMPUS_ALLOW_PRIVATE:'true'};
 const who={owner:true,private:false};
 assert.equal((await (await worker.fetch(request(rpc('tools/call',{name:'list_courses',arguments:{}}),noBearer),active,who)).json()).error.code,-32602);
 const raw=await worker.fetch(new Request(base+'/mcp/attachment?course=c1&index=1&attachment_id=aaaaaaaaaaaaaaaaaaaaaaaa'),active,who);
 assert.equal(raw.status,404);
 assert.equal(calls.length,0);
});
test('duplicate attachment selectors and spoofed deployment host fail closed',async()=>{
 const {worker}=build();
 const active={...env,CAMPUS_ALLOW_PRIVATE:'true'};
 assert.equal((await worker.fetch(new Request(base+'/mcp/attachment?course=c1&course=c2&index=1&attachment_id=aaaaaaaaaaaaaaaaaaaaaaaa',{headers}),active)).status,400);
 assert.equal((await worker.fetch(new Request('https://other.test/mcp',{headers,method:'POST',body:JSON.stringify(rpc('ping'))}),active)).status,403);
});

test('all 34 Gemini tool schemas equal Sites without widening a public grant',async()=>{
 const sites=createWorker(()=>{throw new Error('catalog must not make upstream requests')});
 const sitesResponse=await sites.fetch(new Request(base+'/mcp',{
   method:'POST',headers:{'content-type':'application/json'},
   body:JSON.stringify(rpc('tools/list',{})),
 }),{});
 const published=(await sitesResponse.json()).result.tools;
 assert.equal(published.length,34);
 const {worker}=build();
 const active={...env,CAMPUS_ALLOW_PRIVATE:'true'};
 const paired={owner:true,private:true};
 const noBearer={authorization:''};
 const full=await (await worker.fetch(request(rpc('tools/list',{}),noBearer),active,paired)).json();
 assert.deepEqual(full.result.tools,published.map(({icons,_meta,...schema})=>schema));
 const restricted=await (await worker.fetch(request(rpc('tools/list',{}),noBearer),active,{owner:true,private:false})).json();
 assert.deepEqual(restricted.result.tools.map(t=>t.name).sort(),[
   'get_ncwu_calendar','get_ncwu_notice','list_ncwu_notices','search_ncwu_notices',
 ]);
});

test('all Sites tools dispatch on the Gemini entry with their unchanged required arguments',async()=>{
 const {worker,calls}=build(), noBearer={authorization:''}, who={owner:true,private:true};
 const active={...env,CAMPUS_ALLOW_PRIVATE:'true'};
 const {result:{tools}}=await (await worker.fetch(request(rpc('tools/list',{}),noBearer),active,who)).json();
 for(const {name,inputSchema} of tools){
   const args=Object.fromEntries(inputSchema.required.map(k=>{
     const prop=inputSchema.properties[k];
     return [k,prop.enum?.[0]??(prop.type==='integer'?prop.minimum:prop.type==='boolean'?true:
       k==='url'?'https://www2.ncwu.edu.cn/jhxq/info/1001/1234.htm':prop.pattern?'a'.repeat(24):'synthetic')];
   }));
   const res=await (await worker.fetch(request(rpc('tools/call',{name,arguments:args}),noBearer),active,who)).json();
   assert.equal(res.result?.isError,undefined,name);
   assert.equal(JSON.parse(res.result.content[0].text).source,'synthetic',name);
   assert.deepEqual(calls.at(-1).slice(0,2),[name,args],name);
 }
 assert.equal(calls.length,34);
});

test('Gemini handshake routes to the five read-only workflows only for a private grant',async()=>{
 const {worker}=build(), noBearer={authorization:''};
 const active={...env,CAMPUS_ALLOW_PRIVATE:'true'};
 const hello=await (await worker.fetch(request(rpc('initialize',{protocolVersion:'2025-11-25'}),noBearer),active,{owner:true,private:true})).json();
 for(const tool of ['get_weekly_briefing','list_homework_questions','parse_homework_attachment','list_materials','list_ncwu_notices'])assert.match(hello.result.instructions,new RegExp(tool));
 const pub=await (await worker.fetch(request(rpc('initialize',{protocolVersion:'2025-11-25'}),noBearer),active,{owner:true,private:false})).json();
 assert.doesNotMatch(pub.result.instructions,/get_weekly_briefing|parse_homework_attachment/);
 assert.match(pub.result.instructions,/list_ncwu_notices/);
});

test('only private Bearer can explicitly open one homework after acknowledging timer risk',async()=>{
 let count=0;
 const worker=createStandardWorker({service:{async openHomework(){count++;return {items:[]}}}});
 const active={...env,CAMPUS_ALLOW_PRIVATE:'true'};
 const call=async(body,config=active,principal=null)=>(await worker.fetch(request(body,principal?{authorization:''}:{}),config,principal)).json();
 const name='open_homework_questions';
 const args={course:'Python',index:2,confirm_title:'t3循环',accept_timer:true};
 const open=a=>rpc('tools/call',{name,arguments:a});
 const tool=(await call(rpc('tools/list'))).result.tools.find(t=>t.name===name);
 assert.equal(tool.annotations.readOnlyHint,false);
 for(const a of [{...args,accept_timer:false},{...args,accept_timer:1},{...args,confirm_title:''},{...args,url:'x'}])
   assert.equal((await call(open(a))).error.code,-32602);
 assert.ok((await call(open(args),env)).error);
 assert.ok((await call(open(args),active,{owner:true,private:true})).error);
 assert.ok((await call(open(args))).result);
 assert.equal(count,1);
});

test('reject changed question order, changed options and missing page keys before dispatch',async()=>{
 const {verifyQuestionSet}=await import('./worker.mjs');
 const item={title:'t3',url:'https://example.org/?workId=8'};
 const q=[{stem:'a',options:['A','B']},{stem:'b'}];
 const key=await verifyQuestionSet('course',item,q);
 assert.equal(await verifyQuestionSet('course',item,q,key),key);
 for(const changed of [[q[1],q[0]],[{stem:'a',options:['B','A']},q[1]]])
   await assert.rejects(verifyQuestionSet('course',item,changed,key),{code:'question_set_changed'});
 let count=0;
 const worker=createStandardWorker({service:{async openHomework(){count++;return {}}}});
 const args={course:'course',index:1,confirm_title:'t3',accept_timer:true,offset:5};
 const call=async a=>(await worker.fetch(request(rpc('tools/call',{name:'open_homework_questions',arguments:a})),{...env,CAMPUS_ALLOW_PRIVATE:'true'})).json();
 assert.equal((await call(args)).error.code,-32602);
 assert.equal(count,0);
 assert.ok((await call({...args,question_set:key})).result);
 assert.equal(count,1);
});
