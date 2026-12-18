import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorker} from './worker.mjs';
const owner={'oai-authenticated-user-id':'owner','content-type':'application/json'};
const env={ALLOWED_USER_IDS:'owner'};
const modern={'mcp-protocol-version':'2026-07-28','mcp-method':'tools/list'};
const request=(worker,body,headers=owner,config=env)=>worker.fetch(new Request('https://campus.test/mcp',{method:'POST',headers,body:typeof body==='string'?body:JSON.stringify(body)}),config);
test('Sites modern discovery advertises cache isolation and server identity in metadata',async()=>{
 const r=await request(createWorker(),{jsonrpc:'2.0',id:1,method:'tools/list',params:{_meta:{'io.modelcontextprotocol/protocolVersion':'2026-07-28'}}},{...owner,...modern});
 assert.equal(r.status,200);
 const {result}=await r.json();
 assert.equal(result.resultType,'complete');
 assert.equal(result.cacheScope,'private');
 assert.equal(result.ttlMs,0);
 assert.equal(result._meta['io.modelcontextprotocol/serverInfo'].name,'campus-connect');
});
test('wrong modern version and unsupported origin are denied without invoking upstream',async()=>{
 const w=createWorker(()=>assert.fail('upstream must not run'));
 const q={jsonrpc:'2.0',id:1,method:'tools/list',params:{_meta:{'io.modelcontextprotocol/protocolVersion':'2025-11-25'}}};
 assert.equal((await request(w,q,{...owner,...modern,'mcp-protocol-version':'2025-11-25'})).status,400);
 assert.equal((await request(w,q,{...owner,origin:'https://other.example'})).status,403);
});
test('notifications have no response body; byte limit and invalid IDs have explicit status',async()=>{
 const w=createWorker(()=>assert.fail('upstream must not run'));
 const r=await request(w,{jsonrpc:'2.0',method:'notifications/initialized'});
 assert.equal(r.status,202);assert.equal(await r.text(),'');
 assert.equal((await request(w,{jsonrpc:'2.0',id:true,method:'tools/list'})).status,400);
 assert.equal((await request(w,' '.repeat(16385))).status,413);
});
test('concurrent authorized reads share one successful upstream sign-in',async()=>{
 let logins=0;
 const worker=createWorker(async target=>{
   const {pathname}=new URL(target);
   if(pathname==='/login')return new Response('登录页');
   if(pathname==='/fanyalogin'){
     logins++;
     await new Promise(r=>setTimeout(r,15));
     return Response.json({status:true},{headers:{'set-cookie':'sid=fixture; Domain=.chaoxing.com; Path=/'}});
   }
   if(pathname==='/base')return new Response("var fid='42'");
   if(pathname.endsWith('/courselistdata'))return new Response('<a href="stucoursemiddle?courseid=1&clazzid=2&cpi=3"></a><span class="course-name" title="课程"></span>');
   assert.fail('unexpected upstream route');
 });
 const config={...env,CHAOXING_PHONE:'fake',CHAOXING_PASSWORD:'fake'};
 const calls=await Promise.all([1,2,3].map(id=>request(worker,{jsonrpc:'2.0',id,method:'tools/call',params:{name:'list_courses'}},owner,config)));
 for (const r of calls)assert.equal((await r.json()).result.isError,undefined);
 assert.equal(logins,1);
});
test('failed login is suppressed during its cooldown without contacting upstream again',async()=>{
 let logins=0;
 const worker=createWorker(async target=>{
   if(new URL(target).pathname==='/login')return new Response('登录页');
   logins++;
   return Response.json({status:false,msg2:'账号不存在'});
 });
 const config={...env,CHAOXING_PHONE:'fake',CHAOXING_PASSWORD:'fake'};
 for(const id of [1,2]){
   const r=await request(worker,{jsonrpc:'2.0',id,method:'tools/call',params:{name:'list_courses'}},owner,config);
   assert.equal((await r.json()).result._meta['campus/errorCode'],'upstream_login_failed');
 }
 assert.equal(logins,1);
});
