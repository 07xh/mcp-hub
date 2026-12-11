import {BiliError} from './bili.mjs';

export const maxSubtitleImportLength = 120000;
const time = /^(?:(\d{1,6}):)?([0-5]?\d):([0-5]\d)[.,](\d{3})$/;
function subtitleSeconds(value) {
  const m = value.match(time);
  return m ? (Number(m[1] ?? 0)*3600000 + Number(m[2])*60000 + Number(m[3])*1000 + Number(m[4]))/1000 : NaN;
}

function readBccCues(source) {
  let payload;
  try { payload=JSON.parse(source); }
  catch { throw new BiliError('BCC 字幕 JSON 格式无效。'); }
  if (!Array.isArray(payload?.body)) throw new BiliError('BCC 字幕必须包含 body 数组。');
  return payload.body.map(cue=>({
    start:cue?.from,end:cue?.to,text:typeof cue?.content==='string' ? cue.content.trim() : ''
  }));
}

function readTextCues(source,format) {
  const cues=[];
  for (const block of source.split(/\n[ \t]*\n/)) {
    if (format==='vtt' && /^(?:WEBVTT|NOTE|STYLE|REGION)(?:[ \t]|\n|$)/.test(block)) continue;
    const lines=block.split('\n');
    const line=lines[0].includes('-->') ? 0 : 1;
    const m=lines[line]?.match(/^\s*(\S+)\s+-->\s+(\S+)(?:[ \t]+.*)?$/);
    const start=m ? subtitleSeconds(m[1]) : NaN, end=m ? subtitleSeconds(m[2]) : NaN;
    const text=lines.slice(line+1).join('\n').trim();
    cues.push({start,end,text});
  }
  return cues;
}

export function importSubtitles({subtitle_text,query,offset=0,max_segments=1500,input_format}) {
  if (typeof subtitle_text !== 'string' || subtitle_text.length>maxSubtitleImportLength) throw new BiliError('字幕文本超出大小限制。');
  const normalized=subtitle_text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
  const format=normalized.startsWith('{') ? 'bcc' : /^WEBVTT(?:[ \t]|\n|$)/.test(normalized) ? 'vtt' : 'srt';
  if (input_format && input_format!==format) throw new BiliError('字幕内容与指定的格式不符。');
  const rawCues=format==='bcc' ? readBccCues(normalized) : readTextCues(normalized,format);
  const cues=rawCues.filter(({start,end,text})=>Number.isFinite(start) && Number.isFinite(end) &&
    start>=0 && end>=start && text);
  if (!cues.length) throw new BiliError('未识别到有效的 SRT、WebVTT 或 BCC 字幕段。');
  const keyword=query?.toLowerCase();
  const matches=keyword ? cues.filter(c=>c.text.toLowerCase().includes(keyword)) : cues;
  const segments=matches.slice(offset,offset+max_segments);
  const end=offset+segments.length;
  return {source:'user_supplied_subtitles',format,status:'ok',segment_count:cues.length,segments,offset,
    next_offset:end<matches.length ? end : null,skipped_cues:rawCues.length-cues.length,truncated:end<matches.length};
}
