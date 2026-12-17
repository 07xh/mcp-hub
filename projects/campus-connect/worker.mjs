import {Campus, configured} from './upstream.mjs';
import {CampusError, message} from './shared.mjs';
import {selectedHomework} from './homework-service.mjs';
import {attachmentArgs, attachmentKey, operations, valid} from './tools.mjs';
import {page} from './page.mjs';

export {makeImageAttachmentId, parseCompatibleAttachment} from './tools.mjs';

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
  let sessionSalt;
  async function withCampus(env,context,run,verify = false) {
    if (!configured(env)) throw new CampusError('请在 Sites 安全设置中配置学习通授权。');
    sessionSalt ??= crypto.randomUUID();
    const credentials = JSON.stringify([sessionSalt,env.CHAOXING_PHONE,env.CHAOXING_PASSWORD]);
    const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(credentials));
    const key = JSON.stringify([context.origin,context.userId,Array.from(new Uint8Array(digest))]);
    const now = Date.now();
    for (const [id,entry] of sessions) if (entry.expires<=now) sessions.delete(id);
    const cached = sessions.get(key);
    const budget = {remaining:45};
    const client = new Campus(fetcher,budget,cached?.navigation);
    if (cached) {
      if (client.restore(cached.snapshot)) {
        try {
          if (verify) await client.verifySession();
          return await run(client);
        } catch (error) {
          if (!(error instanceof CampusError) || error.code!=='session_expired') throw error;
        }
      }
      if (sessions.get(key)===cached) sessions.delete(key);
    }
    const navigation = {workRoutes:new Map()};
    const fresh = new Campus(fetcher,budget,navigation);
    await fresh.login(env);
    const entry = {snapshot:fresh.snapshot(),navigation,expires:Date.now()+sessionTtl};
    sessions.set(key,entry);
    if (sessions.size>16) sessions.delete(sessions.keys().next().value);
    try { return await run(fresh); }
    catch (error) {
      if (error instanceof CampusError && error.code==='session_expired' && sessions.get(key)===entry) sessions.delete(key);
      throw error;
    }
  }
  async function invoke(name,args,env,context) {
    const op = operations.get(name);
    if (!op || !valid(args,op.schema.inputSchema)) throw new CampusError('工具名称或参数无效。','invalid_argument');
    if (name === 'connection_status' && !args.verify) return {
      authorization:configured(env) ? 'configured' : 'missing',connection:'untested'
    };
    const normalized = Object.fromEntries(Object.entries(args).map(([k,v]) => [k,typeof v === 'string' ? v.trim() : v]));
    if (op.public) {
      const data = await op.run(normalized,fetcher);
      if (data.sources?.length && data.sources.every(source=>source.error)) throw new CampusError(data.sources[0].error);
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
  return {invoke,attachment};
}

export function createWorker(fetcher = fetch) {
  const {invoke,attachment}=createCampusService(fetcher);
  return {async fetch(request,env) {
    const url = new URL(request.url);
    const {origin,pathname:path} = url;
    const userId = request.headers.get('oai-authenticated-user-id')?.trim();
    const allowedUsers = typeof env.ALLOWED_USER_IDS==='string' ? env.ALLOWED_USER_IDS.split(',').map(id=>id.trim()).filter(Boolean) : [];
    const signedIn = Boolean(userId && allowedUsers.includes(userId));
    const context = {origin,userId};
    const denied = allowedUsers.length ? '仅允许已配置的校园通所有者访问。' :
      '校园通尚未配置所有者白名单，请在 Sites 安全设置中配置 ALLOWED_USER_IDS。';
    if (path === '/' && request.method === 'GET') {
      if (!signedIn) return json({error:denied},401);
      return new Response(page,{headers:{...headers,'content-type':'text/html; charset=utf-8',
        'content-security-policy':"default-src 'none'; connect-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"}});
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
    if (path !== '/mcp' || request.method !== 'POST') return json({error:'页面不存在。'},404);
    const rpcError = (id, code, message) => json({jsonrpc:'2.0',id,error:{code,message}});
    let rpc;
    try {
      const body = await request.text();
      if (body.length > 16384) return rpcError(null,-32600,'Request too large');
      rpc = JSON.parse(body);
    } catch { return rpcError(null,-32700,'Parse error'); }
    if (!rpc || rpc.jsonrpc !== '2.0' || typeof rpc.method !== 'string') return rpcError(null,-32600,'Invalid request');
    const {id = null, method, params} = rpc;
    const result = value => json({jsonrpc:'2.0',id,result:value});
    if (method === 'server/discover') return result({supportedVersions:['2026-07-28'],capabilities:{tools:{}}});
    if (method === 'tools/list') return result({tools:[...operations.values()].map(op => op.schema)});
    if (method !== 'tools/call') return rpcError(id,-32601,'Method not found');
    if (!signedIn) return rpcError(id,-32001,'Sign-in required');
    try {
      const data = await invoke(params?.name,params?.arguments ?? {},env,context);
      return result({content:toMcpContent(data)});
    } catch (error) { return result({isError:true,content:[{type:'text',text:message(error)}]}); }
  }};
}
export default createWorker();
