import {CampusError} from './shared.mjs';

const enc=new TextEncoder();
const unavailable=()=>new CampusError('一卡通授权存储暂不可用，请稍后重试。');
const expired=()=>new CampusError('一卡通续期被拒绝，请重新绑定公众号会话。','session_expired');
async function vault(env){
  const bucket=env.BUCKET;
  if(!bucket || !env.YKT_KEY) throw unavailable();
  const key=await crypto.subtle.importKey('raw',Uint8Array.from(atob(env.YKT_KEY),c=>c.charCodeAt(0)),'AES-GCM',false,['encrypt','decrypt']);
  const aad=enc.encode(JSON.stringify([env.YKT_USER_ID,env.YKT_REFRESH]));
  const tag=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',aad)),x=>x.toString(16).padStart(2,'0')).join('');
  const path='private/ykt/'+tag;
  return {
    async read(){
      const obj=await bucket.get(path);
      if(!obj) return {token:env.YKT_TOKEN,refresh:env.YKT_REFRESH};
      const raw=new Uint8Array(await obj.arrayBuffer());
      const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:raw.slice(0,12),additionalData:aad},key,raw.slice(12));
      return {...JSON.parse(new TextDecoder().decode(plain)),etag:obj.etag};
    },
    async write({token,refresh},etag,until=0){
      const iv=crypto.getRandomValues(new Uint8Array(12));
      const payload=enc.encode(JSON.stringify({token,refresh,until}));
      const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},key,payload);
      const raw=new Uint8Array(12+cipher.byteLength);
      raw.set(iv); raw.set(new Uint8Array(cipher),12);
      const onlyIf=etag?{etagMatches:etag}:new Headers({'If-None-Match':'*'});
      return (await bucket.put(path,raw,{onlyIf}))?.etag;
    }
  };
}

async function renew(store,old,fetcher){
  for(let i=0;i<25;i++){
    const current=await store.read();
    if(current.token!==old.token) return current;
    if(current.until>Date.now()){
      await new Promise(resolve=>setTimeout(resolve,350));
      continue;
    }
    const lock=await store.write(current,current.etag,Date.now()+30000);
    if(!lock) continue;
    const res=await fetcher('https://mobile-ykt.ncwu.edu.cn/server/auth/updateToken',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
      headers:{'Content-Type':'application/json',Authorization:current.token,'V8-Language':'zh-CN',transactionId:crypto.randomUUID()},
      body:JSON.stringify({refreshToken:current.refresh})
    });
    if([401,403].includes(res.status)) throw expired();
    if(!res.ok) throw new CampusError('一卡通续期服务暂不可用。');
    const {success,resultData:d}=await res.json();
    if(success!==true || typeof d?.accessToken!=='string' || !d.accessToken) throw expired();
    const next={token:d.accessToken,refresh:d.refreshToken||current.refresh};
    if(typeof next.refresh!=='string') throw unavailable();
    for(let retry=0;retry<3;retry++){
      try {
        if(await store.write(next,lock)) return next;
        const saved=await store.read();
        if(saved.token===next.token) return saved;
        throw unavailable();
      }catch{if(retry===2) throw unavailable();}
    }
  }
  throw new CampusError('一卡通正在续期，请稍后再查。');
}

export async function queryWithSession(env,fetcher,query){
  if(!env.YKT_REFRESH) return query(env.YKT_TOKEN);
  try{
    const store=await vault(env);
    const current=await store.read();
    const first=await query(current.token);
    if(first.status!==401) return first;
    await first.body?.cancel();
    const next=await renew(store,current,fetcher);
    return await query(next.token);
  }catch(e){
    if(e instanceof CampusError) throw e;
    throw new CampusError('一卡通连接或授权存储异常，请稍后重试。');
  }
}
