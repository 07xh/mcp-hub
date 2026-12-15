import { parseVideoTarget, readNativeSubtitles } from "./bilibili-native-subtitles.mjs";
const assert=(x,n)=>{if(!x)throw Error(n)};
const video="BV1CAxaeHEeH";
const track={"id":"1","language":"zh-CN","kind":"manual","origin":"bilibili_native_track"};
const list={"status":"ok","cid":"123","tracks":[{"id":"1","language":"zh-CN","kind":"manual","origin":"bilibili_native_track"}]};
const read={"status":"ok","cid":"123","trackId":"1","complete":true,"segments":[{"start":0,"end":1,"text":"Synthetic test caption"},{"start":1,"end":2,"text":"Second test caption"}]};
const make=(l=list,r=read)=>({listTracks:async()=>l,readTrack:async()=>r});
const tests=[
["BV and p parsing",()=>assert(parseVideoTarget(`https://www.bilibili.com/video/${video}/?p=3&spm_id_from=0`).page===3,"p")],
["unsafe hostname rejected",()=>{let b=false;try{parseVideoTarget(`https://bilibili.com.evil.example/video/${video}`)}catch{b=true}assert(b,"host")}],
["conflicting page rejected",()=>{let b=false;try{parseVideoTarget(`https://www.bilibili.com/video/${video}/?p=2`,3)}catch{b=true}assert(b,"conflict")}],
["native manual track",async()=>{const r=await readNativeSubtitles(make(),video);assert(r.status==="ok"&&r.kind==="manual"&&r.source==="bilibili_native_track"&&r.segments.length===2,"native")}],
["manual preferred over platform auto",async()=>{const r=await readNativeSubtitles(make({...list,tracks:[{...track,id:"auto",kind:"platform_auto"},track]}),video);assert(r.trackId==="1","manual priority")}],
["platform auto identified",async()=>{const r=await readNativeSubtitles(make({...list,tracks:[{...track,kind:"platform_auto"}]}),video);assert(r.kind==="platform_auto","auto")}],
["unknown language does not fall back",async()=>assert((await readNativeSubtitles(make(),video,{language:"en"})).status==="language_unavailable","lang")],
["explicit no native tracks",async()=>assert((await readNativeSubtitles(make({...list,tracks:[]}),video)).status==="no_native_tracks","empty list")],
["HTTP 412 is not no subtitles",async()=>{const r=await readNativeSubtitles({listTracks:async()=>{throw Error("HTTP 412")}},video);assert(r.status==="access_restricted"&&!r.paidFallbackUsed,"412")}],
["rate limit",async()=>assert((await readNativeSubtitles({listTracks:async()=>{throw Error("HTTP 429")}},video)).status==="rate_limited","429")],
["unverified track refused",async()=>assert((await readNativeSubtitles(make({...list,tracks:[{...track,origin:"external_asr"}]}),video)).status==="unverified_track_metadata","source")],
["wrong cid rejected",async()=>assert((await readNativeSubtitles(make(list,{...read,cid:"456"}),video)).status==="invalid_provider_response","cid")],
["bad timestamps rejected",async()=>assert((await readNativeSubtitles(make(list,{...read,segments:[{start:2,end:1,text:"test"}]}),video)).status==="invalid_timestamps_or_text","timestamps")],
["bounded result marks incomplete",async()=>{const r=await readNativeSubtitles(make(),video,{maxSegments:1});assert(r.status==="ok"&&!r.complete&&r.segments.length===1,"limit")}],
["upstream truncation preserved",async()=>assert(!(await readNativeSubtitles(make(list,{...read,complete:false}),video)).complete,"complete")],
["empty track distinct",async()=>assert((await readNativeSubtitles(make(list,{...read,segments:[]}),video)).status==="empty_track","empty track")]
];
for(const [name,run] of tests){await run();console.log("PASS",name);}
console.log(tests.length+" tests passed");
