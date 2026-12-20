import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
const code='SyntheticTestOnly0123456789abcdef012345';
const hash=createHash('sha256').update(code).digest('hex');
const verifier='X'.repeat(43);
const challenge=createHash('sha256').update(verifier).digest('base64url');
const until=String(Math.floor(Date.now()/1000)+600);
const cases=[
  {id:'campus',bundle:'dist/production-worker.mjs',scope:'campus:read',kv:['DOMAIN_OAUTH','OAUTH_KV'],bindings:{CAMPUS_MCP_ORIGIN:'https://campus-connect-gemini-dev.3267597860.workers.dev',CAMPUS_ALLOW_PRIVATE:'true',CAMPUS_MCP_PAIR_SHA256:hash,CAMPUS_MCP_PAIR_UNTIL:until},db:false},
  {id:'everyinfra',bundle:'../everyinfra-connect/dist/production-worker.mjs',scope:'everyinfra:runtime',kv:['DOMAIN_OAUTH','OAUTH_KV'],bindings:{EXPECTED_ORIGIN:'https://everyinfra-gemini.3267597860.workers.dev',ENABLE_PAID:'true',EVERYINFRA_API_KEY:'SYNTHETIC_TEST_ONLY',PAIR_HASH:hash,PAIR_UNTIL:until},db:false}
];
if(process.env.WECHAT_BUNDLE)cases.push({id:'wechat',bundle:process.env.WECHAT_BUNDLE,scope:'wechat:read',kv:['UNIFIED_OAUTH_KV'],bindings:{MCP_API_TOKEN:'SYNTHETIC_TOKEN_0123456789abcdef',MCP_PAIR_SHA256:hash,MCP_PAIR_UNTIL:until,ENVIRONMENT:'test',CORS_ORIGINS:''},db:true});
for(const c of cases) {
  const origin='https://'+c.id+'.0701000.xyz';
  const callback='https://client.synthetic.example/callback';
  const mf=new Miniflare(convertV4MiniflareOptions({workers:[{name:c.id,modules:true,script:readFileSync(c.bundle,'utf8'),
    compatibilityDate:'2026-12-20',compatibilityFlags:['global_fetch_strictly_public'],kvNamespaces:c.kv,bindings:c.bindings,...(c.db?{d1Databases:['DB']}:{})}]}));
  const req=(p,options={})=>mf.dispatchFetch(origin+p,{redirect:'manual',...options});
  const post=(p,obj)=>req(p,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(obj)});
  try {
    assert.equal((await req('/healthz')).status,200);
    assert.equal((await req('/mcp')).status,401);
    const meta=await(await req('/.well-known/oauth-authorization-server')).json();
    assert.equal(meta.issuer,origin);assert.equal(meta.client_id_metadata_document_supported,true);
    const reg=await post('/register',{client_name:'Synthetic universal client',redirect_uris:[callback],grant_types:['authorization_code','refresh_token'],response_types:['code'],token_endpoint_auth_method:'none'});
    assert.equal(reg.status,201,await reg.clone().text());
    const {client_id}=await reg.json();
    const q=new URLSearchParams({client_id,redirect_uri:callback,response_type:'code',code_challenge:challenge,code_challenge_method:'S256',scope:c.scope+' offline_access',state:'fixture'});
    const get=await req('/authorize?'+q);
    assert.equal(get.status,200,await get.clone().text());
    const html=await get.text();
    const handle=html.match(/name="handle" value="([^"]+)"/)[1],cookie=get.headers.get('set-cookie').split(';')[0];
    const approved=await req('/authorize',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded',origin,cookie},body:new URLSearchParams({handle,code}).toString()});
    assert.equal(approved.status,303,await approved.clone().text());
    const tokenResult=await req('/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',client_id,code:new URL(approved.headers.get('location')).searchParams.get('code'),redirect_uri:callback,code_verifier:verifier}).toString()});
    assert.equal(tokenResult.status,200,await tokenResult.clone().text());
    const {access_token}=await tokenResult.json();
    const rpc=(method,params)=>req('/mcp',{method:'POST',headers:{authorization:'Bearer '+access_token,'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
    const init=await rpc('initialize',{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'synthetic',version:'1'}});
    assert.equal(init.status,200,await init.clone().text());
    assert.ok((await init.json()).result?.serverInfo);
    const list=await rpc('tools/list',{});
    assert.equal(list.status,200,await list.clone().text());const {result}=await list.json();
    assert.ok(Array.isArray(result?.tools)&&result.tools.length>0);
    assert.ok(!result.tools.some(t=>t.name==='open_homework_questions'));
    console.log(c.id+': synthetic OAuth authorization, initialize, and tools/list passed ('+result.tools.length+' tools)');
  } finally {await mf.dispose();}
}
