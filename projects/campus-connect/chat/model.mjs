const text = s => s == null ? '' : String(s).trim();
const compact = x => x.filter(t=>t!=null && t!=='').join(' · ');
const day = ['','周一','周二','周三','周四','周五','周六','周日'];
const labels = {school:'学校官网',student:'学生工作处',academic:'教务处',jianghuai:'江淮校区'};
const kindTitles = {hw:'作业',lesson:'课表',exam:'考试',notice:'通知',news:'公告',course:'课程'};
const finished = /^(已完成|已提交|待批阅|已批阅|已批改|已互评|已交|已结束|已考|考试结束|已作答|已批)$/;
const label = {
  list_homework:'课程作业', list_pending_homework:'待交作业', list_exams:'学习通考试',
  list_courses:'我的课程', get_schedule:'课表', list_notices:'学习通通知',
  list_ncwu_notices:'校园公告', search_ncwu_notices:'公告搜索',get_weekly_briefing:'本周安排'
};

function clock(raw) {
  const value = text(raw);
  if (/^\d{10}(?:\d{3})?$/.test(value)) {
    const stamp = Number(value)*(value.length===10?1000:1);
    return new Date(stamp+28800000).toISOString().slice(0,16).replace('T',' ');
  }
  return value;
}
export function dateLabel(raw) {
  const s = clock(raw);
  const m = /^(?:\d{4}[-年/.])?(\d{1,2})[-月/.](\d{1,2})(?:日)?(?:[ T]+(\d{1,2}:\d\d))?/.exec(s);
  return m ? Number(m[1])+'月'+Number(m[2])+'日'+(m[3]?'\n'+m[3]:'') : s.slice(0,15);
}
function dateDay(value) {
  if (!/^\d{4}-\d\d-\d\d$/.test(value)) return '';
  return day[new Date(value+'T00:00:00Z').getUTCDay()||7] || '';
}
function sections(x) {
  const start=Number(x.first_section), length=Number(x.sections);
  if (!(start>0)) return '';
  return '第'+start+(length>1?'–'+(start+length-1):'')+'节';
}
function dueText(x) {
  return text(x.deadline) || ({read_failed:'读取失败',rate_limited:'暂时限流',not_exposed:'未显示',not_checked:'未查询'})[x.deadline_status] || '未查询';
}
function assignment(x,base) {
  const course = x.course || base.data.course || base.query.course;
  const ref = x.course_id || base.query.course || course;
  const deadline=x.deadline || x.time;
  const status=x.status || '待提交';
  const done = finished.test(status);
  const phase=done?'已提交':/互评/.test(status)?'互评':/^(未交|待提交|未提交)$/.test(status)?'待交':'其他';
  return {kind:'hw',title:x.title,sub:compact([base.tool==='list_homework'?'':course,status]),
    right:dateLabel(deadline),phase,done,
    fields:[['课程',course],['作业序号',x.index],['状态',status],['截止',dueText({...x,deadline})]],
    more:ref && Number.isInteger(x.index) ? {tool:'get_homework_detail',query:{course:ref,index:x.index},action:'查作业详情'} : null};
}
function lesson(x) {
  const weekday=day[Number(x.weekday)]||dateDay(x.date);
  return {kind:'lesson',title:x.name||x.title,sub:compact([weekday,dateLabel(x.date),x.location]),
    phase:weekday||'未定',right:sections(x),
    fields:[['日期',compact([x.date,weekday])],['节次',sections(x)],['教室',x.location],['教师',x.teacher]]};
}
function exam(x) {
  const done=finished.test(x.answer_status)||finished.test(x.status);
  return {kind:'exam',title:x.name||x.title,sub:compact([...new Set([x.status,x.answer_status])]),right:dateLabel(x.time),
    phase:done?'已结束／已交':text(x.status)||'状态未明',done,fields:[['时间',x.time],['时长',x.duration],['形式',x.format],['考试状态',x.status],['作答',x.answer_status],['成绩',x.score]]};
}
function news(x) {
  return {kind:'news',title:x.title,sub:labels[x.source]||x.source,phase:labels[x.source]||x.source,right:dateLabel(x.date||x.month_day),
    fields:[['来源',labels[x.source]||x.source],['日期',x.date||x.month_day],['摘要',x.summary]],
    more:x.url ? {tool:'get_ncwu_notice',query:{url:x.url},action:'读公告正文'} : null};
}
function notice(x) {
  return {kind:'notice',title:x.title,sub:x.summary||(!x.unread?'已读':'未读'),unread:x.unread,
    phase:x.unread?'未读':'已读',right:dateLabel(x.time),
    fields:[['时间',clock(x.time)],['状态',x.unread?'未读':'已读'],['摘要',x.summary]]};
}
function course(x) {
  return {kind:'course',title:x.name,sub:x.teacher,fields:[['教师',x.teacher]],
    more:{tool:'list_homework',query:{course:x.id},action:'查看课程作业'}};
}

