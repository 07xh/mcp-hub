import {pendingAcrossCourses} from './homework-service.mjs';
import {CampusError,message} from './shared.mjs';
const day=86_400_000;
const chinaOffset=8*3_600_000;
const dateKey=t=>new Date(t).toISOString().slice(0,10);
function dated(value){
  if(typeof value!=='string')return null;
  const date=/^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})(?:日(?=$|[ T0-9])|(?=$|[ T]))/.exec(value.trim());
  if(!date)return null;
  const key=date[1]+'-'+date[2].padStart(2,'0')+'-'+date[3].padStart(2,'0');
  const t=Date.parse(key+'T00:00:00Z');
  return Number.isFinite(t)&&dateKey(t)===key?key:null;
}
export async function weeklyBriefing(client,args={},now=new Date()){
  const cn=new Date(now.getTime()+chinaOffset);
  const start=dateKey(cn.getTime()-((cn.getUTCDay()+6)%7)*day);
  const end=dateKey(Date.parse(start+'T00:00:00Z')+6*day);
  const sources={},all=[];
  let throttle=false,sessionInvalidated=false;
  async function read(name,run,project){
    if(throttle){sources[name]={status:'not_checked'};return;}
    try{
      const data=await run();
      if(data?.upstream_rate_limited===true) throttle=true;
      const {rows,...source}=project(data);
      all.push(...rows);
      sources[name]={status:'checked',...source};
    }catch(e){
      if(e instanceof CampusError&&e.code==='session_expired')throw e;
      throttle=e instanceof CampusError&&['upstream_rate_limited','upstream_captcha'].includes(e.code);
      if(e instanceof CampusError&&e.sessionExpired===true)sessionInvalidated=true;
      sources[name]={status:throttle?'rate_limited':'failed',error:message(e)};
    }
  }
  await read('schedule',()=>client.schedule(),d=>({...(d.schedule_status?{status:'partial',reason:d.schedule_status}:{}),rows:d.lessons.map(x=>({
    kind:'class',title:x.name,date:dated(x.date),location:x.location,first_section:x.first_section,sections:x.sections,
  }))}));
  await read('exams',()=>client.exams(),d=>({rows:d.map(x=>({
    kind:'exam',title:x.name,date:dated(x.time),time:x.time,status:x.status,
  }))}));
  await read('homework',()=>pendingAcrossCourses(client,{course_offset:args.course_offset,include_deadlines:true}),d=>({
    status:d.coverage==='partial'||d.deadline_coverage==='partial'||(d.course_offset??0)>0||d.next_course_offset!==null?'partial':'checked',
    course_coverage:d.coverage,deadline_coverage:d.deadline_coverage,total_courses:d.total_courses,
    course_offset:d.course_offset,next_course_offset:d.next_course_offset,courses:d.courses,
    rows:d.items.map(x=>({kind:'homework',title:x.title,course:x.course,course_id:x.course_id,index:x.index,...(x.homework_id?{homework_id:x.homework_id}:{}),
      date:dated(x.deadline),time:x.deadline,deadline_status:x.deadline_status})),
  }));
  const items=all.filter(x=>x.date&&x.date>=start&&x.date<=end).sort((a,b)=>a.date.localeCompare(b.date)||
    (a.first_section??99)-(b.first_section??99)||String(a.time??'').localeCompare(String(b.time??'')));
  const overdue=all.filter(x=>x.kind==='homework'&&x.date&&x.date<start).sort((a,b)=>a.date.localeCompare(b.date));
  const undated=all.filter(x=>!x.date);
  const coverage=Object.values(sources).every(x=>x.status==='checked')?'complete':'partial';
  return {week:{start,end,timezone:'Asia/Shanghai'},coverage,...(throttle?{upstream_rate_limited:true}:{}),...(sessionInvalidated?{session_invalidated:true}:{}),
    date_coverage:coverage==='partial'||undated.length?'partial':'complete',sources,items,overdue,undated};
}
