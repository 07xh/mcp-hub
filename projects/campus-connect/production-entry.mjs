import {createCampusEntry} from './standard-entry.mjs';
import {createStandardWorker} from './standard-mcp.mjs';
import {createUnifiedEntry} from './shared-oauth/entry.mjs';
const origin='https://campus.0701000.xyz';
const worker=createStandardWorker();
const old=createCampusEntry({worker});
const legacy={
  fetch(request,env,ctx) {
    return old.fetch(request,new URL(request.url).origin===origin
      ? {...env,CAMPUS_MCP_ORIGIN:origin,OAUTH_KV:env.DOMAIN_OAUTH}
      : env,ctx);
  }
};
export default createUnifiedEntry({
  cfg:{origin,scope:'campus:read',title:'校园通',
    description:'查询本人已授权的校园资料，保持只读。',
    owner:'campus-owner',kv:'DOMAIN_OAUTH',hash:'CAMPUS_MCP_PAIR_SHA256',
    until:'CAMPUS_MCP_PAIR_UNTIL',originVar:'CAMPUS_MCP_ORIGIN',
    privateVar:'CAMPUS_ALLOW_PRIVATE',token:'CAMPUS_MCP_TOKEN',attachment:true},
  legacy,api:(request,env,ctx)=>worker.fetch(request,env,ctx.props)
});
