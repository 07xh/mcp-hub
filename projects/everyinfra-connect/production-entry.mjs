import {rpc} from './runtime.mjs';
import {createUnifiedEntry} from '../campus-connect/shared-oauth/entry.mjs';
const origin='https://everyinfra.0701000.xyz';
const legacyOrigin='https://everyinfra-gemini.3267597860.workers.dev';
const api=(request,env)=>rpc(request,env);
const base={fetch(request,env){
  const url=new URL(request.url);
  if(![origin,legacyOrigin].includes(url.origin))return new Response('Unknown host',{status:404});
  if(url.pathname==='/healthz'&&request.method==='GET')return Response.json({release:'1.1.0',mode:'domestic_public_readonly',paid:env.ENABLE_PAID==='true'&&!!env.EVERYINFRA_API_KEY,oauth:true},{headers:{'cache-control':'no-store'}});
  return new Response('Not found',{status:404});
}};
const common={scope:'everyinfra:runtime',title:'万有引擎',description:'已配置的中国大陆公开平台查询。计费开关与原服务保持一致。',owner:'test-owner',originVar:'EXPECTED_ORIGIN'};
// Compatibility is for existing tokens and refresh grants. New enrollments use the formal domain.
const legacy=createUnifiedEntry({cfg:{...common,origin:legacyOrigin,kv:'OAUTH_KV',hash:'LEGACY_PAIR_DISABLED',until:'LEGACY_PAIR_DISABLED'},legacy:base,api});
export default createUnifiedEntry({cfg:{...common,origin,kv:'DOMAIN_OAUTH',hash:'PAIR_HASH',until:'PAIR_UNTIL'},legacy,api});
