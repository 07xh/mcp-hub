function parseVideoTarget(input, page) {
  if (typeof input !== "string" || !input.trim()) throw Error("VIDEO_REQUIRED");
  let id=input.trim(), urlPage;
  if (!/^(?:BV[0-9A-Za-z]{10}|av[1-9][0-9]{0,18})$/.test(id)) {
    const m=id.match(/^https:\/\/(?:www\.|m\.)?bilibili\.com\/video\/(BV[0-9A-Za-z]{10}|av[1-9][0-9]{0,18})\/?(?:\?([^#\s]*))?(?:#[^\s]*)?$/);
    if (!m) throw Error("INVALID_VIDEO_URL");
    id=m[1];
    const parts=(m[2]||"").split("&").filter(s=>s.split("=")[0]==="p");
    if(parts.length>1 || (parts.length===1&&!/^p=[1-9][0-9]{0,4}$/.test(parts[0]))) throw Error("INVALID_PAGE");
    if(parts.length)urlPage=Number(parts[0].slice(2));
  }
  if(page!==undefined&&urlPage!==undefined&&page!==urlPage) throw Error("PAGE_CONFLICT");
  const p=page??urlPage??1;
  if(!Number.isInteger(p)||p<1||p>10000)throw Error("INVALID_PAGE");
  return {video:id,page:p,url:`https://www.bilibili.com/video/${id}/?p=${p}`};
}

function classifyProviderError(err) {
  const status=Number(err?.statusCode??err?.status??err?.response?.status);
  const msg=String(err?.message??err??"");
  if([401,403,412].includes(status)||/\bHTTP\s*(?:401|403|412)\b/i.test(msg)||/限制匿名读取/.test(msg))return "access_restricted";
  if(status===429||/\bHTTP\s*429\b/i.test(msg))return "rate_limited";
  if(status===404||/\bHTTP\s*404\b/i.test(msg))return "not_found";
  if(/timeout|timed out|超时/i.test(msg))return "timeout";
  return "upstream_error";
}

async function readNativeSubtitles(provider,input,options={}) {
  const target=parseVideoTarget(input,options.page);
  const result=(status,extra={})=>({status,platform:"bilibili",target,source:null,paidFallbackUsed:false,...extra});
  const limit=options.maxSegments??1500;
  if(!Number.isInteger(limit)||limit<1||limit>5000)throw Error("INVALID_SEGMENT_LIMIT");
  if(options.language!==undefined&&(typeof options.language!=="string"||!options.language.trim()||options.language.length>64))throw Error("INVALID_LANGUAGE");
  const errors=["access_restricted","rate_limited","not_found","timeout","upstream_error"];
  let listed;
  try{listed=await provider.listTracks(target)}catch(e){return result(classifyProviderError(e))}
  if(errors.includes(listed?.status))return result(listed.status);
  if(listed?.status!=="ok"||!Array.isArray(listed.tracks)||typeof listed.cid!=="string"||!/^[1-9][0-9]*$/.test(listed.cid))return result("invalid_provider_response");
  if(!listed.tracks.every(t=>typeof t?.id==="string"&&t.id.length>0&&typeof t.language==="string"&&t.language.length>0&&["manual","platform_auto","unknown"].includes(t.kind)&&t.origin==="bilibili_native_track"))return result("unverified_track_metadata");
  if(!listed.tracks.length)return result("no_native_tracks",{cid:listed.cid});
  const eligible=options.language?listed.tracks.filter(t=>t.language.toLowerCase()===options.language.trim().toLowerCase()):listed.tracks;
  if(!eligible.length)return result("language_unavailable",{cid:listed.cid,availableLanguages:[...new Set(listed.tracks.map(t=>t.language))]});
  const track=eligible.find(t=>t.kind==="manual")??eligible.find(t=>t.kind==="platform_auto")??eligible[0];
  let read;
  try{read=await provider.readTrack({...target,cid:listed.cid,trackId:track.id,language:track.language,maxSegments:limit})}catch(e){return result(classifyProviderError(e))}
  if(errors.includes(read?.status))return result(read.status,{cid:listed.cid});
  if(read?.status!=="ok"||read.cid!==listed.cid||read.trackId!==track.id||!Array.isArray(read.segments)||typeof read.complete!=="boolean")return result("invalid_provider_response",{cid:listed.cid});
  if(!read.segments.every(s=>Number.isFinite(s?.start)&&Number.isFinite(s?.end)&&s.start>=0&&s.end>=s.start&&typeof s.text==="string"&&s.text.trim()))return result("invalid_timestamps_or_text",{cid:listed.cid});
  if(!read.segments.length)return result("empty_track",{cid:listed.cid,language:track.language});
  const segments=read.segments.slice(0,limit).map(s=>({start:s.start,end:s.end,text:s.text}));
  return result("ok",{source:"bilibili_native_track",cid:listed.cid,trackId:track.id,language:track.language,kind:track.kind,complete:read.complete&&read.segments.length<=limit,segments});
}

export { parseVideoTarget, readNativeSubtitles };
