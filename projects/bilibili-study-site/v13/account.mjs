import qrcode from 'qrcode-generator';
import {BiliError} from './bili.mjs';

const passport='https://passport.bilibili.com';
const accountApi='https://api.bilibili.com';
const pendingMs=180000, sessionMs=8*3600000;
const encode=new TextEncoder(), decode=new TextDecoder();
const from64=value=>Uint8Array.from(atob(value),x=>x.charCodeAt(0));
const to64=value=>btoa(String.fromCharCode(...value));
const positive=value=>Number.isSafeInteger(value) && value>0;
const fail=(status,message)=>{throw new BiliError(message,status,'B 站账号');};

async function accountStore(env,identity) {
  if (!env?.BILIBILI_DB || typeof env.BILIBILI_ACCOUNT_KEY!=='string') {
    fail('account_storage_unavailable','B 站登录存储尚未配置。');
  }
  const db=env.BILIBILI_DB;
  let key;
  try {
    const bytes=from64(env.BILIBILI_ACCOUNT_KEY);
    if (bytes.length!==32) throw new Error('Invalid key length');
    key=await crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt']);
  }
  catch { fail('account_storage_unavailable','B 站登录存储密钥无效。'); }
  const owner=to64(new Uint8Array(await crypto.subtle.digest('SHA-256',encode.encode(identity))));
  const aad=encode.encode('bilibili-account-v1:'+owner);
  const remove=revision=>revision
    ? db.prepare('DELETE FROM bilibili_accounts WHERE owner=? AND revision=?').bind(owner,revision).run()
    : db.prepare('DELETE FROM bilibili_accounts WHERE owner=?').bind(owner).run();
  return {
    remove,
    async read() {
      const row=await db.prepare('SELECT revision,cipher,expires_at FROM bilibili_accounts WHERE owner=?').bind(owner).first();
      if (!row) return null;
      if (row.expires_at<=Date.now()) { await remove(row.revision); return null; }
      try {
        const bytes=from64(row.cipher);
        const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:aad},key,bytes.slice(12));
        return {...JSON.parse(decode.decode(clear)),revision:row.revision,expires:row.expires_at};
      } catch { fail('account_storage_unavailable','B 站登录状态无法解密。'); }
    },
    async save(current,value,expires) {
      const iv=crypto.getRandomValues(new Uint8Array(12));
      const sealed=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},key,encode.encode(JSON.stringify(value))));
      const cipher=to64(Uint8Array.from([...iv,...sealed]));
      const revision=crypto.randomUUID();
      const statement=current
        ? db.prepare('UPDATE bilibili_accounts SET revision=?,cipher=?,expires_at=? WHERE owner=? AND revision=?')
          .bind(revision,cipher,expires,owner,current.revision)
        : db.prepare('INSERT INTO bilibili_accounts (owner,revision,cipher,expires_at) VALUES (?,?,?,?) ON CONFLICT(owner) DO NOTHING')
          .bind(owner,revision,cipher,expires);
      return (await statement.run()).meta.changes===1 ? {revision,expires} : null;
    }
  };
}

async function accountRequest(fetcher,host,path,params={},cookie,referer='https://www.bilibili.com/') {
  const stage=({
    '/x/passport-login/web/qrcode/generate':'B 站二维码生成',
    '/x/passport-login/web/qrcode/poll':'B 站扫码确认',
    '/x/web-interface/nav':'B 站账号校验',
    '/x/space/like/video':'B 站点赞列表',
    '/x/v3/fav/folder/created/list-all':'B 站收藏夹列表',
    '/x/v3/fav/resource/list':'B 站收藏夹内容',
  })[path] ?? 'B 站账号';
  const url=new URL(path,host);
  url.search=new URLSearchParams(params);
  const headers={accept:'application/json','user-agent':'BilibiliStudyMCP/0.7',referer};
  if (cookie && host===accountApi) headers.cookie='SESSDATA='+cookie;
  let response;
  try { response=await fetcher(url.href,{headers,redirect:'manual',signal:AbortSignal.timeout(8000)}); }
  catch { throw new BiliError(stage+'连接失败或超时。','upstream_unavailable',stage); }
  if (!response.ok) {
    await response.body?.cancel().catch(()=>{});
    const status=({401:'access_denied',403:'access_denied',412:'request_restricted',429:'rate_limited'})[response.status] ??
      'account_upstream_error';
    throw new BiliError(`${stage}返回 HTTP ${response.status}。`,status,stage,response.status);
  }
  const reader=response.body?.getReader();
  if (!reader) fail('upstream_format_error','B 站账号接口返回空响应。');
  let raw='', size=0;
  const readerDecoder=new TextDecoder();
  try {
    for (;;) {
      const {value,done}=await reader.read();
      if (done) break;
      size+=value.length;
      if (size>1024*1024) fail('resource_limit','B 站账号响应过大。');
      raw+=readerDecoder.decode(value,{stream:true});
    }
    raw+=readerDecoder.decode();
  } finally { await reader.cancel().catch(()=>{}); }
  let result;
  try { result=JSON.parse(raw); }
  catch { fail('upstream_format_error','B 站账号响应格式无效。'); }
  if (result?.code===-101) fail('auth_expired','B 站登录已失效，请重新扫码。');
  if (result?.code!==0) fail('account_upstream_error',
    Number.isSafeInteger(result?.code) ? `B 站账号接口返回 API ${result.code}。` : 'B 站账号响应状态无效。');
  return {data:result.data,headers:response.headers};
}

