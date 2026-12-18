import {permissions,museCallback} from './muse-policy.mjs';
import OAuthProvider from '@cloudflare/workers-oauth-provider';
import {attachmentPath,authOrigin,bearerPrincipal,createStandardWorker,originHeaders,path,preflight,readLimited,secureEqual} from './standard-mcp.mjs';

const scope='campus:read';
const secure={'cache-control':'no-store','content-security-policy':"default-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",'referrer-policy':'no-referrer','x-content-type-options':'nosniff','x-frame-options':'DENY'};
const plain=(text,status)=>new Response(text,{status,headers:{...secure,'content-type':'text/plain; charset=utf-8'}});
const html=(body,sameOrigin=false)=>new Response('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>校园通只读授权</title>'+body+'</html>',{headers:{...secure,'content-type':'text/html; charset=utf-8',...(sameOrigin?{'referrer-policy':'same-origin'}:{})}});
const escape=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const callbackHosts=new Set(['oauth-redirect.googleusercontent.com','oauth-redirect-sandbox.googleusercontent.com','oauth-redirect-test.googleusercontent.com']);
export function googleCallback(value){
  if(typeof value!=='string')return false;
  try{const u=new URL(value);return u.protocol==='https:'&&callbackHosts.has(u.hostname)&&!u.port&&!u.username&&!u.password&&!u.hash&&/^\/(?:r|a)\/.+/.test(u.pathname)}catch{return false}
}
function callback(value,env,returning=false){
  return env.CAMPUS_CLIENT==='muse'?museCallback(value,env,returning):googleCallback(value);
}
function isPairingOpen(env){
  const end=Number(env.CAMPUS_MCP_PAIR_UNTIL);
  return Number.isSafeInteger(end)&&end>Math.floor(Date.now()/1000)&&/^[a-f0-9]{64}$/.test(env.CAMPUS_MCP_PAIR_SHA256??'');
}
async function pairingMatches(code,env) {
  if(typeof code!=='string'||!/^[A-Za-z0-9_-]{32,128}$/.test(code)||!isPairingOpen(env))return false;
  const d=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(code)));
  return secureEqual(Array.from(d,b=>b.toString(16).padStart(2,'0')).join(''),env.CAMPUS_MCP_PAIR_SHA256);
}
async function consent(request,env){
  if(!isPairingOpen(env))return plain('校园通配对窗口未开启或已过期。',403);
  if(!['GET','POST'].includes(request.method))return plain('不支持此方法。',405);
  const url=new URL(request.url);
  if(!callback(url.searchParams.get('redirect_uri'),env))return plain('回调地址不在允许范围。',400);
  try {
    const auth=await env.OAUTH_PROVIDER.parseAuthRequest(request);
    if(!callback(auth.redirectUri,env)||auth.responseType!=='code'||auth.codeChallengeMethod!=='S256'||
       !/^[A-Za-z0-9_-]{43}$/.test(auth.codeChallenge??'')||!auth.state||
       auth.scope.some(s=>s!==scope&&s!=='offline_access'))return plain('授权请求无效。',400);
    const muse=env.CAMPUS_CLIENT==='muse';
    const client=muse?'Muse':'Gemini';
    const grants=muse?permissions(env):[];
    const privateAccess=muse?grants.length>0:env.CAMPUS_ALLOW_PRIVATE==='true';
    if(request.method==='GET')return html('<h1>授权 '+client+' 使用校园通</h1><p>'+(
      privateAccess?'此授权允许 '+client+' 查询本人获准访问的学习通、作业及附件。只读，不提交、不修改。':'此授权只能查询公开公告与校历，不读取个人学习通数据。'
    )+(muse&&privateAccess?' 权限：'+grants.join(', '):'')+'</p><form method="post"><label>限时配对码 <input type="password" name="code" required minlength="32" maxlength="128" autocomplete="off"></label> <button type="submit">同意并关联</button></form>',true);
    if(request.headers.get('origin')!==url.origin||!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))return plain('授权来源不正确。',403);
    const form=new URLSearchParams(await readLimited(request.body,1024));
    if(form.getAll('code').length!==1||!await pairingMatches(form.get('code'),env))return plain('配对码无效。',403);
    const {redirectTo}=await env.OAUTH_PROVIDER.completeAuthorization({request:auth,userId:'campus-owner',
      scope:auth.scope.includes('offline_access')?[scope,'offline_access']:[scope],metadata:{},props:{owner:true,private:privateAccess,...(muse?{client:'muse',grants}:{})}});
    if(!callback(redirectTo,env,true))return plain('回跳地址不正确。',400);
    return html('<h1>配对码已验证</h1><p>请在当前窗口点击链接完成关联。<a referrerpolicy="no-referrer" id="return-to-'+client.toLowerCase()+'" href="'+escape(redirectTo)+'">返回 '+client+'</a></p>');
  }catch{return plain('无法验证校园通授权请求。',400)}
}
export function createCampusEntry({worker=createStandardWorker()}={}) {
  const provider=(origin,env)=>new OAuthProvider({
    resourceMetadata:{resource:origin+path,authorization_servers:[origin]},requiredScopes:[scope],
    apiRoute:path,
    apiHandler:{fetch(request,env,ctx){
      if(!ctx.auth?.scope?.includes(scope)||ctx.props?.owner!==true)return plain('Not authorized',403);
      return worker.fetch(request,env,ctx.props);
    }},
    defaultHandler:{fetch(request,env){
      return new URL(request.url).pathname==='/authorize'?consent(request,env):plain('Not found',404);
    }},
    authorizeEndpoint:'/authorize',tokenEndpoint:'/token',clientRegistrationEndpoint:'/register',
    scopesSupported:[scope,'offline_access'],accessTokenTTL:3600,refreshTokenTTL:86400,clientRegistrationTTL:172800,
    clientRegistrationCallback({clientMetadata}){
      const uris=clientMetadata.redirect_uris;
      if(!Array.isArray(uris)||uris.length<1||uris.length>6||uris.some(u=>!callback(u,env)))return {description:'Unapproved redirect URI.'};
    },
  });
  return {async fetch(request,env,ctx) {
    const origin=authOrigin(env);
    const url=new URL(request.url);
    if(!origin||url.origin!==origin)return plain('Unknown deployment origin',404);
    if(url.pathname==='/healthz')return worker.fetch(request,env);
    if(url.pathname===path||url.pathname===attachmentPath){
      if(!env.OAUTH_KV)return worker.fetch(request,env);
      const allowed=originHeaders(request,env);
      if(!allowed)return plain('Forbidden origin',403);
      if(request.method==='OPTIONS')return preflight(allowed);
      const principal=await bearerPrincipal(request,env);
      if(principal)return worker.fetch(request,env,principal);
    }
    if(!env.OAUTH_KV)return plain('Not found',404);
    if(url.pathname==='/register'&&!isPairingOpen(env))return plain('Registration closed',403);
    return provider(origin,env).fetch(request,env,ctx);
  }};
}
export default createCampusEntry();
