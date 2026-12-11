// Adapted from bilibili-learning-mcp 0.1.0 (07xh, MIT). See LICENSE and NOTICE.md.
import {parseDanmaku,parseSubtitleMetadata} from './danmaku.mjs';

const api = 'https://api.bilibili.com';
const videoHosts = new Set(['bilibili.com','www.bilibili.com','m.bilibili.com']);
const maxBytes = 2 * 1024 * 1024;
const redirects = new Set([301,302,303,307,308]);
export class BiliError extends Error {
  constructor(message, status, stage, http_status) {
    super(message);
    this.status = status;
    this.stage = stage;
    this.http_status = http_status;
  }
}
const reject = message => { throw new BiliError(message); };
const finite = val => typeof val === 'number' && Number.isFinite(val);
const number = val => typeof val === 'number' || typeof val === 'string' && val.trim() ? Number(val) : NaN;
const list = val => Array.isArray(val) ? val : [];
const clip = (val,limit=4000) => typeof val === 'string' ? val.slice(0,limit) : null;
export function videoRef(value, page) {
  let raw = value.trim(), query;
  if (raw.includes('://')) {
    let url;
    try { url = new URL(raw); } catch { reject('视频链接格式无效。'); }
    if (url.protocol !== 'https:' || url.port || url.username || url.password || !videoHosts.has(url.hostname)) reject('请提供 B 站标准 HTTPS 视频链接。');
    raw = url.pathname.match(/^\/video\/([^/]+)\/?$/)?.[1] ?? '';
    query = url.searchParams.get('p');
  }
  const selected = page ?? (query === null || query === undefined ? 1 : /^\d+$/.test(query) ? Number(query) : NaN);
  if (!Number.isSafeInteger(selected) || selected < 1 || selected > 10000) reject('分 P 必须为 1 至 10000 的整数。');
  if (/^bv[0-9a-z]{10}$/i.test(raw)) return {params:{bvid:'BV'+raw.slice(2)},page:selected};
  if (/^av[1-9]\d{0,19}$/i.test(raw)) return {params:{aid:raw.slice(2)},page:selected};
  reject('请输入 BV 号、av 号或 B 站标准视频链接。');
}
function allowedMediaUrl(value, base) {
  try {
    const raw = value.startsWith('//') ? 'https:'+value : value;
    const url = new URL(raw, base);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port &&
        /(?:^|\.)(?:bilibili\.com|hdslb\.com)$/.test(url.hostname)) return url;
  } catch {}
  reject('B 站返回的媒体链接不在允许范围内。');
}
function publicImage(value) {
  if (typeof value !== 'string' || !value.length) return null;
  try {
    const url = allowedMediaUrl(value);
    url.search = '';
    url.hash = '';
    return url.href;
  } catch { return null; }
}
async function readBounded(response) {
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    if (Number(response.headers.get('content-length')) > maxBytes) reject('B 站响应超过 2 MiB。');
    for (;;) {
      const result = await reader.read();
      if (result.done) break;
      size += result.value.byteLength;
      if (size > maxBytes) reject('B 站响应超过 2 MiB。');
      chunks.push(result.value);
    }
  } finally { await reader.cancel().catch(()=>{}); }
  const data = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { data.set(chunk,offset); offset += chunk.byteLength; }
  return data;
}
function json(bytes) {
  try { return JSON.parse(new TextDecoder().decode(bytes)); }
  catch { reject('B 站返回了无法解析的数据。'); }
}
function checkDanmakuResponse({bytes,type}) {
  const headerIsJson = /json/i.test(type);
  const decoder = new TextDecoder();
  const prefix = decoder.decode(bytes.subarray(0,256)).trimStart();
  if (/text\/html/i.test(type) || /^<(?:!doctype\b|!--|\/?[a-z][\w:-]*(?:\s|>|\/))/i.test(prefix)) {
    reject('B 站未返回弹幕数据。');
  }
  if (headerIsJson || prefix.startsWith('{')) {
    let payload;
    if (headerIsJson) payload = json(bytes);
    else {
      try { payload = JSON.parse(decoder.decode(bytes)); }
      catch { return; }
    }
    const code = payload?.code;
    reject(Number.isSafeInteger(code) ? 'B 站弹幕接口返回 API '+code+'。' : 'B 站未返回弹幕数据。');
  }
}
export function createBiliCache() {
  const limits={metadata:[32,60000],tracks:[24,20000],body:[8,90000]};
  const pools=Object.fromEntries(Object.keys(limits).map(kind=>[kind,{entries:new Map(),hits:0,misses:0}]));
  return {
    async get(kind,key,load) {
      const {entries}=pools[kind], [limit,ttl]=limits[kind];
      const now=Date.now();
      const saved=entries.get(key);
      if (saved && saved.expires>now) {
        pools[kind].hits++;
        entries.delete(key);
        entries.set(key,saved);
        return saved.value;
      }
      pools[kind].misses++;
      entries.delete(key);
      const value=await load();
      if (entries.size>=limit) entries.delete(entries.keys().next().value);
      entries.set(key,{value,expires:Date.now()+ttl});
      return value;
    },
    stats() {
      const now=Date.now();
      return Object.fromEntries(Object.entries(pools).map(([kind,{entries,hits,misses}])=>[kind,
        {size:[...entries.values()].filter(entry=>entry.expires>now).length,hits,misses}]));
    }
  };
}
class BiliClient {
  #calls = 0;
  #last = 0;
  #callLimit = 5;
  constructor(fetcher,cache) { this.fetcher = fetcher; this.cache=cache; }
  cached(kind,key,load) { return this.cache ? this.cache.get(kind,key,load) : load(); }
  async request(url, subtitle = false, verifyRedirect, referer) {
    const phase = subtitle ? '字幕正文' : ({
      '/x/web-interface/view':'视频信息与分 P',
      '/x/player/v2':'字幕轨道',
      '/x/v2/dm/view':'匿名原生字幕轨道',
      '/x/v2/subtitle/web/view':'Protobuf 字幕轨道',
      '/x/player/videoshot':'关键帧',
      '/x/v2/dm/web/seg.so':'弹幕',
      '/x/v2/reply/main':'评论',
    })[url.pathname] ?? (url.origin==='https://www.bilibili.com' ? '公开视频页' : '公开数据');
    for (let hop = 0; hop <= 2; hop++) {
      if (++this.#calls > this.#callLimit) reject('单次查询已到请求上限。');
      const remaining = 500 - (Date.now() - this.#last);
      if (remaining > 0) await new Promise(resolve=>setTimeout(resolve,remaining));
      this.#last = Date.now();
      const remoteFetch = this.fetcher;
      let response;
      try {
        const subtitleJson = subtitle || url.pathname==='/x/v2/dm/view' || url.pathname==='/x/web-interface/view';
        const headers = url.origin==='https://www.bilibili.com'
          ? {accept:'text/html','user-agent':'BilibiliStudyMCP/0.7'}
          : subtitleJson
          ? {accept:'application/json','user-agent':'BilibiliStudyMCP/0.7','accept-encoding':'identity'}
          : {accept:'application/json, application/octet-stream, */*',referer:'https://www.bilibili.com/'};
        if (referer && url.origin===api) {
          headers.referer=referer;
          headers.origin='https://www.bilibili.com';
        }
        response = await remoteFetch(url.href,{method:'GET',redirect:'manual',
          headers,
          signal:AbortSignal.timeout(8000)});
        if (redirects.has(response.status)) {
          await response.body?.cancel();
          if (!subtitle || hop === 2) reject('B 站返回了不受支持的重定向。');
          const next = response.headers.get('location');
          if (!next) reject('B 站字幕重定向缺少地址。');
          url = allowedMediaUrl(next,url);
          if (verifyRedirect && !verifyRedirect(url)) reject('B 站字幕跳转无法确认属于当前轨道。');
          continue;
        }
        if (!response.ok) {
          await response.body?.cancel();
          const category = {401:'access_denied',403:'access_denied',412:'anonymous_request_restricted',429:'rate_limited'}[response.status];
          if (category) {
            const reason = category === 'access_denied' ? 'B 站拒绝访问' : category === 'rate_limited' ? 'B 站限制请求频率' : 'B 站限制匿名读取';
            throw new BiliError(reason+'，阶段：'+phase+'（HTTP '+response.status+'）。',category,phase,response.status);
          }
          reject('B 站返回 HTTP '+response.status+'。');
        }
        return {bytes:await readBounded(response),type:response.headers.get('content-type') ?? ''};
      } catch (error) {
        if (error instanceof BiliError) throw error;
        reject('连接 B 站失败或请求超时。');
      }
    }
  }
  target(path, params) {
    const url = new URL(path,api);
    url.search = new URLSearchParams(params).toString();
    return url;
  }
  async data(path,params,referer) {
    const {bytes} = await this.request(this.target(path,params),false,undefined,referer);
    const payload = json(bytes);
    if (payload?.code !== 0 || !payload.data || typeof payload.data !== 'object' || Array.isArray(payload.data)) {
      reject(Number.isSafeInteger(payload?.code) && payload.code !== 0 ?
        'B 站拒绝或无法完成请求（API '+payload.code+'）。' : 'B 站返回的数据结构不符合预期。');
    }
    return payload.data;
  }
  async resolve(args, select = true) {
    const ref = videoRef(args.video,args.page ?? args.video_page);
    const source=args.metadata_source ?? (args.video.includes('://') ? 'video-page' : 'api');
    const {video,pages}=await this.cached('metadata',JSON.stringify([source,ref.params]),()=>this.videoMetadata(ref,source));
    const matchingPages = pages.filter(p=>p.page===ref.page);
    const page = matchingPages.length===1 ? matchingPages[0] : undefined;
    if (select && !page) reject('未找到所请求的分 P（P'+ref.page+'）。');
    return {video,pages,page};
  }
  async publicPageMetadata(ref) {
    const id=ref.params.bvid ?? 'av'+ref.params.aid;
    const url=new URL('/video/'+id+'/','https://www.bilibili.com');
    const {bytes}=await this.request(url);
    const html=new TextDecoder().decode(bytes);
    const state=html.match(/<script\b[^>]*>\s*window\.__INITIAL_STATE__\s*=\s*(\{[\s\S]*?)<\/script\s*>/i)?.[1];
    if (!state) throw new BiliError('公开播放页没有提供视频元数据。','page_metadata_unavailable','公开视频页');
    let end=0, depth=0, quoted=false, escaped=false;
    for (;end<state.length;end++) {
      const char=state[end];
      if (quoted) {
        if (escaped) escaped=false;
        else if (char==='\\') escaped=true;
        else if (char==='"') quoted=false;
      } else if (char==='"') quoted=true;
      else if (char==='{') depth++;
      else if (char==='}' && --depth===0) break;
    }
    let video;
    try { video=JSON.parse(state.slice(0,end+1)).videoData; } catch {}
    if (!video || !Array.isArray(video.pages)) {
      throw new BiliError('公开播放页缺少可校验的分 P 元数据。','page_metadata_unavailable','公开视频页');
    }
    return video;
  }
  async videoMetadata(ref,source) {
    const raw = source==='video-page' ? await this.publicPageMetadata(ref) :
      await this.data('/x/web-interface/view',ref.params);
    const bvid = /^BV[0-9a-z]{10}$/i.test(raw.bvid ?? '') ? raw.bvid : null;
    const aid = Number.isSafeInteger(raw.aid) && raw.aid>0 ? raw.aid : null;
    if ((ref.params.bvid && ref.params.bvid!==bvid) || (ref.params.aid && ref.params.aid!==String(aid))) {
      throw new BiliError('B 站返回的视频编号与请求不符。','video_identity_mismatch','视频信息与分 P');
    }
    const video = {bvid,aid,title:clip(raw.title,500),description:clip(raw.desc),duration_seconds:raw.duration ?? null,cover:publicImage(raw.pic),
      uploader:{mid:raw.owner?.mid ?? null,name:clip(raw.owner?.name,200)},
      statistics:{views:raw.stat?.view ?? null,danmaku:raw.stat?.danmaku ?? null,likes:raw.stat?.like ?? null},
      url:bvid ? 'https://www.bilibili.com/video/'+bvid+'/' : aid ? 'https://www.bilibili.com/video/av'+aid+'/' : null};
    const pages = list(raw.pages).filter(p=>Number.isSafeInteger(p?.page) && Number.isSafeInteger(p.cid) && p.cid>0)
      .map(p=>({page:p.page,part:clip(p.part,500),cid:p.cid,duration_seconds:p.duration ?? null,first_frame:publicImage(p.first_frame)}));
    return {video,pages};
  }
  async tracks(args) {
    const {video,page} = await this.resolve(args);
    const source=args.subtitle_source ?? 'auto';
    return this.cached('tracks',JSON.stringify([video.bvid,video.aid,page.cid,source]),async()=>{
      if (source==='player' || (source==='auto' && !video.aid)) return this.readTracks(video,page,'player');
      const native=await this.readTracks(video,page,source==='auto' ? 'dm-view' : source);
      if (source!=='auto' || native.status!=='no_subtitle_tracks') return native;
      this.#callLimit++;
      return this.readTracks(video,page,'player');
    });
  }
  async protobufTracks(video,page) {
    const params={oid:page.cid,pid:video.aid,type:1,context_ext:'{"video_type":1}',
      cur_production_type:0,playlist_switch:0};
    const {bytes,type}=await this.request(this.target('/x/v2/subtitle/web/view',params));
    if (/json/i.test(type) || bytes[0]===123) {
      const code=json(bytes)?.code;
      reject(Number.isSafeInteger(code) ? 'B 站字幕轨道接口返回 API '+code+'。' : 'B 站未返回 Protobuf 字幕轨道。');
    }
    try { return parseSubtitleMetadata(bytes); }
    catch { reject('B 站返回无法解析的 Protobuf 字幕轨道。'); }
  }
  async readTracks(video,page,source) {
    const id = video.bvid ? {bvid:video.bvid} : {aid:video.aid};
    const native=source!=='player';
    if (native && !video.aid) reject('视频缺少可核对的 aid。');
    const data = source==='protobuf' ? await this.protobufTracks(video,page) :
      source==='dm-view' ? await this.data('/x/v2/dm/view',{aid:video.aid,oid:page.cid,type:1},video.url) :
      await this.data('/x/player/v2',{...id,cid:page.cid});
    const subtitle = data.subtitle ?? {};
    const loginRequired = [subtitle.need_login_subtitle, data.need_login_subtitle].some(value =>
      value === true || value === 1 || value === '1');
    const entries = [];
    let hasUnavailableTracks = false;
    for (const t of list(subtitle.subtitles).slice(0,100)) {
      const raw = t?.subtitle_url || t?.subtitleUrl;
      if (typeof raw !== 'string' || !raw) { hasUnavailableTracks = true; continue; }
      let url;
      try { url = allowedMediaUrl(raw.replace(/^http:\/\//i,'https://')); }
      catch { hasUnavailableTracks = true; continue; }
      if (native) {
        const match = /^\/bfs\/ai_subtitle\/prod\/(\d+)([a-f0-9]{32})$/i.exec(url.pathname);
        if (url.hostname!=='aisubtitle.hdslb.com' || match?.[1]!==String(video.aid)+page.cid) {
          hasUnavailableTracks = true;
          continue;
        }
      }
      const aiType = number(t.aiType ?? t.ai_type), aiStatus = number(t.aiStatus ?? t.ai_status);
      const id = typeof t.id_str==='string' && t.id_str || (Number.isSafeInteger(t.id) ? String(t.id) : null);
      const uploader = number(t.author?.mid)>0 && number(t.author?.mid)===number(video.uploader.mid) && aiType===0;
      entries.push({url,verifyRedirect:native ? next=>next.origin===url.origin && next.pathname===url.pathname : undefined,
        track:{id:t.id ?? id,track_id:id,language:clip(t.lan,64) ?? 'und',language_name:clip(t.lan_doc ?? t.lanDoc ?? t.lan,128) ?? 'Unknown',
        source_classification:aiType>0 || aiStatus>0 || /^ai-/.test(t.lan ?? '') ? 'ai' : uploader ? 'uploader' : 'unknown',ai_type:finite(aiType)?aiType:null,ai_status:finite(aiStatus)?aiStatus:null,
        ...(native ? {metadata_source:source,ownership:'aid_cid_verified'} : {})}});
    }
    const status = entries.length ? 'ok' : loginRequired ? 'login_required' :
      hasUnavailableTracks ? 'subtitle_tracks_unavailable' :
      Array.isArray(subtitle.subtitles) ? 'no_subtitle_tracks' : 'subtitle_tracks_unknown';
    return {video,page,entries,status,loginRequired};
  }
}
function timed(seconds) {
  const ms = Math.round(seconds*1000);
  return [Math.floor(ms/3600000), Math.floor(ms/60000)%60, Math.floor(ms/1000)%60]
    .map(x=>String(x).padStart(2,'0')).join(':')+'.'+String(ms%1000).padStart(3,'0');
}
export async function runBili(name,args,fetcher,cache) {
  const client = new BiliClient(fetcher,cache);
  if (name === 'get_video_info' || name === 'get_video_pages') {
    const {video,pages} = await client.resolve(args,false);
    if (name==='get_video_info') return video;
    if (args.offset===undefined && args.limit===undefined) return {video,pages};
    const offset=args.offset ?? 0, end=offset+(args.limit ?? 100);
    return {video,pages:pages.slice(offset,end),total_pages:pages.length,next_offset:end<pages.length ? end : null};
  }
  if (name === 'get_video_storyboard' || name === 'get_video_danmaku' || name === 'get_video_comments') {
    const {video,page} = await client.resolve(args);
    if (name === 'get_video_storyboard') {
      const data = await client.data('/x/player/videoshot',{...(video.bvid?{bvid:video.bvid}:{aid:video.aid}),cid:page.cid});
      return {video,page:page.page,cid:page.cid,interval_seconds:data.interval ?? null,
        image_grid:{columns:data.img_x ?? null,rows:data.img_y ?? null,cell_width:data.img_x_len ?? null,cell_height:data.img_y_len ?? null},
        timestamps_seconds:list(data.index).filter(finite).slice(0,8000),contact_sheet_urls:list(data.image).slice(0,100).map(publicImage).filter(Boolean)};
    }
    if (name === 'get_video_danmaku') {
      const segment_index=args.segment_index ?? 1;
      const result=await client.request(client.target('/x/v2/dm/web/seg.so',{type:1,oid:page.cid,segment_index}));
      checkDanmakuResponse(result);
      return {video,page:page.page,cid:page.cid,segment_index,...parseDanmaku(result.bytes,args.max_items ?? 500)};
    }
    const ps=args.page_size ?? 20;
    const data=await client.data('/x/v2/reply/main',{oid:video.aid,type:1,ps,next:args.cursor_next ?? 0});
    const cursor=data.cursor ?? {};
    return {video,comments:list(data.replies).slice(0,ps).filter(x=>x && typeof x==='object').map(x=>({
      rpid:x.rpid_str ?? x.rpid ?? null,user:clip(x.member?.uname,120),text:clip(x.content?.message,1600),
      like:x.like ?? null,ctime:x.ctime ?? null,replies:x.rcount ?? 0})),
      has_more:cursor.is_end===false,cursor:{next:cursor.next ?? null,is_end:cursor.is_end ?? null}};
  }
  const {video,page,entries,status,loginRequired} = await client.tracks(args);
  const tracks = entries.map(x=>x.track);
  const messages = {
    login_required:'B 站播放器明确要求登录才能读取字幕。',
    subtitle_tracks_unavailable:'B 站返回了字幕轨道条目，但未提供可读取的字幕地址。',
    no_subtitle_tracks:'B 站播放器返回了空字幕轨道列表。',
    subtitle_tracks_unknown:'B 站播放器未报告字幕轨道列表，字幕可用性未知。',
  };
  if (name === 'get_video_subtitle_tracks') return {page,tracks,status,need_login_subtitle:loginRequired || null,
    message:messages[status],note:'依据 B 站提供的 AI 和作者信息分类。'};
  const selected = entries.find(x=>(!args.language || x.track.language===args.language) &&
    (!args.track_id || x.track.track_id===args.track_id));
  if (entries.length && !selected) reject('未找到指定语言或轨道 ID 的字幕。可用语言：'+tracks.map(x=>x.language).join('、'));
  if (!selected) {
    const message=messages[status];
    if (name==='export_video_notes') return '# 字幕笔记\n\n'+message+'\n';
    return name==='search_transcript' ? {video,page,query:args.query,matches:[],match_count:0,status,message} :
      {video,page,tracks,selected_track:null,segments:[],segment_count:0,status,message};
  }
  const bodyKey=JSON.stringify([selected.url.href,Boolean(selected.verifyRedirect)]);
  const payload = await client.cached('body',bodyKey,async()=>{
    const parsed=json((await client.request(selected.url,true,selected.verifyRedirect)).bytes);
    if (!Array.isArray(parsed?.body)) reject('B 站字幕正文结构发生变化。');
    return parsed;
  });
  const segments = [];
  const startSeconds=args.start_seconds ?? 0, endSeconds=args.end_seconds ?? Infinity;
  if (endSeconds<startSeconds) reject('结束时间必须大于或等于开始时间。');
  for (const s of payload.body) {
    const start=number(s?.from), end=number(s?.to), content=clip(s?.content,2000)?.trim();
    if (finite(start) && finite(end) && start>=0 && end>=start && end<=1e7 && content &&
        end>=startSeconds && start<=endSeconds) {
      segments.push({start,end,text:content,location:Number.isInteger(s.location)?s.location:null,
        from:start,to:end,content:clip(s.content,2000)});
    }
  }
  if (name === 'search_transcript') {
    const query=args.query, needle=query.toLowerCase();
    const context=args.context ?? 0;
    const hits=segments.flatMap((s,i)=>s.text.toLowerCase().includes(needle)
      ? [context ? {...s,context_before:segments.slice(Math.max(0,i-context),i),context_after:segments.slice(i+1,i+1+context)} : s] : []);
    const matches=hits.slice(0,args.max_results ?? 30);
    return {video,page,query,match_count:matches.length,matches,truncated:matches.length<hits.length};
  }
  if (name === 'export_video_notes') {
    const lines=['# '+(video.title ?? '字幕笔记'),'',video.url ?? '', '分 P：'+page.page+' · '+selected.track.language,'',
      '> 以下内容是按时间戳整理的原始字幕。',''];
    let size=0, count=0;
    const offset=args.offset ?? 0;
    for (const s of segments.slice(offset,offset+(args.max_segments ?? 5000))) {
      const line='- **['+timed(s.start)+'–'+timed(s.end)+']** '+s.text.replace(/\s+/g,' ');
      size+=line.length;
      if (size>100000 || count>=5000) break;
      lines.push(line); count++;
    }
    if (offset+count<segments.length) lines.push('',`（后续页 offset=${offset+count}）`);
    return lines.join('\n')+'\n';
  }
  const maximum = args.max_segments ?? 1500;
  const offset = args.offset ?? 0;
  const end = offset+maximum;
  if (name==='export_video_subtitles') {
    const format=args.output_format ?? 'srt';
    const vtt=format==='vtt';
    const stamp=value=>vtt ? timed(value) : timed(value).replace('.',',');
    const lines=vtt ? ['WEBVTT',''] : [];
    let size=vtt ? 8 : 0, count=0;
    for (const cue of segments.slice(offset,end)) {
      const block=[...(vtt?[]:[String(offset+count+1)]),`${stamp(cue.start)} --> ${stamp(cue.end)}`,
        cue.text.replace(/\s+/g,' ').replaceAll('-->', '→'),''].join('\n');
      if (size+block.length>65000) break;
      lines.push(block);
      size+=block.length+1;
      count++;
    }
    const next=offset+count;
    return {video,page,format,content:lines.join('\n')+'\n',segment_count:segments.length,offset,
      next_offset:next<segments.length ? next : null,truncated:next<segments.length};
  }
  return {video,page,tracks,selected_track:selected.track,segments:segments.slice(offset,end),segment_count:segments.length,
    offset,next_offset:end<segments.length ? end : null,truncated:end<segments.length,source:'bilibili-player-subtitle'};
}
