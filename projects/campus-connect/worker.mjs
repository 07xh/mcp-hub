import {utilities} from './utilities.mjs';
import {Campus, configured} from './upstream.mjs';
import {CampusError, message, readBoundedText} from './shared.mjs';
import {selectedHomework} from './homework-service.mjs';
import {attachmentArgs, attachmentKey, operations, valid, parseCompatibleAttachment} from './tools.mjs';
import {page} from './page.mjs';
import {icons} from './chat/icon.mjs';
import {template,legacyUris,toolDescriptor,toolResult,widgetResource} from './chat/server.mjs';

export {makeImageAttachmentId, parseCompatibleAttachment} from './tools.mjs';

const serverVersion='2026-07-28';
const capabilities = {
  tools:{},
  resources:{},
  extensions:{'io.modelcontextprotocol/ui':{mimeTypes:[template.mimeType]}}
};
const serverInfo={name:'campus-connect',title:'校园通',version:'1.2.0',icons};
const descriptors = [...operations.values()].map(({schema}) => toolDescriptor(schema));
const metaPrefix='io.modelcontextprotocol/';
const isRecord=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);

const sessionTtl = 10 * 60 * 1000;

const headers = {'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
const json = (value, status = 200) => Response.json(value,{status,headers});
export function toMcpContent(data) {
  const serialized = JSON.stringify(data);
  if (serialized.length > 120000) throw new CampusError('查询结果过大，请缩小范围。');
  const images = Array.isArray(data?._mcp_images) ? data._mcp_images : [];
  if (!images.length) return [{type:'text',text:serialized}];
  const textData = {...data};
  delete textData._mcp_images;
  return [{type:'text',text:JSON.stringify(textData)},...images];
}

export function createCampusService(fetcher = fetch) {
  // Cache only request-independent data. Each operation owns its own cookie jar.
  const sessions = new Map();
  const inFlightLogins = new Map();
  const cooldown = new Map();
  const active = new Map();
  let sessionSalt;
  let sequence=0;
  const expiredError=error=>error instanceof CampusError&&(error.code==='session_expired'||error.sessionExpired===true||error.sessionInvalidated===true);
  const throttledError=error=>error instanceof CampusError&&['upstream_rate_limited','upstream_captcha'].includes(error.code);
  async function withCampus(env,context,run,verify = false) {
    if (!configured(env)) throw new CampusError('请在 Sites 安全设置中配置学习通授权。','authorization_missing');
    sessionSalt ??= crypto.randomUUID();
    const credentials = JSON.stringify([sessionSalt,env.CHAOXING_PHONE,env.CHAOXING_PASSWORD]);
    const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(credentials));
    const accountKey=Array.from(new Uint8Array(digest)).join(',');
    const key = JSON.stringify([context.origin,context.userId,accountKey]);
    const now = Date.now();
    const stamp=++sequence;
    for (const [id,entry] of sessions) if (entry.expires<=now) sessions.delete(id);
    for (const [id,entry] of cooldown) if(entry.until<=now) cooldown.delete(id);
    const cooling=cooldown.get(accountKey);
    if(cooling) throw new CampusError(cooling.message,cooling.code);
    if((active.get(accountKey)??0)>=4) throw new CampusError('学习通查询过于频繁，请稍后重试。','local_busy');
    active.set(accountKey,(active.get(accountKey)??0)+1);
    const lifetime=AbortSignal.timeout(45000);
    const opSignal=context.signal?AbortSignal.any([context.signal,lifetime]):lifetime;
    const fetchFor=(signal)=>(url,init)=>fetcher(url,{...init,signal:init?.signal?AbortSignal.any([signal,init.signal]):signal});
    function rememberFailure(error,login=false){
      if (!login&&!throttledError(error)) return;
      const code=error instanceof CampusError ? error.code??'upstream_login_failed':'upstream_unavailable';
      cooldown.set(accountKey,{until:Date.now()+60000,code,message:message(error)});
      if(cooldown.size>32) cooldown.delete(cooldown.keys().next().value);
    }
    async function freshSession(){
      if(inFlightLogins.has(key)) return inFlightLogins.get(key);
      const job=(async()=>{
        const navigation={workRoutes:new Map()};
        const fresh=new Campus(fetchFor(AbortSignal.timeout(25000)),{remaining:8},navigation);
        try { await fresh.login(env); }
        catch(error){rememberFailure(error,true);throw error;}
        const entry={snapshot:fresh.snapshot(),navigation,expires:Date.now()+sessionTtl,stamp:0};
        sessions.set(key,entry);
        if(sessions.size>16) sessions.delete(sessions.keys().next().value);
        return entry;
      })();
      inFlightLogins.set(key,job);
      try { return await job; }
      finally { if(inFlightLogins.get(key)===job) inFlightLogins.delete(key); }
    }
    try {
      let entry=sessions.get(key);
      const budget={remaining:45};
      for(let attempt=0;attempt<2;attempt++){
        opSignal.throwIfAborted();
        if(!entry) entry=await freshSession();
        opSignal.throwIfAborted();
        const client=new Campus(fetchFor(opSignal),budget,entry.navigation);
        if(!client.restore(entry.snapshot)){
          if(sessions.get(key)===entry)sessions.delete(key);
          entry=null;
          continue;
        }
        try {
          if(verify)await client.verifySession();
          const value=await run(client);
          if(value?.session_invalidated===true&&sessions.get(key)===entry)sessions.delete(key);
          if(value?.upstream_rate_limited===true) rememberFailure(new CampusError('学习通访问过于频繁，请稍后重试。','upstream_rate_limited'));
          if(sessions.get(key)===entry&&stamp>=entry.stamp){
            entry.snapshot=client.snapshot();
            entry.stamp=stamp;
            entry.expires=Date.now()+sessionTtl;
          }
          return value;
        }catch(error){
          if(expiredError(error)&&sessions.get(key)===entry)sessions.delete(key);
          rememberFailure(error);
          if(!context.noReplay&&attempt===0&&error instanceof CampusError&&error.code==='session_expired'){
            entry=sessions.get(key);
            continue;
          }
          throw error;
        }
      }
      throw new CampusError('学习通会话未能建立，请稍后重试。','session_expired');
    }finally{
      const remaining=(active.get(accountKey)??1)-1;
      if(remaining>0)active.set(accountKey,remaining);else active.delete(accountKey);
    }
  }
  async function invoke(name,args,env,context) {
    const op = operations.get(name);
    if (!op || !valid(args,op.schema.inputSchema)) throw new CampusError('工具名称或参数无效。','invalid_argument');
    if (name === 'connection_status' && !args.verify) return {
      authorization:configured(env) ? 'configured' : 'missing',connection:'untested',
      utilities:context.userId && context.userId===env.YKT_USER_ID && env.YKT_TOKEN ? (env.YKT_REFRESH && env.YKT_KEY && env.BUCKET ? 'auto_refresh_configured' : 'configured') : 'unbound',
      jwmis:context.userId && context.userId===env.NCWU_OWNER_ID?.trim() && env.NCWU_STUDENT_ID ? 'bound' : 'unbound'
    };
    const normalized = Object.fromEntries(Object.entries(args).map(([k,v]) => [k,typeof v === 'string' ? v.trim() : v]));
    if (name==='get_dorm_electricity' || name==='list_water_trades')
      return utilities(name,normalized,env,context.userId,fetcher);
    if (op.jwmis) {
      if (!context.userId || context.userId !== env.NCWU_OWNER_ID?.trim())
        throw new CampusError('青果教务尚未为当前账号绑定，请联系站点所有者。');
      return op.run(normalized,fetcher,{NCWU_STUDENT_ID:env.NCWU_STUDENT_ID,NCWU_SCHOOL_CODE:env.NCWU_SCHOOL_CODE});
    }
    if (op.public) {
      const data = await op.run(normalized,fetcher);
      if (!data.items?.length && data.sources?.length && data.sources.every(source=>source.error)) throw new CampusError(data.sources[0].error);
      return data;
    }
    return withCampus(env,context,client=>op.run(client,normalized,{...context,env}),name==='connection_status');
  }
  async function attachment(args,env,context) {
    if (!valid(args,{properties:attachmentKey,required:attachmentArgs})) throw new CampusError('附件参数无效。','invalid_argument');
    return withCampus(env,context,async client=>{
      const {item} = await selectedHomework(client,args);
      return client.homeworkAttachment(item,args.attachment_id);
    });
  }
  async function openHomework(args,env,context) {
    return withCampus(env,{...context,noReplay:true},async client=>{
      const {target,item}=await selectedHomework(client,args);
      if (item.title!==args.confirm_title || args.accept_timer!==true)
        throw new CampusError('请核对作业完整标题和计时风险。','invalid_argument');
      const selected={...item,teacherPage:await client.openTeacherPage(target,item)};
      // Reuse a single page for every parser, never reopen it for metadata.
      if(args.attachment_id){
        return parseCompatibleAttachment(id=>client.homeworkAttachment(selected,id),args);
      }
      const {metadata,questions,question_access,question_access_note}=await client.homeworkQuestionList(target,selected);
      const question_set=await verifyQuestionSet(target.id,item,questions,args.question_set);
      const {files,attachmentTotal,attachmentsTruncated}=await client.homeworkAttachmentList(selected);
      const offset=args.offset??0;
      const items=questions.slice(offset,offset+(args.limit??10)).map(({student_answer,published_answer,grading,...q})=>q);
      return {homework:metadata,question_set,offset,question_access,question_access_note,items,total:questions.length,
        next_offset:offset+items.length<questions.length?offset+items.length:null,
        attachment_total:attachmentTotal,attachments_truncated:attachmentsTruncated,
        attachments:files.map(f=>({attachment_id:f.id,name:f.name,format:f.format,download_status:f.download_status}))};
    });
  }
  return {invoke,attachment,openHomework};
}

