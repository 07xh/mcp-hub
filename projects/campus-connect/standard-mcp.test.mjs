import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createStandardWorker} from './standard-mcp.mjs';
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
 const {worker}=build(),url=base+'/mcp/attachment?course=c1&index=1&attachment_id=f1';
 assert.equal((await worker.fetch(new Request(url,{headers}),env)).status,404);
 const real={...env,CAMPUS_ALLOW_PRIVATE:'true'};
 assert.equal((await worker.fetch(new Request(url),real)).status,401);
 const res=await worker.fetch(new Request(url,{headers}),real);
 assert.equal(res.status,200); assert.equal(res.headers.get('cache-control'),'no-store');
 assert.equal(res.headers.get('content-type'),'application/octet-stream');
 assert.equal(await res.text(),'A');
 const parse=await(await worker.fetch(request(rpc('tools/call',{name:'parse_homework_attachment',arguments:{course:'c1',index:1,attachment_id:'f1'}})),real)).json();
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
 const raw=await worker.fetch(new Request(base+'/mcp/attachment?course=c1&index=1&attachment_id=f1'),active,who);
 assert.equal(raw.status,404);
 assert.equal(calls.length,0);
});
test('duplicate attachment selectors and spoofed deployment host fail closed',async()=>{
 const {worker}=build();
 const active={...env,CAMPUS_ALLOW_PRIVATE:'true'};
 assert.equal((await worker.fetch(new Request(base+'/mcp/attachment?course=c1&course=c2&index=1&attachment_id=f1',{headers}),active)).status,400);
 assert.equal((await worker.fetch(new Request('https://other.test/mcp',{headers,method:'POST',body:JSON.stringify(rpc('ping'))}),active)).status,403);
});
