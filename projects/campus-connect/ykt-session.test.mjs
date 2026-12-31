import test from 'node:test';
import assert from 'node:assert/strict';
import {queryWithSession} from './ykt-session.mjs';
function fixture(){
  let value,version=0;
  return {YKT_USER_ID:'me',YKT_REFRESH:'private-refresh',YKT_TOKEN:'old',YKT_KEY:btoa('a'.repeat(32)),
    BUCKET:{
      async get(){ const bytes=value;return bytes?{etag:String(version),arrayBuffer:async()=>bytes.buffer}:null; },
      async put(path,bytes,{onlyIf}){
        if(onlyIf instanceof Headers ? version!==0 : onlyIf.etagMatches!==String(version))return null;
        assert.ok(!new TextDecoder().decode(bytes).includes('private'));
        value=bytes;
        return {etag:String(++version)};
      }
    }};
}
test('concurrent queries rotate once and reuse the encrypted session after reload',async()=>{
  const env=fixture();
  let calls=0;
  const refresh=async(url,options)=>{
    assert.equal(url,'https://mobile-ykt.ncwu.edu.cn/server/auth/updateToken');
    assert.equal(JSON.parse(options.body).refreshToken,calls?'private-new':'private-refresh');
    calls++;
    return Response.json({success:true,resultData:{accessToken:'private-'+calls,refreshToken:'private-new'}});
  };
  let valid='private-1';
  const run=()=>queryWithSession({...env},refresh,async token=>new Response(null,{status:token===valid?200:401}));
  for(const r of await Promise.all([run(),run()]))assert.equal(r.status,200);
  assert.equal((await run()).status,200);
  assert.equal(calls,1);
  valid='private-2';
  assert.equal((await run()).status,200);
  assert.equal(calls,2);
});
test('403 never renews and invalid refresh is rejected without leaking upstream errors',async()=>{
  const env=fixture();
  const refused=async()=>new Response('private',{status:403});
  assert.equal((await queryWithSession(env,refused,refused)).status,403);
  await assert.rejects(queryWithSession(env,refused,async()=>new Response(null,{status:401})),/重新绑定/);
});
test('retry stops on second 401',async()=>{
  let queries=0;
  const res=await queryWithSession(fixture(),async()=>Response.json({success:true,resultData:{accessToken:'private-retry'}}),async()=>{queries++;return new Response(null,{status:401})});
  assert.equal(res.status,401);
  assert.equal(queries,2);
});