function validQr(data) {
  const key=data?.qrcode_key;
  if (typeof key!=='string' || !/^[a-f0-9]{32}$/i.test(key) ||
      typeof data.url!=='string' || data.url.length>2048 || /\s/.test(data.url)) {
    fail('upstream_format_error','B 站二维码字段无效。');
  }
  let url;
  try { url=new URL(data.url); }
  catch { fail('upstream_format_error','B 站二维码地址无效。'); }
  if (url.origin!==passport || url.username || url.password || url.hash || url.searchParams.getAll('qrcode_key').length!==1 ||
      url.searchParams.get('qrcode_key')!==key) fail('upstream_format_error','B 站二维码地址校验失败。');
  return {key,url:url.href};
}

function accountCookies(headers) {
  const rows=headers.getSetCookie?.() ?? headers.getAll?.('Set-Cookie') ??
    (headers.get('set-cookie') ?? '').split(/,(?=\s*[^;,=\s]+=)/);
  const values=Object.fromEntries(rows.flatMap(row=>{
    const match=/^\s*(SESSDATA|DedeUserID)=([^;]*)/.exec(row);
    return match ? [[match[1],match[2]]] : [];
  }));
  if (!/^[!-~]{1,2048}$/.test(values.SESSDATA ?? '') || /[;,\\"]/.test(values.SESSDATA) ||
      !/^\d+$/.test(values.DedeUserID ?? '') || !positive(Number(values.DedeUserID))) {
    fail('upstream_format_error','扫码响应缺少有效的登录凭据。');
  }
  return {cookie:values.SESSDATA,mid:Number(values.DedeUserID)};
}

async function accountProfile(fetcher,credentials) {
  const {data}=await accountRequest(fetcher,accountApi,'/x/web-interface/nav',{},credentials.cookie);
  if (data?.isLogin!==true) fail('auth_expired','B 站登录已失效，请重新扫码。');
  if (data.mid!==credentials.mid || typeof data.uname!=='string') fail('account_mismatch','B 站登录账号校验失败。');
  return {mid:data.mid,uname:data.uname.slice(0,128)};
}

function accountVideos(rows,max) {
  if (!Array.isArray(rows) || rows.length>max) fail('upstream_format_error','B 站视频列表结构或数量异常。');
  return rows.flatMap(row=>{
    const bvid=row?.bvid ?? row?.bv_id;
    if (typeof bvid!=='string' || !/^BV[0-9A-Za-z]{10}$/.test(bvid)) return [];
    return [{bvid,aid:positive(row.id ?? row.aid) ? row.id ?? row.aid : null,
      title:typeof row.title==='string' ? row.title.slice(0,512) : '（无标题）',
      duration_seconds:Number.isFinite(row.duration) && row.duration>=0 ? row.duration : null}];
  });
}

export async function readAccountQr(env,identity) {
  const store=await accountStore(env,identity);
  const current=await store.read();
  if (current?.kind!=='pending') return null;
  const qr=qrcode(0,'M');
  qr.addData(current.url);
  qr.make();
  return qr.createSvgTag({cellSize:7,margin:28});
}

export async function runAccount(name,args,{env,identity,origin,fetcher}) {
  const store=await accountStore(env,identity);
  if (name==='logout_bilibili_account') { await store.remove(); return {status:'logged_out'}; }
  const current=await store.read();
  if (name==='start_bilibili_qr_login') {
    if (current?.kind==='session') return {status:'already_authenticated'};
    const {data}=await accountRequest(fetcher,passport,'/x/passport-login/web/qrcode/generate');
    const qr=validQr(data);
    if (!await store.save(current,{kind:'pending',...qr},Date.now()+pendingMs)) {
      fail('account_state_changed','登录状态已改变，请重新打开二维码。');
    }
    return {status:'qr_ready',qr_page_url:new URL('/account/qr',origin).href,
      expires_in_seconds:180,instruction:'打开二维码页面，用 B 站 App 扫码确认，再查询扫码状态。'};
  }
  if (name==='poll_bilibili_qr_login') {
    if (current?.kind==='session') return {status:'already_authenticated'};
    if (current?.kind!=='pending') return {status:'not_started'};
    const now=Date.now();
    const expires_in_seconds=Math.max(0,Math.ceil((current.expires-now)/1000));
    if (current.last_poll && now-current.last_poll<1500) return {status:'pending',expires_in_seconds};
    const polling=await store.save(current,{kind:'pending',key:current.key,url:current.url,last_poll:now},current.expires);
    if (!polling) fail('account_state_changed','登录状态已改变，请重新查询。');
    const {data,headers}=await accountRequest(fetcher,passport,'/x/passport-login/web/qrcode/poll',{qrcode_key:current.key});
    if (data?.code===86101 || data?.code===86090) return {status:'pending',expires_in_seconds,
      stage:data.code===86101 ? 'waiting_for_scan' : 'scanned_waiting_confirmation'};
    if (data?.code===86038) { await store.remove(polling.revision); return {status:'expired'}; }
    if (data?.code!==0) fail('account_upstream_error','B 站扫码状态异常。');
    try {
      const credentials=accountCookies(headers);
      const profile=await accountProfile(fetcher,credentials);
      if (Date.now()>=current.expires ||
          !await store.save(polling,{kind:'session',...credentials},Date.now()+sessionMs)) {
        fail('account_state_changed','二维码已过期或登录状态已改变。');
      }
      return {status:'authenticated',account:profile,expires_in_seconds:sessionMs/1000};
    } catch (error) {
      await store.remove(polling.revision);
      throw error;
    }
  }
  if (current?.kind!=='session') fail('auth_required','请先使用 B 站扫码登录。');
  try {
    const profile=await accountProfile(fetcher,current);
    if (name==='get_bilibili_account') return {status:'ok',...profile,
      expires_in_seconds:Math.max(0,Math.ceil((current.expires-Date.now())/1000))};
    const referer=`https://space.bilibili.com/${profile.mid}/`;
    const dataFor=async (path,query)=>(await accountRequest(fetcher,accountApi,path,query,current.cookie,referer)).data;
    if (name==='list_bilibili_liked_videos') {
      const data=await dataFor('/x/space/like/video',{vmid:profile.mid});
      const videos=accountVideos((Array.isArray(data) ? data : data?.list) ?? [],100);
      return {status:'ok',videos,returned_count:videos.length,history_complete:false};
    }
    const data=await dataFor('/x/v3/fav/folder/created/list-all',{up_mid:profile.mid,type:2});
    const rows=data?.list ?? [];
    if (!Array.isArray(rows) || rows.length>500) fail('upstream_format_error','B 站收藏夹列表结构或数量异常。');
    const folders=rows.flatMap(row=>row?.mid===profile.mid && positive(row.id) && typeof row.title==='string'
      ? [{media_id:row.id,title:row.title.slice(0,256),media_count:row.media_count ?? null,
        is_private:Boolean(row.attr&1)}] : []);
    if (name==='list_bilibili_favorite_folders') return {status:'ok',folders,folder_count:folders.length};
    const folder=folders.find(x=>x.media_id===args.media_id);
    if (!folder) fail('folder_not_owned','只能读取当前账号自己创建的收藏夹。');
    const page=args.page ?? 1, page_size=args.page_size ?? 20;
    const contents=await dataFor('/x/v3/fav/resource/list',{media_id:folder.media_id,pn:page,ps:page_size,
      order:args.order ?? 'mtime',platform:'web',...(args.keyword ? {keyword:args.keyword} : {})});
    if (contents?.info?.mid!=null && contents.info.mid!==profile.mid) fail('folder_not_owned','B 站返回的收藏夹归属不一致。');
    const videos=accountVideos(contents?.medias ?? [],20);
    const has_more=contents?.has_more===true;
    return {status:'ok',folder,page,page_size,videos,returned_count:videos.length,
      has_more,next_page:has_more ? page+1 : null};
  } catch (error) {
    if (['auth_expired','account_mismatch'].includes(error.status)) await store.remove(current.revision);
    throw error;
  }
}
