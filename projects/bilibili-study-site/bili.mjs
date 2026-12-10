// Adapted from bilibili-learning-mcp 0.1.0 (07xh, MIT). See LICENSE and NOTICE.md.
import {parseDanmaku} from './danmaku.mjs';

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
class BiliClient {
  #calls = 0;
  #last = 0;
  constructor(fetcher) { this.fetcher = fetcher; }
  async request(url, subtitle = false, verifyRedirect, referer) {
    const phase = subtitle ? '字幕正文' : ({
      '/x/web-interface/view':'视频信息与分 P',
      '/x/player/v2':'字幕轨道',
      '/x/v2/dm/view':'匿名原生字幕轨道',
      '/x/player/videoshot':'关键帧',
      '/x/v2/dm/web/seg.so':'弹幕',
      '/x/v2/reply/main':'评论',
    })[url.pathname] ?? '公开数据';
    for (let hop = 0; hop <= 2; hop++) {
      if (++this.#calls > 5) reject('单次查询已到请求上限。');
      const remaining = 500 - (Date.now() - this.#last);
      if (remaining > 0) await new Promise(resolve=>setTimeout(resolve,remaining));
      this.#last = Date.now();
      const remoteFetch = this.fetcher;
      let response;
      try {
        const subtitleJson = subtitle || url.pathname==='/x/v2/dm/view' || url.pathname==='/x/web-interface/view';
        const headers = subtitleJson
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
    const raw = await this.data('/x/web-interface/view',ref.params);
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
    const matchingPages = pages.filter(p=>p.page===ref.page);
    const page = matchingPages.length===1 ? matchingPages[0] : undefined;
    if (select && !page) reject('未找到所请求的分 P（P'+ref.page+'）。');
    return {video,pages,page};
  }
  async tracks(args) {
    const {video,page} = await this.resolve(args);
    const id = video.bvid ? {bvid:video.bvid} : {aid:video.aid};
    const dmView = args.subtitle_source==='dm-view';
    if (dmView && !video.aid) reject('视频缺少可核对的 aid。');
    const data = dmView ? await this.data('/x/v2/dm/view',{aid:video.aid,oid:page.cid,type:1},video.url) :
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
      if (dmView) {
        const match = /^\/bfs\/ai_subtitle\/prod\/(\d+)([a-f0-9]{32})$/i.exec(url.pathname);
        if (url.hostname!=='aisubtitle.hdslb.com' || match?.[1]!==String(video.aid)+page.cid) {
          hasUnavailableTracks = true;
          continue;
        }
      }
      const aiType = number(t.aiType ?? t.ai_type), aiStatus = number(t.aiStatus ?? t.ai_status);
      const id = typeof t.id_str==='string' && t.id_str || (Number.isSafeInteger(t.id) ? String(t.id) : null);
      const uploader = number(t.author?.mid)>0 && number(t.author?.mid)===number(video.uploader.mid) && aiType===0;
      entries.push({url,verifyRedirect:dmView ? next=>next.origin===url.origin && next.pathname===url.pathname : undefined,
        track:{id:t.id ?? id,track_id:id,language:clip(t.lan,64) ?? 'und',language_name:clip(t.lan_doc ?? t.lanDoc ?? t.lan,128) ?? 'Unknown',
        source_classification:aiType>0 || aiStatus>0 || /^ai-/.test(t.lan ?? '') ? 'ai' : uploader ? 'uploader' : 'unknown',ai_type:finite(aiType)?aiType:null,ai_status:finite(aiStatus)?aiStatus:null,
        ...(dmView ? {metadata_source:'dm-view',ownership:'aid_cid_verified'} : {})}});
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
export async function runBili(name,args,fetcher) {
  const client = new BiliClient(fetcher);
  if (name === 'get_video_info' || name === 'get_video_pages') {
    const {video,pages} = await client.resolve(args,false);
    return name === 'get_video_info' ? video : {video,pages};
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
  const payload = json((await client.request(selected.url,true,selected.verifyRedirect)).bytes);
  if (!Array.isArray(payload?.body)) reject('B 站字幕正文结构发生变化。');
  const segments = [];
  for (const s of payload.body) {
    const start=number(s?.from), end=number(s?.to), content=clip(s?.content,2000)?.trim();
    if (finite(start) && finite(end) && start>=0 && end>=start && end<=1e7 && content) {
      segments.push({start,end,text:content,location:Number.isInteger(s.location)?s.location:null,
        from:start,to:end,content:clip(s.content,2000)});
    }
  }
  if (name === 'search_transcript') {
    const query=args.query, needle=query.toLowerCase();
    const hits=segments.filter(s=>s.text.toLowerCase().includes(needle));
    const matches=hits.slice(0,args.max_results ?? 30);
    return {video,page,query,match_count:matches.length,matches,truncated:matches.length<hits.length};
  }
  if (name === 'export_video_notes') {
    const lines=['# '+(video.title ?? '字幕笔记'),'',video.url ?? '', '分 P：'+page.page+' · '+selected.track.language,'',
      '> 以下内容是按时间戳整理的原始字幕。',''];
    let size=0, count=0;
    for (const s of segments) {
      const line='- **['+timed(s.start)+'–'+timed(s.end)+']** '+s.text.replace(/\s+/g,' ');
      size+=line.length;
      if (size>100000 || count>=5000) break;
      lines.push(line); count++;
    }
    if (count<segments.length) lines.push('','（字幕已截断）');
    return lines.join('\n')+'\n';
  }
  const maximum = args.max_segments ?? 1500;
  const offset = args.offset ?? 0;
  const end = offset+maximum;
  return {video,page,tracks,selected_track:selected.track,segments:segments.slice(offset,end),segment_count:segments.length,
    offset,next_offset:end<segments.length ? end : null,truncated:end<segments.length,source:'bilibili-player-subtitle'};
}