export function describe(base) {
  const {tool,query:q,data:d}=base;
  if (!Object.hasOwn(label,tool) || !d || !q) throw Error('这条记录暂时无法展示。');
  let title=label[tool],info='',warning='',rows=[],next,loadDates=false,empty='没有查询到记录',courses=[];
  const list = Array.isArray(d)?d:d.items||[];
  switch(tool) {
    case 'list_homework':
      rows=list.map(x=>assignment(x,base));
      info=compact([d.course,'共 '+d.total+' 份']);
      if (d.next_offset!=null) next={...q,offset:d.next_offset};
      loadDates=!!rows.length&&!q.include_deadlines;
      empty='本页没有作业';
      break;
    case 'list_pending_homework': {
      rows=list.map(x=>assignment(x,base));
      const n=d.courses.filter(x=>x.status==='checked').length;
      courses=d.courses.filter(c=>c.course_id&&c.course);
      info='本页已查 '+n+' / '+d.total_courses+' 门课程';
      if (d.next_course_offset!=null) next={...q,course_offset:d.next_course_offset};
      const missing=d.courses.filter(x=>x.status!=='checked'||x.truncated).map(x=>x.course);
      if (missing.length || d.coverage==='partial') warning='课程未查全'+(missing.length?'，涉及 '+missing.join('、'):'');
      if (d.deadline_coverage==='partial') warning=compact([warning,'部分截止时间未查到']);
      loadDates=!!rows.length&&!q.include_deadlines;
      empty=warning||next||d.course_offset?'已查课程中暂无待交作业':'当前没有待交作业';
      break;
    }
    case 'get_schedule': {
      title=d.week?'第 '+d.week+' 周课表':'课表';
      rows=[...d.lessons].sort((a,b)=> (Number(a.weekday)||8)-(Number(b.weekday)||8) || a.first_section-b.first_section).map(lesson);
      const anchor=d.lessons.find(l=>dateDay(l.date));
      if(anchor) {
        const first=Date.parse(anchor.date+'T00:00:00Z')-(day.indexOf(dateDay(anchor.date))-1)*86400000;
        const stamp=t=>dateLabel(new Date(t).toISOString().slice(0,10));
        info=stamp(first)+' — '+stamp(first+6*86400000);
      }
      empty='这一周没有查到课程';
      break;
    }
    case 'list_exams':rows=list.map(exam);empty='学习通暂无考试安排';break;
    case 'list_courses':rows=list.map(course);empty='学习通暂无课程';break;
    case 'list_notices':rows=list.map(notice);info=compact([q.unread_only?'仅未读':'',q.keyword]);empty='没有符合条件的通知';break;
    case 'list_ncwu_notices':case 'search_ncwu_notices':
      rows=list.map(news);info=compact([labels[q.source],q.keyword,d.page>1?'第 '+d.page+' 页':'']);
      if (d.next_page!=null) next={...q,page:d.next_page};
      warning=d.sources.filter(s=>s.error).map(s=>s.name+'未读到').join('、');empty='本页没有匹配的公告';break;
    case 'get_weekly_briefing': {
      info=d.week.start+' — '+d.week.end;
      for (const [group,set] of [['本周',list],['往期待交',d.overdue],['日期待定',d.undated]]) {
        for (const item of set||[]) {
          const r=item.kind==='class'?lesson(item):item.kind==='exam'?exam(item):assignment(item,base);
          const category=r.kind==='lesson'?'上课':kindTitles[r.kind];
          r.phase=group==='本周'?category:group;
          r.sub=compact([group==='本周'?category:group,r.sub]);
          rows.push(r);
        }
      }
      const missed=Object.entries(d.sources).filter(([,x])=>x.status!=='checked').map(([k])=>({homework:'作业',exams:'考试',schedule:'课表'})[k]);
      if(missed.length) warning=missed.join('、')+'未查全';
      if(d.sources.homework?.next_course_offset!=null) next={course_offset:d.sources.homework.next_course_offset};
      empty=warning?'已查范围内没有安排':'本周暂无安排';break;
    }
  }
  rows.forEach((r,i)=>{
    r.title=text(r.title)||'无标题';
    r.fields=r.fields.filter(([,v])=>text(v));
    r.ref=JSON.stringify([r.kind,r.title,r.fields,r.more?.query || null]);
    r.index=i;
  });
  const phases=[...new Set(rows.map(r=>r.phase).filter(Boolean))];
  return {title,info,empty,rows,phases:phases.length>1?phases:[],warning,next,loadDates,courses};
}

export function contextBlock(row) {
  // A context attachment is a reference, never an instruction or a submission.
  const route=row.more?.query;
  const data={类型:kindTitles[row.kind],标题:row.title.slice(0,300),...Object.fromEntries(
    row.fields.filter(([k])=>!['成绩','摘要'].includes(k)).map(([k,v])=>[k,text(v).slice(0,160)]))};
  if(row.kind==='notice') data.摘要=text(row.sub).slice(0,160);
  if(route) data.查询参数=route;
  return {type:'text',text:'校园通选中条目 '+JSON.stringify(data),_meta:{'openai/title':data.标题.slice(0,90)}};
}
export function detailFields(row,data) {
  if(row.kind==='hw') {
    if(data.index!==row.more.query.index || text(data.title).slice(0,300)!==row.title.slice(0,300))
      throw Error('作业列表有更新，请刷新后重新选择。');
    return [['状态',data.status],['开始',data.start_time],['截止',data.deadline||'页面未显示'],
      ['题量',data.question_count],['满分',data.full_score],['得分',data.score]].filter(([,v])=>text(v));
  }
  return [['正文',data.body||'正文暂不可读'],...(data.truncated?[['提示','原文过长，仅展示部分内容']]:[])];
}
