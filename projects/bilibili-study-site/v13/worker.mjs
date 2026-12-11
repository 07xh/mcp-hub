import {importSubtitles,maxSubtitleImportLength} from "./subtitle-import.mjs";
import {BiliError,createBiliCache,runBili} from './bili.mjs';
import {readAccountQr,runAccount} from './account.mjs';

const string = maxLength => ({type:'string',minLength:1,maxLength});
const integer = maximum => ({type:'integer',minimum:1,maximum});
const offset = {...integer(1000000),minimum:0};
const seconds = {type:'number',minimum:0,maximum:1e7};
const ranges = {start_seconds:seconds,end_seconds:seconds};
const formats = {type:'string',enum:['srt','vtt']};
const video = {video:string(500),metadata_source:{type:'string',enum:['api','video-page'],
  description:'使用公开 API 或公开播放页读取视频元数据，默认按输入选择，播放页链接使用公开播放页，视频编号使用 API。'}};
const part = {...video,page:integer(10000)};
const subtitleSource = {type:'string',enum:['auto','player','dm-view','protobuf'],description:'默认优先尝试匿名 dm-view；明确无轨道时再查播放器。'};
const subtitle = {...part,subtitle_source:subtitleSource,language:string(64),track_id:{...string(64),description:'字幕轨道列表返回的 track_id。'}};
const accountMutations=new Set(['start_bilibili_qr_login','poll_bilibili_qr_login','logout_bilibili_account']);
const accountTools=[
  ['start_bilibili_qr_login','为尚未登录的用户生成二维码。切换账号时请先退出当前会话。',{},[]],
  ['poll_bilibili_qr_login','查询你主动发起的扫码状态。扫码确认后建立当前用户的只读会话。',{},[]],
  ['get_bilibili_account','确认当前 B 站登录账号。',{},[]],
  ['logout_bilibili_account','清除当前用户在本站点的 B 站会话。',{},[]],
  ['list_bilibili_favorite_folders','列出当前 B 站账号创建的收藏夹。',{},[]],
  ['list_bilibili_favorite_videos','分页读取当前账号自己创建的收藏夹。',{
    media_id:integer(Number.MAX_SAFE_INTEGER),page:integer(100000),page_size:integer(20),keyword:string(64),
    order:{type:'string',enum:['mtime','view','pubtime']}
  },['media_id']],
  ['list_bilibili_liked_videos','读取当前 B 站账号的最近点赞。',{},[]],
];
const accountNames=new Set(accountTools.map(([name])=>name));
const tools = [
  ['import_timestamped_subtitles','解析你提供的 SRT、WebVTT 或 BCC JSON 原文，保留时间戳，支持可选关键词筛选。',
    {subtitle_text:string(maxSubtitleImportLength),query:string(150),offset,max_segments:integer(5000),
      input_format:{type:'string',enum:['srt','vtt','bcc']}},['subtitle_text']],
  ['import_native_subtitle_json','分页导入你提供的 B 站 BCC JSON 字幕。',{subtitle_json:string(maxSubtitleImportLength),
    query:string(150),offset,max_segments:integer(5000)},['subtitle_json']],
  ['get_subtitle_cache_status','查看当前 Worker 的匿名公开字幕缓存统计。',{},[]],
  ['get_video_info','读取 B 站公开视频标题、简介、UP 主、时长和公开统计。',video],
  ['get_video_pages','列出 B 站视频分 P、分集标题、cid 和时长。',{...video,offset,limit:integer(300)}],
  ['get_video_subtitle_tracks','列出指定分 P 的公开字幕轨道。',{...part,subtitle_source:subtitleSource}],
  ['get_video_transcript','读取带起止时间的公开字幕，默认最多 1500 段。后续页使用 next_offset。',{...subtitle,...ranges,max_segments:integer(5000),offset}],
  ['search_transcript','搜索字幕关键词，可返回命中附近的字幕。',{...subtitle,query:string(150),max_results:integer(100),
    context:{...integer(5),minimum:0}},['video','query']],
  ['get_video_storyboard','获取 B 站已有的关键帧拼图链接和时间索引。',part],
  ['get_video_danmaku','读取公开弹幕的一个分段。',{...part,segment_index:integer(10),max_items:integer(2000)}],
  ['get_video_comments','按游标读取公开评论。',{...video,video_page:integer(10000),page_size:integer(20),cursor_next:{...integer(2147483647),minimum:0}}],
  ['export_video_notes','将带时间戳的公开视频字幕分页整理为 Markdown。',{...subtitle,offset,max_segments:integer(5000)}],
  ['export_video_subtitles','将公开字幕分页导出为 SRT 或 WebVTT。',{...subtitle,...ranges,offset,max_segments:integer(5000),output_format:formats}],
  ...accountTools
].map(([name,description,properties,required=['video']])=>({name,description,
  inputSchema:{type:'object',properties,required,additionalProperties:false},
  annotations:{readOnlyHint:!accountMutations.has(name),destructiveHint:false,
    idempotentHint:!accountMutations.has(name) || name==='logout_bilibili_account',openWorldHint:true}}));
