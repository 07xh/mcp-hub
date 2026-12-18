import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createStandardWorker} from './standard-mcp.mjs';
import {museCallback} from './muse-policy.mjs';

// Keep the provider implementation, replacing only the Workers runtime base class.
const bundle=await build({entryPoints:['muse-entry.mjs'],bundle:true,format:'esm',platform:'browser',
  write:false,external:['file:*'],plugins:[{name:'workers',setup(b){
    b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'workers',namespace:'stub'}));
    b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:'export class WorkerEntrypoint {}'}));
  }}],alias:{unpdf:import.meta.resolve('unpdf')}});
const {default:app}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const base='https://campus.example',pub='p'.repeat(40),priv='s'.repeat(40);
const env={CAMPUS_MCP_ORIGIN:base,MUSE_PUBLIC_TOKEN:pub,MUSE_PRIVATE_TOKEN:priv,
  MUSE_ORIGIN:'https://client.example',MUSE_CALLBACK:'https://client.example/return',
  CAMPUS_ALLOW_PRIVATE:'true',MUSE_PERMISSIONS:'courses,homework,feedback,documents,downloads'};
function rpc(method,params={},token=pub,origin){
  const headers={'content-type':'application/json',authorization:'Bearer '+token};
  if(origin)headers.origin=origin;
  return new Request(base+'/mcp',{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
}
const call=(request,bindings=env)=>app.fetch(request,bindings,{waitUntil(){}});
const list=async(token,bindings)=> (await (await call(rpc('tools/list',{},token),bindings)).json()).result.tools;
test('Muse public credential stays public and private grant covers 28 tools',async()=>{
  assert.equal((await list(pub)).length,4);
  assert.equal((await list(priv)).length,28);
  assert.equal((await list(priv,{...env,CAMPUS_ALLOW_PRIVATE:'false'})).length,4);
  assert.equal((await list(priv,{...env,MUSE_PERMISSIONS:'courses,typo'})).length,4);
  assert.equal((await list(pub,{...env,MUSE_PRIVATE_TOKEN:pub})).length,4);
  assert.equal((await call(rpc('ping',{},'x'.repeat(40)),{...env,CAMPUS_MCP_TOKEN:'x'.repeat(40)})).status,401);
});
test('Muse exact origin, handshake and guidance',async()=>{
  for(const origin of ['https://gemini.google.com',env.MUSE_ORIGIN+'.invalid','null'])
    assert.equal((await call(rpc('ping',{},pub,origin))).status,403);
  const hello=await (await call(rpc('initialize',{protocolVersion:'2025-11-25'},priv,env.MUSE_ORIGIN))).json();
  assert.match(hello.result.instructions,/get_weekly_briefing/);
});
test('partial grants apply to discovery, calls and direct download',async()=>{
  const restricted={...env,MUSE_PERMISSIONS:'courses'};
  const names=(await list(priv,restricted)).map(t=>t.name);
  assert.ok(names.includes('list_courses')&&!names.includes('get_weekly_briefing'));
  for(const name of ['list_homework','download_homework_attachment','get_weekly_briefing']){
    const r=await call(rpc('tools/call',{name,arguments:{}},priv),restricted);
    assert.equal((await r.json()).error.code,-32602);
  }
  assert.equal((await call(new Request(base+'/mcp/attachment',{headers:{authorization:'Bearer '+priv}}),restricted)).status,404);
});
test('OAuth grant intersects current permissions',async()=>{
  const worker=createStandardWorker();
  const who={owner:true,private:true,client:'muse',grants:['homework']};
  for(const [permissions,count] of [['courses',4],['homework,courses',8]]){
    const r=await worker.fetch(rpc('tools/list'),{...env,CAMPUS_CLIENT:'muse',MUSE_PERMISSIONS:permissions},who);
    assert.equal((await r.json()).result.tools.length,count);
  }
});
test('JSON bridge uses identical public policy',async()=>{
  const headers={authorization:'Bearer '+pub,'content-type':'application/json'};
  const r=await call(new Request(base+'/api/tools',{headers}));
  assert.equal((await r.json()).tools.length,4);
  const response=await call(new Request(base+'/api/call',{headers,method:'POST',body:JSON.stringify({name:'list_courses'})}));
  assert.equal(response.status,400);
});
test('exact redirect pinning and code return',()=>{
  const u=env.MUSE_CALLBACK;
  assert.ok(museCallback(u,env)&&museCallback(u+'?code=a&state=b',env,true));
  for(const value of [u+'2',u+'?extra=1',u+'#abc',u.replace('https','http')])assert.ok(!museCallback(value,env));
});
test('real provider with in-memory KV: register, pair, exchange PKCE and discover',async()=>{
  const db=new Map();
  const kv={
    async get(k,o){const v=db.get(k)??null;return (o?.type??o)==='json'?JSON.parse(v):v},
    async put(k,v){db.set(k,v)},async delete(k){db.delete(k)},
    async list({prefix}){return {keys:[...db.keys()].filter(k=>k.startsWith(prefix)).map(name=>({name})),list_complete:true}}
  };
  const digest=async s=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));
  const pair='Z'.repeat(44),verifier='B'.repeat(48);
  const bindings={...env,MUSE_OAUTH_KV:kv,MUSE_PAIR_UNTIL:Math.floor(Date.now()/1000)+600,
    MUSE_PAIR_SHA256:(await digest(pair)).toString('hex'),MUSE_PERMISSIONS:'homework'};
  const run=(path,init)=>call(new Request(base+path,init),bindings);
  const register=uri=>run('/register',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({redirect_uris:[uri],token_endpoint_auth_method:'none',client_name:'Demo'})});
  assert.equal((await register(env.MUSE_CALLBACK+'2')).status,400);
  const {client_id}=await (await register(env.MUSE_CALLBACK)).json();
  assert.ok(client_id);
  const common={client_id,redirect_uri:env.MUSE_CALLBACK};
  const path='/authorize?'+new URLSearchParams({...common,response_type:'code',scope:'campus:read',
    state:'sample',code_challenge_method:'S256',code_challenge:(await digest(verifier)).toString('base64url')});
  assert.match(await (await run(path)).text(),/授权 Muse/);
  const form={method:'POST',headers:{origin:base,'content-type':'application/x-www-form-urlencoded'}};
  const html=await (await run(path,{...form,body:'code='+pair})).text();
  const href=html.match(/href="([^"]+)"/)?.[1];
  assert.ok(href,html);
  const code=new URL(href.replaceAll('&amp;','&')).searchParams.get('code');
  const response=await run('/token',{...form,body:new URLSearchParams({...common,grant_type:'authorization_code',code,code_verifier:verifier})});
  const token=await response.json();
  assert.ok(token.access_token,token.error_description);
  assert.equal((await list(token.access_token,{...bindings,MUSE_PERMISSIONS:env.MUSE_PERMISSIONS})).length,8);
});

test('public guidance stays unchanged with private tools enabled',async()=>{
  const hello=async options=>(await (await call(rpc('initialize',{protocolVersion:'2025-11-25'}),options)).json()).result.instructions;
  assert.equal(await hello(env),await hello({...env,CAMPUS_ALLOW_PRIVATE:'false'}));
});
test('JSON and MCP expose identical sets for each static credential',async()=>{
  for(const token of [pub,priv]){
    const headers={authorization:'Bearer '+token};
    const r=await call(new Request(base+'/api/tools',{headers}),{...env,MUSE_OAUTH_KV:{}});
    assert.deepEqual((await r.json()).tools,await list(token));
  }
});
