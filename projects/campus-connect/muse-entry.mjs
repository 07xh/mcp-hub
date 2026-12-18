import {createCampusEntry} from './standard-entry.mjs';
import {bearerPrincipal,createStandardWorker,path,readLimited,originHeaders,preflight} from './standard-mcp.mjs';

export function createMuseEntry(worker=createStandardWorker()){
  const entry=createCampusEntry({worker});
  return {async fetch(request,bindings,ctx){
    // Never inherit Gemini credentials or its OAuth namespace.
    const env={...bindings,CAMPUS_CLIENT:'muse',
      OAUTH_KV:bindings.MUSE_OAUTH_KV,CAMPUS_MCP_PAIR_SHA256:bindings.MUSE_PAIR_SHA256,
      CAMPUS_MCP_PAIR_UNTIL:bindings.MUSE_PAIR_UNTIL};
    const url=new URL(request.url);
    if(!['/api/tools','/api/call'].includes(url.pathname))return entry.fetch(request,env,ctx);
    // Optional JSON bridge for clients without MCP. Same authorization and schema validation.
    const headers=originHeaders(request,env);
    if(!headers)return new Response(null,{status:403});
    if(request.method==='OPTIONS')return preflight(headers);
    const list=url.pathname==='/api/tools';
    if(request.method!==(list?'GET':'POST'))return new Response(null,{status:405,headers});
    const principal=await bearerPrincipal(request,env);
    if(!principal)return new Response(null,{status:401,headers});
    let params={};
    if(!list){
      if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')||''))return new Response(null,{status:415,headers});
      try{params=JSON.parse(await readLimited(request.body))}
      catch(e){return new Response(null,{status:e.tooLarge?413:400,headers})}
    }
    const h=new Headers(request.headers);
    h.set('content-type','application/json');
    h.delete('content-length');
    const response=await worker.fetch(new Request(url.origin+path,{method:'POST',headers:h,
      body:JSON.stringify({jsonrpc:'2.0',id:1,method:list?'tools/list':'tools/call',params})}),env,principal);
    if(!response.ok)return response;
    const {error,result}=await response.json();
    return Response.json(error?{error}:result,{status:error?400:200,headers});
  }};
}
export default createMuseEntry();
