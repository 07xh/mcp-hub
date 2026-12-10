import {importSubtitles,maxSubtitleImportLength} from "./subtitle-import.mjs";
import {BiliError,runBili} from './bili.mjs';

const string = maxLength => ({type:'string',minLength:1,maxLength});
const integer = maximum => ({type:'integer',minimum:1,maximum});
const video = {video:string(500)};
const part = {...video,page:integer(10000)};
const subtitleSource = {type:'string',enum:['player','dm-view'],description:'显式选择字幕来源，默认使用播放器。'};
const subtitle = {...part,subtitle_source:subtitleSource,language:string(64),track_id:{...string(64),description:'字幕轨道列表返回的 track_id。'}};
const tools = [
  ['import_timestamped_subtitles','解析你提供的 SRT、WebVTT 或 BCC JSON 原文，保留时间戳，支持可选关键词筛选。',
    {subtitle_text:string(maxSubtitleImportLength),query:string(150),max_segments:integer(5000)},['subtitle_text']],
  ['get_video_info','读取 B 站公开视频标题、简介、UP 主、时长和公开统计。',video],
  ['get_video_pages','列出 B 站视频分 P、分集标题、cid 和时长。',video],
  ['get_video_subtitle_tracks','列出指定分 P 的公开字幕轨道。',{...part,subtitle_source:subtitleSource}],
  ['get_video_transcript','读取带起止时间的公开字幕，默认最多 1500 段。后续页使用 next_offset。',{...subtitle,max_segments:integer(5000),offset:{...integer(1000000),minimum:0}}],
  ['search_transcript','搜索字幕关键词并返回原始时间范围。',{...subtitle,query:string(150),max_results:integer(100)},['video','query']],
  ['get_video_storyboard','获取 B 站已有的关键帧拼图链接和时间索引。',part],
  ['get_video_danmaku','读取公开弹幕的一个分段。',{...part,segment_index:integer(10),max_items:integer(2000)}],
  ['get_video_comments','按游标读取公开评论。',{...video,video_page:integer(10000),page_size:integer(20),cursor_next:{...integer(2147483647),minimum:0}}],
  ['export_video_notes','将带时间戳的公开视频字幕整理为 Markdown。',subtitle],
].map(([name,description,properties,required=['video']])=>({name,description,
  inputSchema:{type:'object',properties,required,additionalProperties:false},
  annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:true}}));
const byName = new Map(tools.map(t=>[t.name,t]));
const headers = {'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
const rpcJson = data => Response.json(data,{headers});
const home = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>B站学习助手</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f5f7f9;color:#182837;font:1rem/1.65 system-ui,sans-serif}main{width:min(100% - 2rem,46rem);margin:clamp(2rem,8vw,6rem) auto}h1{font-size:clamp(2rem,7vw,3.75rem);letter-spacing:-.04em;line-height:1.12;margin-bottom:1rem}section{padding:1.3rem 1.6rem;background:white;border:1px solid #d1dae3;border-radius:1rem;margin:1.2rem 0}h2{font-size:1.25rem;margin:0}li{margin:.45rem 0}code{overflow-wrap:anywhere}p{color:#324b5e}
</style><main><h1>B站学习助手</h1><p>在 ChatGPT 中查看公开视频信息，把带时间戳的字幕整理成学习笔记。</p>
<section><h2>在聊天中使用</h2><ol><li>选择「B站学习助手」插件。</li><li>发送 B 站视频链接、BV 号或 av 号。指定分 P 可以在链接中保留 <code>?p=2</code>。</li><li>例如输入「提取这条视频 P2 的字幕，保留时间戳」。</li></ol></section>
<section><h2>支持的内容</h2><p>视频简介、分 P、公开字幕、字幕搜索、关键帧索引、弹幕、评论和 Markdown 字幕笔记。字幕是否可读取取决于 B 站对匿名请求返回的数据。</p></section>
</main></html>`;
function validate(args,schema) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return false;
  return schema.required.every(key=>Object.hasOwn(args,key)) && Object.entries(args).every(([key,val])=>{
    if (!Object.hasOwn(schema.properties,key)) return false;
    const field=schema.properties[key];
    if (field.enum) return field.enum.includes(val);
    return field.type==='string' ? typeof val==='string' && val.trim().length>0 && val.length<=field.maxLength :
      Number.isInteger(val) && val>=field.minimum && val<=field.maximum;
  });
}
export function createWorker(fetcher=fetch) {
  return {async fetch(request) {
    const path = new URL(request.url).pathname;
    const signedIn = Boolean(request.headers.get('oai-authenticated-user-id'));
    if (path==='/' && request.method==='GET') {
      if (!signedIn) return new Response('请登录 ChatGPT。',{status:401,headers});
      return new Response(home,{headers:{...headers,'content-type':'text/html; charset=utf-8',
        'content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"}});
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
        await runBili(tool.name,normalized,fetcher);
      let output=typeof data==='string' ? data : JSON.stringify(data);
      if (output.length>160000 && Array.isArray(data?.segments)) {
        while (output.length>160000 && data.segments.length>1) {
          data.segments.length=Math.ceil(data.segments.length/2);
          data.truncated=true;
          if (tool.name==='get_video_transcript') data.next_offset=data.offset+data.segments.length;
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
