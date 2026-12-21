import OAuthProvider from "@cloudflare/workers-oauth-provider";

const security = {
  "cache-control": "no-store",
  "referrer-policy": "strict-origin",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "content-security-policy": "default-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
};
const escape = value => String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const plain = (text, status, extra = {}) => new Response(text, {status, headers:{...security,...extra,"content-type":"text/plain; charset=utf-8"}});
function html(body, extra, callback) {
  const headers = new Headers(extra);
  for (const [k,v] of Object.entries(security)) headers.set(k,v);
  const target=new URL(callback);if(target.protocol==="https:"&&/^[a-z0-9.-]+$/i.test(target.hostname))headers.set("content-security-policy",headers.get("content-security-policy").replace("form-action 'self'","form-action 'self' "+target.origin));
  headers.set("content-type","text/html; charset=utf-8");
  return new Response('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>MCP 授权</title>'+body+'</html>',{headers});
}
export function validRedirect(raw) {
  if (typeof raw !== "string" || raw.length > 2048) return false;
  try {
    const u = new URL(raw);
    if (u.username || u.password || u.hash || !u.hostname) return false;
    if (u.protocol === "http:") return ["127.0.0.1","[::1]","localhost"].includes(u.hostname);
    return u.protocol === "https:" && !u.port && /\.[a-z0-9-]{2,}$/i.test(u.hostname) &&
      !/^\d+(?:\.\d+){3}$/.test(u.hostname) && !/\.(?:local|internal|localhost|test|invalid)$/i.test(u.hostname);
  } catch { return false; }
}
const validScopes = (scopes, scope) => Array.isArray(scopes) && scopes.every(s=>s===scope||s==="offline_access");
const validRequest = (a, scope) => a && validRedirect(a.redirectUri) && a.responseType==="code" &&
  a.codeChallengeMethod==="S256" && /^[A-Za-z0-9_-]{43}$/.test(a.codeChallenge||"") &&
  typeof a.state==="string" && a.state.length>0 && a.state.length<=2048 && validScopes(a.scope,scope);
const pairingOpen = (env,cfg) => /^[a-f0-9]{64}$/.test(env[cfg.hash]||"") &&
  Number.isSafeInteger(Number(env[cfg.until])) && Number(env[cfg.until]) > Math.floor(Date.now()/1000);
