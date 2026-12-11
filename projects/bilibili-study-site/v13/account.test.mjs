import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {createWorker} from './worker.mjs';

test('binds QR login and encrypted Bilibili account sessions to the Sites user',async t=>{
  const sql=new DatabaseSync(':memory:');
  t.after(()=>sql.close());
  sql.exec(await readFile(new URL('./drizzle/0000_bilibili_accounts.sql',import.meta.url),'utf8'));
  const env={BILIBILI_ACCOUNT_KEY:Buffer.alloc(32,7).toString('base64'),
    BILIBILI_DB:{prepare(statement){
      const stmt=sql.prepare(statement);
      return {bind(...args){
        return {async first(){return stmt.get(...args) ?? null;},
          async run(){return {meta:{changes:Number(stmt.run(...args).changes)}};}};
      }};
    }}};
  const qr='a'.repeat(32);
  const cookie='fixture-only-opaque-value';
  let blocked=false, qrRequests=0;
  const fetcher=async (value,init)=>{
    const url=new URL(value);
    switch(url.pathname){
      case '/x/passport-login/web/qrcode/generate':
        qrRequests++;
        assert.equal(init.headers.cookie,undefined);
        if (blocked) return new Response(null,{status:412});
        return Response.json({code:0,data:{qrcode_key:qr,url:`https://passport.bilibili.com/confirm?qrcode_key=${qr}`}});
      case '/x/passport-login/web/qrcode/poll':
        return Response.json({code:0,data:{code:0}},
          {headers:[['Set-Cookie',`SESSDATA=${cookie}; Path=/; Secure`],['Set-Cookie','DedeUserID=52; Path=/']]});
      case '/x/web-interface/nav':
        assert.equal(init.headers.cookie,'SESSDATA='+cookie);
        return Response.json({code:0,data:{isLogin:true,mid:52,uname:'示例用户'}});
      case '/x/v3/fav/folder/created/list-all':
        assert.equal(init.headers.referer,'https://space.bilibili.com/52/');
        return Response.json({code:0,data:{list:[{id:4,mid:52,title:'本人',media_count:1},{id:5,mid:99,title:'他人'}]}});
      case '/x/v3/fav/resource/list':
        assert.equal(url.searchParams.get('media_id'),'4');
        return Response.json({code:0,data:{info:{mid:52},medias:[{bvid:'BV1xx411c7mD',title:'收藏样本'}],has_more:true}});
      case '/x/space/like/video':
        assert.equal(url.searchParams.get('vmid'),'52');
        return Response.json({code:0,data:{list:[{bvid:'BV1xx411c7mD',title:'点赞样本'}]}});
      default:
        assert.fail('Unexpected account endpoint: '+url.pathname);
    }
  };
  const worker=createWorker(fetcher);
  const browser=async (path,method='GET',origin='https://private.test')=>worker.fetch(
    new Request('https://private.test'+path,{method,headers:{origin,'oai-authenticated-user-id':'browser-test'}}),env);
  const account=await browser('/account');
  assert.equal(account.status,200);
  assert.match(await account.text(),/action="\/account\/start"/);
  assert.equal((await browser('/account/start','POST','https://elsewhere.test')).status,403);
  const browserStart=await browser('/account/start','POST');
  assert.equal(browserStart.status,200);
  assert.match(await browserStart.text(),/src="\/account\/qr"/);
  assert.match(await (await browser('/account')).text(),/src="\/account\/qr"/);
  const call=async (identity,name,args={})=>{
    const response=await worker.fetch(new Request('https://private.test/mcp',{method:'POST',
      headers:{'oai-authenticated-user-id':identity},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})}),env);
    const {result,error}=await response.json();
    assert.equal(error,undefined);
    assert.doesNotMatch(JSON.stringify(result),new RegExp(cookie));
    return result.isError ? result.structuredContent : JSON.parse(result.content[0].text);
  };
  const start=await call('user-a','start_bilibili_qr_login');
  assert.equal(start.status,'qr_ready');
  assert.equal(start.qr_page_url,'https://private.test/account/qr');
  assert.equal((await call('user-b','poll_bilibili_qr_login')).status,'not_started');
  const qrFor=identity=>worker.fetch(new Request(start.qr_page_url,{headers:{'oai-authenticated-user-id':identity}}),env);
  assert.equal((await qrFor('user-b')).status,404);
  const image=await qrFor('user-a');
  assert.equal(image.status,200);
  assert.match(await image.text(),/^<svg/);
  assert.equal((await call('user-a','poll_bilibili_qr_login')).status,'authenticated');
  const before=qrRequests;
  blocked=true;
  assert.equal((await call('user-a','start_bilibili_qr_login')).status,'already_authenticated');
  assert.equal(qrRequests,before);
  const denied=await call('user-b','start_bilibili_qr_login');
  assert.equal(denied.status,'request_restricted');
  assert.equal(denied.http_status,412);
  assert.equal(denied.stage,'B 站二维码生成');
  assert.equal(qrRequests,before+1);
  assert.equal((await call('user-b','poll_bilibili_qr_login')).status,'not_started');
  assert.doesNotMatch(JSON.stringify(sql.prepare('SELECT * FROM bilibili_accounts').all()),new RegExp(cookie));
  assert.equal((await call('user-b','get_bilibili_account')).status,'auth_required');
  assert.deepEqual((await call('user-a','list_bilibili_favorite_folders')).folders.map(f=>f.media_id),[4]);
  assert.equal((await call('user-a','list_bilibili_favorite_videos',{media_id:5})).status,'folder_not_owned');
  const favorites=await call('user-a','list_bilibili_favorite_videos',{media_id:4,page:2});
  assert.equal(favorites.videos[0].title,'收藏样本');
  assert.equal(favorites.next_page,3);
  const likes=await call('user-a','list_bilibili_liked_videos');
  assert.equal(likes.videos[0].title,'点赞样本');
  assert.equal(likes.history_complete,false);
  assert.equal((await call('user-a','logout_bilibili_account')).status,'logged_out');
  assert.equal((await call('user-a','get_bilibili_account')).status,'auth_required');
});
