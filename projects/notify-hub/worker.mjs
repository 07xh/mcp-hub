const MAX_BYTES = 16384;
const SOURCES = new Set(["campus-connect","12306","studyflow","github","cloudflare","ticktick","test"]);
const RESERVE = "INSERT OR IGNORE INTO deliveries(id,day,state,created_at) SELECT ?,?,'reserved',? WHERE (SELECT COUNT(*) FROM deliveries WHERE day=?) < 5";
function json(status, data) {
  return Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
}
export async function handle(request,env,send=fetch,now=Date.now) {
  const path = new URL(request.url).pathname;
  if (request.method === "GET" && path === "/health") return json(200,{ok:true,service:"notify-hub",version:"0.1.0"});
  if (request.method !== "POST" || path !== "/notify") return json(404,{error:"not_found"});
  if (typeof env.NOTIFY_API_TOKEN !== "string" || env.NOTIFY_API_TOKEN.length < 32) return json(503,{error:"not_configured"});
  const enc = new TextEncoder();
  const digest = async s => new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(s)));
  const a=await digest(request.headers.get("Authorization")||"");
  const b=await digest("Bearer "+env.NOTIFY_API_TOKEN);
  let mismatch=0; for(let i=0;i<a.length;i++) mismatch |= a[i]^b[i];
  if(mismatch) return json(401,{error:"unauthorized"});
  if (!/^SCT[A-Za-z0-9_-]+$/.test(env.SERVERCHAN_SENDKEY||"") || !env.DB) return json(503,{error:"not_configured"});
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("Content-Type")||"")) return json(415,{error:"content_type"});
  if (!request.body || Number(request.headers.get("Content-Length"))>MAX_BYTES) return json(413,{error:"body_limit"});
  let payload;
  try {
    const reader=request.body.getReader(); let bytes=0; const decoder=new TextDecoder("utf-8",{fatal:true}); let body="";
    while(true){const {value,done}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>MAX_BYTES){await reader.cancel();return json(413,{error:"body_limit"});}body+=decoder.decode(value,{stream:true});}
    body+=decoder.decode(); payload=JSON.parse(body);
  } catch {return json(400,{error:"invalid_json"});}
  if(!payload||typeof payload!=="object"||Array.isArray(payload))return json(400,{error:"invalid_payload"});
  const {source,event_id,title,desp=""}=payload;
  if(!SOURCES.has(source)||typeof event_id!=="string"||!/^[A-Za-z0-9._:-]{1,128}$/.test(event_id)||typeof title!=="string"||!title.trim()||title.length>100||/[\r\n]/.test(title)||typeof desp!=="string"||desp.length>4000)return json(400,{error:"invalid_payload"});
  const id=Array.from(await digest(source+":"+event_id),x=>x.toString(16).padStart(2,"0")).join("");
  const ts=now(); const day=new Date(ts+8*3600000).toISOString().slice(0,10);
  try {
    const reservation=await env.DB.prepare(RESERVE).bind(id,day,ts,day).run();
    if(reservation.meta.changes!==1){
      const existing=await env.DB.prepare("SELECT state FROM deliveries WHERE id=?").bind(id).first();
      return existing?json(200,{status:"duplicate",delivery_state:existing.state}):json(429,{error:"daily_limit"});
    }
  }catch{return json(503,{error:"storage_unavailable"});}
  let state="uncertain";
  try {
    const response=await send("https://sctapi.ftqq.com/"+env.SERVERCHAN_SENDKEY+".send",{method:"POST",body:new URLSearchParams({title,desp}),redirect:"error",signal:AbortSignal.timeout(8000)});
    if(response.ok && (await response.json()).code===0)state="accepted";
  }catch{}
  try{await env.DB.prepare("UPDATE deliveries SET state=? WHERE id=?").bind(state,id).run();}catch{return json(502,{status:"uncertain",error:"state_write_failed"});}
  return state==="accepted"?json(200,{status:"accepted"}):json(502,{status:"uncertain",error:"upstream_not_confirmed"});
}
export default {fetch(request,env){return handle(request,env);}};
