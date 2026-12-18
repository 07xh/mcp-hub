import {createCampusEntry} from './standard-entry.mjs';
import {bearerAccepted,readLimited,originHeaders,preflight} from './standard-mcp.mjs';

export function createMuseEntry(entry=createCampusEntry()){
  return {async fetch(request,bindings,ctx){
    // Never inherit Gemini credentials or its OAuth namespace.
    const env={...bindings,CAMPUS_CLIENT:'muse',CAMPUS_MCP_TOKEN:bindings.MUSE_PUBLIC_TOKEN,
      OAUTH_KV:bindings.MUSE_OAUTH_KV,CAMPUS_MCP_PAIR_SHA256:bindings.MUSE_PAIR_SHA256,
      CAMPUS_MCP_PAIR_UNTIL:bindings.MUSE_PAIR_UNTIL};
    if(bindings.MUSE_PRIVATE_TOKEN!==bindings.MUSE_PUBLIC_TOKEN &&
       await bearerAccepted(request,{CAMPUS_MCP_TOKEN:bindings.MUSE_PRIVATE_TOKEN})){
      env.CAMPUS_MCP_TOKEN=bindings.MUSE_PRIVATE_TOKEN;
      env.musePrivateBearer=true;
    }else env.musePrivateBearer=false;
    const url=new URL(request.url);
    if(!['/api/tools','/api/call'].includes(url.pathname))return entry.fetch(request,env,ctx);
    // Optional JSON bridge for clients without MCP. Same authorization and schema validation.
    const headers=originHeaders(request,env);
    if(!headers)return new Response(null,{status:403});
    if(request.method==='OPTIONS')return preflight(headers);
    const list=url.pathname==='/api/tools';
    if(request.method!==(list?'GET':'POST'))return new Response(null,{status:405,headers});
    if(!await bearerAccepted(request,env))return new Response(null,{status:401,headers});
    let params={};
    if(!list){
      if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')||''))return new Response(null,{status:415,headers});
      try{params=JSON.parse(await readLimited(request.body))}
      catch(e){return new Response(null,{status:e.tooLarge?413:400,headers})}
    }
    const h=new Headers(request.headers);
    h.set('content-type','application/json');
    h.delete('content-length');
    const response=await entry.fetch(new Request(url.origin+'/mcp',{method:'POST',headers:h,
      body:JSON.stringify({jsonrpc:'2.0',id:1,method:list?'tools/list':'tools/call',params})}),env,ctx);
    if(!response.ok)return response;
    const {error,result}=await response.json();
    return Response.json(error?{error}:result,{status:error?400:200,headers});
  }};
}
export default createMuseEntry();
