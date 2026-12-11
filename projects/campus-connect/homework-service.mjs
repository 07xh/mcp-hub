import {CampusError, message} from './shared.mjs';

export async function selectedHomework(client,args) {
  const target = await client.course(args.course);
  const item = (await client.homework(target))[args.index-1];
  if (!item) throw new CampusError('作业序号超出范围。');
  return {target,item};
}
export async function readHomework(client,args) {
  const {item} = await selectedHomework(client,args);
  return client.homeworkRead(item);
}
// Keep at most three independent detail reads in flight. Refill a freed
// slot rather than letting one slow item hold up the next batch.
async function homeworkDeadlines(client,course,selected) {
  const results = new Array(selected.length);
  let cursor = 0, expired, throttled;
  async function readNext() {
    while (!expired && !throttled && cursor<selected.length) {
      const i = cursor++;
      const {url,...item} = selected[i];
      try {
        const detail = await client.deadlineClient().detail({url,...item},typeof course==='function' ? course(item) : course);
        results[i] = {...item,deadline:detail.deadline,deadline_status:detail.deadline ? 'known' : 'not_exposed'};
      } catch (error) {
        if (error instanceof CampusError) {
          if (error.code==='session_expired') expired ??= error;
          if (error.code==='upstream_rate_limited') throttled ??= error;
        }
        results[i] = {...item,deadline:null,deadline_status:error instanceof CampusError && error.code==='upstream_rate_limited' ? 'rate_limited' : 'read_failed',deadline_error:message(error)};
      }
    }
  }
  await Promise.all(Array.from({length:Math.min(3,selected.length)},()=>readNext()));
  // Do not immediately replay a whole page if upstream explicitly rate-limited it.
  if (expired && !throttled) throw expired;
  for (let i=cursor;i<selected.length;i++) {
    const {url,...item} = selected[i];
    results[i] = {...item,deadline:null,deadline_status:'rate_limited',deadline_error:message(throttled)};
  }
  return results;
}
const pendingHomeworkStatus = /^(?:未交|未提交|待提交)$/;
export async function pendingAcrossCourses(client,args) {
  const all = await client.courses();
  const offset = args.course_offset ?? 0;
  const selected = all.slice(offset,offset+(args.course_limit ?? 4));
  const courses = [];
  const items = [];
  let throttle;
  for (const course of selected) {
    const summary = {course_id:course.id,course:course.name,pending_count:null,returned_count:0};
    if (throttle) {
      courses.push({...summary,status:'not_checked',error:message(throttle)});
      continue;
    }
    try {
      const rows = (await client.homework(course)).filter(item=>pendingHomeworkStatus.test(item.status));
      const view = rows.slice(0,12);
      courses.push({...summary,status:'checked',pending_count:rows.length,returned_count:view.length,truncated:view.length<rows.length});
      items.push(...view.map(({title,...item})=>({...item,title:title.slice(0,300),course:course.name,course_id:course.id,deadline:null,deadline_status:'not_checked'})));
    } catch(error) {
      if (error instanceof CampusError && error.code==='session_expired') throw error;
      if (error instanceof CampusError && error.code==='upstream_rate_limited') throttle=error;
      courses.push({...summary,status:'read_failed',error:message(error)});
    }
  }
  // The deadline budget is for the whole page, not per course.
  if (args.include_deadlines && !throttle) {
    const pending=items.slice(0,8);
    const byId=new Map(selected.map(course=>[course.id,course]));
    const dated=await homeworkDeadlines(client,item=>byId.get(item.course_id),pending);
    for (const [i,row] of dated.entries()) items[i]=row;
  }
  const next=offset+selected.length;
  const coverage=courses.some(c=>c.status!=='checked'||c.truncated) ? 'partial' : 'complete';
  const deadlineCoverage=!args.include_deadlines ? 'not_requested' :
    items.some(i=>['not_checked','read_failed','rate_limited'].includes(i.deadline_status)) || throttle ? 'partial' : 'checked';
  return {coverage,deadline_coverage:deadlineCoverage,timezone:'Asia/Shanghai',total_courses:all.length,course_offset:offset,
    next_course_offset:next<all.length ? next : null,courses,
    items:items.map(({url,...item})=>item)};
}

export async function listHomework(client,a) {
  const target = await client.course(a.course);
  const all = await client.homework(target);
  const start = a.offset ?? 0;
  const pageLimit = a.include_deadlines ? Math.min(a.limit ?? 8,8) : a.limit ?? 10;
  const selected = all.slice(start,start+pageLimit);
  const items = a.include_deadlines ? await homeworkDeadlines(client,target,selected) : selected.map(({url,...item})=>item);
  return {course:target.name,items,total:all.length,next_offset:start+items.length<all.length ? start+items.length:null, timezone:'Asia/Shanghai'};
}