async function equal(a,b) {
  if (typeof a!=="string"||typeof b!=="string"||a.length>1024||b.length>1024) return false;
  const enc = new TextEncoder(), [x,y] = await Promise.all([a,b].map(s=>crypto.subtle.digest("SHA-256",enc.encode(s))));
  const A=new Uint8Array(x),B=new Uint8Array(y); let diff=0;
  for(let i=0;i<A.length;i++)diff|=A[i]^B[i];
  return diff===0;
}
async function pairMatches(code,env,cfg) {
  if (!pairingOpen(env,cfg)||typeof code!=="string"||!/^[A-Za-z0-9_-]{32,128}$/.test(code)) return false;
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(code)))].map(b=>b.toString(16).padStart(2,"0")).join("");
  return equal(hash,env[cfg.hash]);
}
async function readForm(request) {
  const reader=request.body?.getReader();
  if(!reader)throw Error("missing body");
  let total=0, chunks=[];
  try{
    while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>4096)throw Error("too large");chunks.push(value);}
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  return new URLSearchParams(await new Blob(chunks).text());
}
function authorizedScopes(a,scope) {return [scope,...(a.scope.includes("offline_access")?["offline_access"]:[])];}
export function createUnifiedEntry({cfg,legacy,api,Provider=OAuthProvider}) {
  const origin=cfg.origin;
  const scope=cfg.scope;
  const apiPath=p=>p==="/mcp"||(cfg.attachment===true&&p==="/mcp/attachment");
  const oauthPath=p=>["/authorize","/token","/register"].includes(p)||p.startsWith("/.well-known/oauth-");
  const provider = new Provider({
    resourceMetadata:{resource:origin+"/mcp",authorization_servers:[origin]},
    requiredScopes:[scope],apiRoute:"/mcp",scopesSupported:[scope,"offline_access"],
    authorizeEndpoint:"/authorize",tokenEndpoint:"/token",clientRegistrationEndpoint:"/register",
    accessTokenTTL:3600,refreshTokenTTL:2592000,clientRegistrationTTL:7776000,
    clientIdMetadataDocumentEnabled:true,
    clientRegistrationCallback({clientMetadata}){
      const uris=clientMetadata.redirect_uris;
      if(!Array.isArray(uris)||uris.length<1||uris.length>6||uris.some(uri=>!validRedirect(uri)))return {description:"Register a valid HTTPS or loopback callback."};
    },
    apiHandler:{async fetch(request,env,ctx){
      if(!apiPath(new URL(request.url).pathname)||ctx.props?.owner!==true||!ctx.auth?.scope?.includes(scope))return plain("Not authorized",403);
      // Non-browser MCP clients don't send Origin. Browser callers must be from the
      // service itself or the exact origin explicitly approved during consent.
      const requestOrigin=request.headers.get("origin");
      if(requestOrigin&&requestOrigin!==origin&&requestOrigin!==ctx.props.callbackOrigin&&requestOrigin!=="https://gemini.google.com")return plain("Forbidden origin",403);
      const headers=new Headers(request.headers);
      headers.delete("origin");
      const response=await api(new Request(request,{headers}),env,ctx);
      if(!requestOrigin)return response;
      const out=new Headers(response.headers);
      out.set("access-control-allow-origin",requestOrigin);out.set("vary","Origin");
      return new Response(response.body,{status:response.status,headers:out});
    }},
    defaultHandler:{async fetch(request,env){
      const url=new URL(request.url);
      if(url.pathname!=="/authorize")return plain("Not found",404);
      if(!pairingOpen(env,cfg))return plain("配对窗口未开启或已过期。",403);
      const helpers=env.OAUTH_PROVIDER;
      try{
        if(request.method==="GET"){
          const a=await helpers.parseAuthRequest(request);
          if(!validRequest(a,scope))return plain("Invalid authorization request",400);
          const client=await helpers.describeConsent(a);
          const txn=await helpers.beginConsent(a);
          return html('<h1>授权 '+escape(cfg.title)+'</h1><p>客户端：'+escape(client.clientName||a.clientId)+(client.clientDomain?'（已验证域名：'+escape(client.clientDomain)+'）':'（注册名称由客户端自报）')+'</p>'+(client.redirectIsLoopback?'<p>本地回调可能由设备上的其他进程监听，请确认应用身份。</p>':'')+'<p>回调地址：'+escape(a.redirectUri)+'</p><p>'+escape(cfg.description)+'</p><p>确认应用与回调后，在此官方服务页面输入限时配对码。不要向客户端聊天发送配对码。</p><form method="post" action="/authorize"><input type="hidden" name="handle" value="'+escape(txn.handle)+'"><label>配对码 <input name="code" type="password" required minlength="32" maxlength="128" autocomplete="off"></label> <button type="submit">同意授权</button></form>',txn.headers,a.redirectUri);
        }
        if(request.method!=="POST")return plain("Method not allowed",405);
        if(request.headers.get("origin")!==origin||!request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded"))return plain("Forbidden origin",403);
        const form=await readForm(request.clone());
        if(form.getAll("code").length!==1||form.getAll("handle").length!==1||!await pairMatches(form.get("code"),env,cfg))return plain("Invalid pairing code",403);
        const approved=await helpers.approveConsent(request,form.get("handle"));
        const a=approved.request;
        if(!validRequest(a,scope))return plain("Invalid authorization request",400);
        const props={owner:true,callbackOrigin:new URL(a.redirectUri).origin,...(cfg.privateVar?{private:env[cfg.privateVar]==="true"}:{})};
        const {redirectTo}=await helpers.completeAuthorization({request:a,userId:cfg.owner,scope:authorizedScopes(a,scope),metadata:{},props});
        if(!validRedirect(redirectTo))return plain("Invalid redirect",400);
        const headers=new Headers(approved.headers);for(const [k,v] of Object.entries(security))headers.set(k,v);
        headers.set("location",redirectTo);
        return new Response(null,{status:303,headers});
      }catch{return plain("Authorization request could not be verified",400);}
    }}
  });
  return {async fetch(request,env,ctx) {
    const url=new URL(request.url);
    if(url.origin!==origin || (!apiPath(url.pathname)&&!oauthPath(url.pathname)))return legacy.fetch(request,env,ctx);
    // Only a genuine existing dedicated direct credential may bypass OAuth.
    if(apiPath(url.pathname)&&cfg.token&&env[cfg.token]&&await equal(request.headers.get("authorization"),"Bearer "+env[cfg.token]))return legacy.fetch(request,env,ctx);
    if(url.pathname==="/register"&&!pairingOpen(env,cfg))return plain("Registration closed",403);
    if(url.pathname==="/authorize"&&!pairingOpen(env,cfg))return plain("Pairing closed",403);
    const kv=env[cfg.kv];if(!kv)return plain("OAuth not configured",503);
    return provider.fetch(request,{...env,OAUTH_KV:kv,...(cfg.originVar?{[cfg.originVar]:origin}:{})},ctx);
  },...(legacy.scheduled?{scheduled: legacy.scheduled.bind(legacy)}:{})};
}