export function createWorker(fetcher = fetch) {
  const {invoke,attachment}=createCampusService(fetcher);
  return {async fetch(request,env) {
    const url = new URL(request.url);
    const {origin,pathname:path} = url;
    const userId = request.headers.get('oai-authenticated-user-id')?.trim();
    const allowedUsers = typeof env.ALLOWED_USER_IDS==='string' ? env.ALLOWED_USER_IDS.split(',').map(id=>id.trim()).filter(Boolean) : [];
    const signedIn = Boolean(userId && allowedUsers.includes(userId));
    if (env.CAMPUS_SITES_ORIGIN && env.CAMPUS_SITES_ORIGIN!==origin) return json({error:'站点域名未授权。'},403);
    const context = {origin,userId,signal:request.signal};
    if(path.startsWith('/api/')&&request.headers.get('sec-fetch-site')==='cross-site') return json({error:'不允许跨站请求。'},403);
    const denied = allowedUsers.length ? '仅允许已配置的校园通所有者访问。' :
      '校园通尚未配置所有者白名单，请在 Sites 安全设置中配置 ALLOWED_USER_IDS。';
    if (path === '/' && request.method === 'GET') {
      if (!signedIn) return json({error:denied},401);
      return new Response(page,{headers:{...headers,'content-type':'text/html; charset=utf-8',
        'content-security-policy':"default-src 'none'; connect-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"}});
    }
    if (path === '/api/homework-attachment' && request.method === 'GET') {
      if (!signedIn) return json({error:'仅允许已配置的校园通所有者访问。'},401);
      const query = url.searchParams;
      const args = {course:query.get('course'),index:Number(query.get('index')),attachment_id:query.get('attachment_id')};
      if (!valid(args,{properties:attachmentKey,required:attachmentArgs})) return json({error:'附件参数无效。'},400);
      try {
        const file = await attachment(args,env,context);
        const filename = encodeURIComponent(file.name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16));
        return new Response(file.bytes,{headers:{...headers,'content-type':'application/octet-stream',
          'content-disposition':"attachment; filename*=UTF-8''"+filename,
          'content-security-policy':"default-src 'none'; sandbox"}});
      } catch (error) { return json({error:message(error)},502); }
    }
    if (path === '/api/ncwu' && request.method === 'GET') {
      if (!signedIn) return json({error:'仅允许已配置的校园通所有者访问。'},401);
      const params = url.searchParams;
      const mode = params.get('mode');
      const args = {};
      const name = mode === 'calendar' ? 'get_ncwu_calendar' : mode === 'detail' ? 'get_ncwu_notice' : 'list_ncwu_notices';
      if (mode === 'detail') args.url = params.get('url');
      if (name === 'list_ncwu_notices') {
        if (params.get('source')) args.source = params.get('source');
        if (params.get('keyword')) args.keyword = params.get('keyword');
        if (params.get('page')) args.page = Number(params.get('page'));
      }
      try { return json(await invoke(name,args,env,context)); }
      catch (error) { return json({error:message(error)},error instanceof CampusError && error.code==='invalid_argument' ? 400 : 502); }
    }
    if (path === '/api/pending-homework' && request.method === 'GET') {
      if (!signedIn) return json({error:'仅允许已配置的校园通所有者访问。'},401);
      const args = {};
      const params = url.searchParams;
      if (params.has('course_offset')) {
        const offset = params.get('course_offset');
        if (!/^\d{1,5}$/.test(offset)) return json({error:'课程偏移无效。'},400);
        args.course_offset = Number(offset);
      }
      if (params.has('course_limit')) {
        const limit=params.get('course_limit');
        if (!/^\d{1,5}$/.test(limit)) return json({error:'课程数量无效。'},400);
        args.course_limit=Number(limit);
      }
      if (params.has('include_deadlines')) {
        const flag=params.get('include_deadlines');
        if (flag!=='0' && flag!=='1') return json({error:'截止时间选项无效。'},400);
        args.include_deadlines = flag==='1';
      }
      try { return json(await invoke('list_pending_homework',args,env,context)); }
      catch (error) { return json({error:message(error)},error instanceof CampusError && error.code==='invalid_argument' ? 400 : 502); }
    }
    if (path === '/api/status' && request.method === 'GET') {
      if (!signedIn) return json({error:'仅允许已配置的校园通所有者访问。'},401);
      return json(await invoke('connection_status',{},env,context));
    }
    if (path === '/api/test' && request.method === 'POST') {
      if (!signedIn) return json({error:'仅允许已配置的校园通所有者访问。'},401);
      if (request.headers.get('origin') !== origin) return json({error:'请从校园通页面发起测试。'},403);
      try { return json(await invoke('connection_status',{verify:true},env,context)); }
      catch (error) { return json({authorization:configured(env) ? 'configured' : 'missing',connection:'failed',error:message(error)},configured(env) ? 502 : 409); }
    }
    if (path !== '/mcp') return json({error:'页面不存在。'},404);
    if(request.method!=='POST') return new Response(null,{status:405,headers:{...headers,allow:'POST'}});
    const statedOrigin=request.headers.get('origin');
    if((statedOrigin!==null&&statedOrigin!==origin)||request.headers.get('sec-fetch-site')==='cross-site')return json({error:'不允许跨站请求。'},403);
    if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')??''))return json({error:'Expected application/json'},415);
    const rpcError=(id,code,message,status=200,data)=>json({jsonrpc:'2.0',id,error:{code,message,...(data?{data}:{})}},status);
    let rpc;
    try { rpc=JSON.parse(await readBoundedText(request,16384,{fatal:true})); }
    catch(error){return error?.code==='response_too_large'?rpcError(null,-32600,'Request too large',413):rpcError(null,-32700,'Parse error',400);}
    if (!isRecord(rpc)||rpc.jsonrpc!=='2.0'||typeof rpc.method!=='string')return rpcError(null,-32600,'Invalid request',400);
    const {id,method,params}=rpc;
    if(id!==undefined&&typeof id!=='string'&&!Number.isSafeInteger(id))return rpcError(null,-32600,'Invalid request ID',400);
    const mirror=request.headers.get('mcp-protocol-version');
    const meta=params?._meta;
    const bodyVersion=meta?.[metaPrefix+'protocolVersion'];
    const methodHeader=request.headers.get('mcp-method');
    const nameHeader=request.headers.get('mcp-name');
    const needsName=method==='tools/call';
    // Keep only the original Sites no-envelope route for its installed client.
    const strict=mirror!==null||methodHeader!==null||nameHeader!==null||bodyVersion!==undefined;
    if(strict){
      if((mirror!==null&&mirror!==serverVersion)||(bodyVersion!==undefined&&bodyVersion!==serverVersion))
        return rpcError(id??null,-32022,'Unsupported protocol version',400,{supported:[serverVersion]});
      const discoverWithoutVersion=method==='server/discover'&&bodyVersion===undefined;
      if(mirror!==serverVersion||methodHeader!==method||(!discoverWithoutVersion&&bodyVersion!==serverVersion)||
        (needsName ? (typeof params?.name!=='string'||nameHeader!==params.name) : nameHeader!==null))
        return rpcError(id??null,-32020,'Invalid protocol envelope or mirror headers',400);
      const clientInfo=meta?.[metaPrefix+'clientInfo'];
      if(clientInfo!==undefined&&(!isRecord(clientInfo)||typeof clientInfo.name!=='string'||typeof clientInfo.version!=='string'))
        return rpcError(id??null,-32020,'Invalid client metadata',400);
    }
    if(method==='notifications/initialized')return new Response(null,{status:202,headers});
    if(id===undefined)return new Response(null,{status:202,headers});
    const result=(value,cache=false)=>json({jsonrpc:'2.0',id,result:{
      resultType:'complete',...value,...(cache?{ttlMs:0,cacheScope:'private'}:{}),
      _meta:{...value._meta,[metaPrefix+'serverInfo']:serverInfo},
    }});
    if(method==='server/discover')return result({supportedVersions:[serverVersion],capabilities,serverInfo},true);
    if(method==='initialize') {
      const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];
      return result({protocolVersion:versions.includes(params?.protocolVersion)?params.protocolVersion:versions[0],
        capabilities,serverInfo});
    }
    if(method==='ping')return result({});
    if(method==='tools/list')return result({tools:descriptors},true);
    if(method==='resources/list')return result({resources:[template]});
    if(method==='resources/templates/list')return result({resourceTemplates:[]});
    if(method==='resources/read') {
      if(params?.uri!==template.uri && !legacyUris.has(params?.uri))return rpcError(id,-32002,'未找到该资源。');
      console.info('Campus inline UI resource served');
      return result({contents:[{...widgetResource(),uri:params.uri}],ttlMs:300000,cacheScope:'public'});
    }
    if(method!=='tools/call')return rpcError(id,-32601,'Method not found');
    if(!signedIn)return rpcError(id,-32001,'Sign-in required',strict?401:200);
    if(!isRecord(params)||typeof params.name!=='string'||(Object.hasOwn(params,'arguments')&&!isRecord(params.arguments)))
      return rpcError(id,-32602,'Invalid tool parameters',strict?400:200);
    if(strict&&!operations.has(params.name))return rpcError(id,-32602,'Unknown tool',400);
    try {
      const args = params.arguments ?? {};
      const data = await invoke(params.name,args,env,context);
      return result(toolResult(params.name,args,data,toMcpContent(data)));
    } catch(error) {
      const code=error instanceof CampusError?error.code??'upstream_failure':'upstream_failure';
      return result({isError:true,content:[{type:'text',text:message(error)}],_meta:{'campus/errorCode':code}});
    }
  }};
}
export default createWorker();

export async function verifyQuestionSet(course,item,questions,expected) {
  const work=[...new URL(item.url).searchParams].find(([k])=>k.toLowerCase()==='workid')?.[1];
  const data=JSON.stringify([course,work,item.title,questions]);
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data));
  const key=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
  if(expected!==undefined && expected!==key)
    throw new CampusError('作业、题面或选项顺序已变化，请停止拼接并从首页重新核对。','question_set_changed');
  return key;
}