const byName = new Map(tools.map(t=>[t.name,t]));
const headers = {'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
const rpcJson = data => Response.json(data,{headers});
const home = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>B站学习助手</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f5f7f9;color:#182837;font:1rem/1.65 system-ui,sans-serif}main{width:min(100% - 2rem,46rem);margin:clamp(2rem,8vw,6rem) auto}h1{font-size:clamp(2rem,7vw,3.75rem);letter-spacing:-.04em;line-height:1.12;margin-bottom:1rem}section{padding:1.3rem 1.6rem;background:white;border:1px solid #d1dae3;border-radius:1rem;margin:1.2rem 0}h2{font-size:1.25rem;margin:0}li{margin:.45rem 0}code{overflow-wrap:anywhere}p{color:#324b5e}
</style><main><h1>B站学习助手</h1><p>在 ChatGPT 中查看公开视频信息，把带时间戳的字幕整理成学习笔记。</p>
<section><h2>在聊天中使用</h2><ol><li>选择「B站学习助手」插件。</li><li>发送 B 站视频链接、BV 号或 av 号。指定分 P 可以在链接中保留 <code>?p=2</code>。</li><li>例如输入「提取这条视频 P2 的字幕，保留时间戳」。</li></ol></section>
<section><h2>支持的内容</h2><p>视频简介、分 P、公开字幕、字幕搜索、关键帧索引、弹幕、评论和 Markdown 字幕笔记。字幕是否可读取取决于 B 站对匿名请求返回的数据。</p></section>
<section><h2>账号只读</h2><p><a href="/account">B 站扫码登录</a>，用于查看本人的收藏夹和最近点赞。</p></section>
</main></html>`;
const accountPageHeaders={...headers,'content-type':'text/html; charset=utf-8',
  'content-security-policy':"default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"};
const accountStatusText={
  qr_ready:'请在三分钟内用 B 站 App 扫码确认，然后点击「检查登录状态」。',
  pending:'等待扫码或手机确认。完成后再次点击「检查登录状态」。',
  expired:'二维码已过期，请重新生成。',
  not_started:'请先生成二维码。',
  authenticated:'B 站登录成功。现在可以使用收藏夹和最近点赞查询。',
  already_authenticated:'B 站账号已登录。',
};
function renderAccountPage(state,notice,status=200) {
  const escaped=(notice ?? accountStatusText[state] ?? '使用 B 站 App 扫码确认。').replace(/[&<>]/g,
    c=>({'&':'&amp;','<':'&lt;','>':'&gt;'})[c]);
  const qr=state==='qr_ready'||state==='pending' ?
    '<img width="240" src="/account/qr" alt="B 站扫码登录二维码"><form method="post" action="/account/status"><button>检查登录状态</button></form>' : '';
  return new Response(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>B 站扫码登录</title><style>body{margin:0;background:#f5f7f9;color:#182837;font:1rem/1.6 system-ui,sans-serif}main{max-width:32rem;margin:8vh auto;padding:1.5rem;background:white;border:1px solid #d1dae3;border-radius:1rem}img{display:block;max-width:100%;height:auto;margin:1rem 0}form{margin:1rem 0}button{font:inherit;padding:.5rem .9rem;cursor:pointer}</style>
<main><a href="/">返回 B站学习助手</a><h1>B 站扫码登录</h1><p role="status">${escaped}</p>${qr}<form method="post" action="/account/start"><button>生成二维码</button></form></main></html>`,
    {status,headers:accountPageHeaders});
}
function validate(args,schema) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return false;
  return schema.required.every(key=>Object.hasOwn(args,key)) && Object.entries(args).every(([key,val])=>{
    if (!Object.hasOwn(schema.properties,key)) return false;
    const field=schema.properties[key];
    if (field.enum) return field.enum.includes(val);
    return field.type==='string' ? typeof val==='string' && val.trim().length>0 && val.length<=field.maxLength :
      (field.type==='number' ? Number.isFinite(val) : Number.isInteger(val)) && val>=field.minimum && val<=field.maximum;
  });
}
export function createWorker(fetcher=fetch) {
  const cache=createBiliCache();
  return {async fetch(request,env) {
    const {pathname:path,origin}=new URL(request.url);
    const identity=request.headers.get('oai-authenticated-user-id');
    const signedIn=Boolean(identity);
    if (path==='/' && request.method==='GET') {
      if (!signedIn) return new Response('请登录 ChatGPT。',{status:401,headers});
      return new Response(home,{headers:{...headers,'content-type':'text/html; charset=utf-8',
        'content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"}});
    }
    if (path==='/account/qr' && request.method==='GET') {
      if (!signedIn) return new Response('请登录 ChatGPT。',{status:401,headers});
      try {
        const qr=await readAccountQr(env,identity);
        return qr ? new Response(qr,{headers:{...headers,'content-type':'image/svg+xml; charset=utf-8',
          'content-security-policy':"default-src 'none'; sandbox"}}) :
          new Response('二维码尚未创建或已过期。',{status:404,headers});
      } catch { return new Response('B 站二维码暂时无法读取。',{status:503,headers}); }
    }
    if (path==='/account' || path==='/account/start' || path==='/account/status') {
      if (!signedIn) return new Response('请登录 ChatGPT。',{status:401,headers});
      if (path==='/account' && request.method==='GET') {
        try { return renderAccountPage(await readAccountQr(env,identity) ? 'qr_ready' : null); }
        catch { return renderAccountPage(null,'B 站扫码服务暂时不可用。',503); }
      }
      if (path==='/account' || request.method!=='POST') return new Response(null,{status:405,headers});
      if (request.headers.get('origin')!==origin) return new Response('请从私有站点打开登录页面。',{status:403,headers});
      const operation=path==='/account/start' ? 'start_bilibili_qr_login' : 'poll_bilibili_qr_login';
      try {
        const result=await runAccount(operation,{},{env,identity,origin,fetcher});
        return renderAccountPage(result.status);
      } catch (error) {
        return renderAccountPage(null,error instanceof BiliError ? error.message : 'B 站扫码暂时不可用。',503);
      }
    }
    if (path!=='/mcp') return new Response(null,{status:404,headers});
    if (request.method!=='POST') return new Response(null,{status:405,headers:{...headers,allow:'POST'}});
    const error = (id,code,message) => rpcJson({jsonrpc:'2.0',id,error:{code,message}});
    let rpc;
    try {
      const body=await request.text();
      if (body.length>310000) return error(null,-32600,'请求过大。');
      rpc=JSON.parse(body);
    } catch { return error(null,-32700,'JSON 无效。'); }
    if (rpc?.jsonrpc!=='2.0' || typeof rpc.method!=='string') return error(null,-32600,'请求格式无效。');
    const id=rpc.id ?? null;
    const result = value => rpcJson({jsonrpc:'2.0',id,result:value});
    if (rpc.method==='server/discover') return result({supportedVersions:['2026-07-28'],capabilities:{tools:{}},
      instructions:'读取 B 站公开视频。提供 BV、av 或标准链接；保留字幕时间戳。'});
    if (rpc.method==='tools/list') return result({tools});
    if (rpc.method==='ping') return result({});
    if (rpc.method!=='tools/call') return error(id,-32601,'方法不存在。');
    if (!signedIn) return error(id,-32003,'请先登录私有站点。');
    const params=rpc.params ?? {}, tool=byName.get(params.name), args=params.arguments ?? {};
    if (!tool || !validate(args,tool.inputSchema)) return error(id,-32602,'工具或参数无效。');
    const normalized=Object.fromEntries(Object.entries(args).map(([k,v])=>[k,typeof v==='string'?v.trim():v]));
    try {
      const data=tool.name==='import_timestamped_subtitles' ? importSubtitles(normalized) :
        tool.name==='import_native_subtitle_json' ? importSubtitles({...normalized,subtitle_text:normalized.subtitle_json,input_format:'bcc'}) :
        tool.name==='get_subtitle_cache_status' ? {status:'ok',...cache.stats()} :
        accountNames.has(tool.name) ? await runAccount(tool.name,normalized,{env,identity,origin,fetcher}) :
        await runBili(tool.name,normalized,fetcher,cache);
      let output=typeof data==='string' ? data : JSON.stringify(data);
      if (output.length>160000 && Array.isArray(data?.segments)) {
        while (output.length>160000 && data.segments.length>1) {
          data.segments.length=Math.ceil(data.segments.length/2);
          data.truncated=true;
          if (Number.isSafeInteger(data.offset)) data.next_offset=data.offset+data.segments.length;
          output=JSON.stringify(data);
        }
      }
      if (output.length>160000 && Array.isArray(data?.items)) {
        while (output.length>160000 && data.items.length>1) {
          data.items.length=Math.ceil(data.items.length/2);
          data.truncated=true;
          output=JSON.stringify(data);
        }
      }
      if (output.length>160000) throw new BiliError('结果过大，请缩小查询范围。');
      return result({content:[{type:'text',text:output}]});
    } catch (cause) {
      return result({isError:true,
        ...(cause instanceof BiliError && cause.status ? {structuredContent:{status:cause.status,stage:cause.stage,http_status:cause.http_status}} : {}),
        content:[{type:'text',text:cause instanceof BiliError ? cause.message : 'B 站查询暂时无法完成。'}]});
    }
  }};
}
export default createWorker();
