import {CampusError} from './shared.mjs';

async function fingerprint(values) {
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(values)));
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
}

function identity(course,item) {
  let url;
  try { url=new URL(item.url); } catch { return null; }
  const ids=[...url.searchParams].filter(([key])=>key.toLowerCase()==='workid');
  if(ids.length!==1 || !ids[0][1] || !course)return null;
  return [course,ids[0][1],/互评/.test(item.status)?'peer':'own'];
}

// Never use signed URLs, list positions or rotating access parameters as IDs.
export function identify(course,rows) {
  const keys=rows.map(row=>identity(course,row));
  const counts=new Map();
  for(const key of keys){
    const token=JSON.stringify(key);
    counts.set(token,(counts.get(token)??0)+1);
  }
  return async row=>{
    const key=identity(course,row);
    return key && counts.get(JSON.stringify(key))===1
      ? {...row,homework_id:await fingerprint(key)} : row;
  };
}

export async function verifyQuestionSet(course,item,questions,expected) {
  const key=await fingerprint([identity(course,item)??[course,item.index],item.title,questions]);
  if(expected!==undefined && expected!==key)
    throw new CampusError('作业、题面或选项顺序已变化，请停止拼接并从首页重新核对。','question_set_changed');
  return key;
}
