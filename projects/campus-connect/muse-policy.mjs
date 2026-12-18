// Each operation must be explicitly assigned before Muse can discover or invoke it.
const groups={
  courses:['connection_status','list_courses','get_schedule','get_progress','list_chapters','list_notices','list_materials','find_materials','list_readable_course_materials'],
  homework:['list_homework','list_pending_homework','list_homework_questions','list_exams'],
  feedback:['get_homework_detail','get_homework_peer_review','list_homework_answers','list_published_homework_answers','get_homework_grading','search_homework_mistakes'],
  documents:['list_homework_attachments','parse_homework_attachment','parse_course_material'],
  downloads:['download_homework_attachment']
};
export function permissions(env){
  if(env.CAMPUS_ALLOW_PRIVATE!=='true')return [];
  const keys=(env.MUSE_PERMISSIONS||'').split(',').map(x=>x.trim());
  return keys.every(k=>Object.hasOwn(groups,k))?[...new Set(keys)]:[];
}
export function allows(name,grants){
  if(name==='get_weekly_briefing')return grants.includes('courses')&&grants.includes('homework');
  return grants.some(k=>Object.hasOwn(groups,k)&&groups[k].includes(name));
}
export function museCallback(value,env,returning=false){
  try{
    const target=new URL(env.MUSE_CALLBACK);
    if(target.protocol!=='https:'||target.username||target.password||target.search||target.hash||
       target.href!==env.MUSE_CALLBACK||target.href.includes('*'))return false;
    if(!returning)return value===target.href;
    const u=new URL(value);
    if(u.hash||!u.searchParams.get('code')||!u.searchParams.get('state'))return false;
    u.search='';
    return u.href===target.href;
  }catch{return false}
}
