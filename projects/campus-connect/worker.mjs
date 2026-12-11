import {parseAttachment,extractDocxImages} from './attachments.mjs';
import {noticeSources, ncwuList, ncwuArticle, ncwuCalendar} from './ncwu.mjs';
import {Campus, configured} from './upstream.mjs';
import {CampusError} from './shared.mjs';
import {homeworkPage} from './homework.mjs';
import {page} from './page.mjs';
import {testImagePng} from './test-image.mjs';

const string = (maxLength = 150) => ({type:'string',minLength:1,maxLength});
const integer = (minimum, maximum) => ({type:'integer',minimum,maximum});
const course = string();
const homeworkKey = {course,index:integer(1,10000)};
const homeworkPaging = {...homeworkKey,offset:integer(0,10000),limit:integer(1,20)};
async function selectedHomework(client,args) {
  const target = await client.course(args.course);
  const item = (await client.homework(target))[args.index-1];
  if (!item) throw new CampusError('作业序号超出范围。');
  return {target,item};
}
async function readHomework(client,args) {
  const {item} = await selectedHomework(client,args);
  return client.homeworkRead(item);
}
const noticeSource = {type:'string',enum:Object.keys(noticeSources)};
const publicOperations = {
  list_ncwu_notices: (a,f) => ncwuList(a.source,a.page ?? 1,a.keyword,1,f),
  search_ncwu_notices: (a,f) => ncwuList(a.source,a.page ?? 1,a.keyword,a.pages ?? 2,f),
  get_ncwu_notice: (a,f) => ncwuArticle(a.url,f),
  get_ncwu_calendar: (a,f) => ncwuCalendar(f),
};
const attachmentKey = {...homeworkKey,attachment_id:string(24)};
const attachmentArgs = ['course','index','attachment_id'];
const sessionTtl = 10 * 60 * 1000;
const mcpContentKey = Symbol('mcp-content');
const withMcpContent = content => ({[mcpContentKey]:content});
function imageBase64(bytes) {
  let binary='';
  for (let offset=0;offset<bytes.length;offset+=0x8000) {
    binary+=String.fromCharCode(...bytes.subarray(offset,offset+0x8000));
  }
  return btoa(binary);
}
const definitions = [
  ['list_homework_attachments','列出学习通向本人显示的教师题目附件和本人提交附件。未提交作业只查询教师题目附件。',{...homeworkKey},['course','index'],
    async (c,a) => {
      const {item} = await selectedHomework(c,a);
      const {files,evidence,submissionScope} = await c.homeworkAttachmentList(item,true);
      return {title:item.title,...evidence,...(submissionScope ? {submission_status:submissionScope} : {}),items:files.map(f=>({attachment_id:f.id,name:f.name,format:f.format,source:f.source,
        downloadable:!f.unavailable,download_status:f.download_status}))};
    }],
  ['download_homework_attachment','验证本人作业附件并返回仅站点所有者可使用的下载链接。',attachmentKey,attachmentArgs,
    async (c,a,{origin}) => {
      const {target,item} = await selectedHomework(c,a);
      const file = await c.homeworkAttachmentEntry(item,a.attachment_id);
      const query = new URLSearchParams({course:target.id,index:a.index,attachment_id:a.attachment_id});
      return {name:file.name,size_bytes:null,download_url:new URL('/api/homework-attachment?'+query,origin).href};
    }],
  ['parse_homework_attachment','分页读取本人可访问的作业附件。DOCX 按段、PDF 按页、TXT/CSV/PY 按行。offset 从 0 开始，最多读取 5 项。',{...attachmentKey,offset:integer(0,10000),limit:integer(1,5)},attachmentArgs,
    async (c,a) => {
      const {item} = await selectedHomework(c,a);
      return parseAttachment(await c.homeworkAttachment(item,a.attachment_id),a.offset??0,a.limit??5);
    }],
  ['get_homework_attachment_images','从本人有权访问的 DOCX 作业附件提取嵌入图片，通过 MCP image content blocks 返回图片，并保留图片所在段落及相邻文本上下文。此工具不执行 OCR；offset 按图片出现顺序从 0 开始，limit 最多 2 张。',{...attachmentKey,offset:integer(0,10000),limit:integer(1,2)},attachmentArgs,
    async (c,a) => {
      const {item} = await selectedHomework(c,a);
      const extracted = await extractDocxImages(await c.homeworkAttachment(item,a.attachment_id),a.offset??0,a.limit??2);
      const content=[{type:'text',text:JSON.stringify({
        name:extracted.name,format:extracted.format,unit:extracted.unit,total:extracted.total,
        offset:extracted.offset,next_offset:extracted.next_offset,status:extracted.status,
      })}];
      for (const item of extracted.items) {
        const {image_index,paragraph_index,text_paragraph_number,context,context_before,context_after,
          filename,mimeType,status} = item;
        content.push({type:'text',text:JSON.stringify({
          image_index,paragraph_index,text_paragraph_number,context,context_before,context_after,
          filename,mimeType,status,
        })});
        const image=extracted.images.find(value=>value.image_index===image_index);
        if (image) content.push({type:'image',mimeType:image.mimeType,data:imageBase64(image.bytes)});
      }
      return withMcpContent(content);
    }],
  ['list_ncwu_notices','查看华水公开公告。source 可选 school 学校官网、academic 教务处、student 学生工作处、jianghuai 江淮校区。page 是官网页号。',
    {source:noticeSource,page:integer(1,10),keyword:string()},[],publicOperations.list_ncwu_notices],
  ['search_ncwu_notices','按标题和官网列表摘要搜索华水公开公告。pages 指每个栏目扫描的页数。',
    {source:noticeSource,page:integer(1,10),pages:integer(1,3),keyword:string()},['keyword'],publicOperations.search_ncwu_notices],
  ['get_ncwu_notice','读取华水公开公告正文及学校官网附件链接。url 使用公告列表返回的链接。',
    {url:string(350)},['url'],publicOperations.get_ncwu_notice],
  ['get_ncwu_calendar','读取教务处学校校历页面以及各学年的附件链接。',{},[],publicOperations.get_ncwu_calendar],
  ['get_homework_peer_review','验证本人作业互评入口并读取该条目的互评状态。index 使用作业列表中标为互评的序号。',homeworkKey,['course','index'],
    async (c,a) => {
      const {target,item} = await selectedHomework(c,a);
      return c.homeworkReview(target,item);
    }],
  ['list_homework_questions','分页查看本人已交作业的题干、题型、选项、图片、公式及分值。',homeworkPaging,['course','index'],
    async (c,a) => {
      const {metadata,questions} = await readHomework(c,a);
      return {homework:metadata,...homeworkPage(questions.map(({student_answer,published_answer,grading,...question}) => question),a.offset,a.limit)};
    }],
  ['list_homework_answers','分页查看学习通显示的本人作答记录。',homeworkPaging,['course','index'],
    async (c,a) => {
      const {metadata,questions} = await readHomework(c,a);
      const answers = questions.filter(q => q.student_answer?.text || q.student_answer?.images.length || q.student_answer?.formulas.length);
      const pending = /^(?:待批阅|已提交)$/.test(metadata.status);
      const attempt_scope = pending ? (answers.length ? '学习通显示的本人已提交作答' : '当前可读取的页面未提供可确认的本人作答正文，附件请单独查询') :
        '当前成绩页显示的本人作答';
      return {homework:metadata,attempt_scope,...homeworkPage(answers.map(q => ({number:q.number,answer:q.student_answer})),a.offset,a.limit)};
    }],
  ['list_published_homework_answers','分页查看学习通成绩页已经显示的正确答案和参考答案。',homeworkPaging,['course','index'],
    async (c,a) => {
      const {metadata,questions} = await readHomework(c,a);
      return {homework:metadata,...homeworkPage(questions.filter(q => q.published_answer)
        .map(q => ({number:q.number,answer:q.published_answer})),a.offset,a.limit)};
    }],
  ['get_homework_grading','分页查看本人的得分、判分和老师在成绩页显示的评语。',homeworkPaging,['course','index'],
    async (c,a) => {
      const {metadata,questions} = await readHomework(c,a);
      return {homework:metadata,...homeworkPage(questions.map(q => ({number:q.number,points:q.points,...q.grading})),a.offset,a.limit)};
    }],
  ['search_homework_mistakes','按题干关键词在指定作业的本人错题及部分得分题中检索。', {...homeworkPaging,keyword:string()},['course','index'],
    async (c,a) => {
      const {metadata,questions} = await readHomework(c,a);
      const wrong = questions.filter(q => ['incorrect','partial'].includes(q.grading.verdict));
      const matches = wrong.filter(q => !a.keyword || q.stem.toLowerCase().includes(a.keyword.toLowerCase()));
      return {homework:metadata,...homeworkPage(matches.map(({published_answer,student_answer,...q}) => q),a.offset,a.limit)};
    }],
  ['connection_status', '检查校园通授权配置。verify 为 true 时实际验证学习通账号会话。', {verify:{type:'boolean'}}, [],
    async () => ({authorization:'verified', connection:'connected'})],
  ['list_courses', '列出本人学习通课程，含课程 ID 和老师。', {}, [],
    async c => (await c.courses()).map(({id,name,teacher}) => ({id,name,teacher}))],
  ['get_schedule', '查看指定教学周的课表，未指定时查看当前周，日期按北京时间。', {week:integer(1,30)}, [],
    (c,a) => c.schedule(a.week)],
  ['list_homework', '列出指定课程的作业和状态，可查询截止时间。用 offset 分页，普通查询每页最多 20 份，含截止时间时最多 8 份。', {course,offset:integer(0,9999),limit:integer(1,20),include_deadlines:{type:'boolean'}}, ['course'],
    async (c,a) => {
      const target = await c.course(a.course);
      const all = await c.homework(target);
      const start = a.offset ?? 0;
      const pageLimit = a.include_deadlines ? Math.min(a.limit ?? 8,8) : a.limit ?? 10;
      const selected = all.slice(start,start+pageLimit);
      const items = [];
      for (let offset=0;offset<selected.length;offset+=3) {
        const batch = selected.slice(offset,offset+3).map(async ({url,...item})=>{
          if (!a.include_deadlines) return item;
          try {
            const detail = await c.deadlineClient().detail({url,...item},target);
            return {...item,deadline:detail.deadline};
          } catch (error) {
            if (error instanceof CampusError && error.code==='session_expired') throw error;
            return {...item,deadline:null,deadline_error:message(error)};
          }
        });
        const settled = await Promise.allSettled(batch);
        const failure = settled.find(entry=>entry.status==='rejected');
        if (failure) throw failure.reason;
        items.push(...settled.map(entry=>entry.value));
      }
      return {course:target.name,items,total:all.length,next_offset:start+items.length<all.length ? start+items.length:null, timezone:'Asia/Shanghai'};
    }],
  ['get_homework_detail','查看单份作业的题量、满分、时间及得分。index 为作业列表中的序号。', {course,index:integer(1,10000)}, ['course','index'],
    async (c,a) => {
      const target = await c.course(a.course);
      const items = await c.homework(target);
      return c.detail(items[a.index-1],target,true);
    }],
  ['list_exams','查询本人考试安排及状态。', {}, [], c => c.exams()],
  ['get_progress','查询指定课程的学习任务点进度。', {course}, ['course'],
    async (c,a) => c.chapters(await c.course(a.course),false)],
  ['list_chapters','查询课程章节与任务点状态。', {course}, ['course'],
    async (c,a) => c.chapters(await c.course(a.course),true)],
  ['list_notices','查询通知标题、时间及摘要，可按关键词与未读状态筛选。', {limit:integer(1,50),unread_only:{type:'boolean'},keyword:string()}, [],
    (c,a) => c.notices(a.limit ?? 20,a.unread_only ?? false,a.keyword ?? '')],
  ['list_materials','列出指定课程的资料和文件夹。可通过文件夹名称或路径逐层查看。', {course,folder:string(300)}, ['course'],
    async (c,a) => {
      const target = await c.course(a.course);
      let items = await c.materials(target);
      const parts = a.folder?.split('/').filter(Boolean) ?? [];
      if (parts.length > 6) throw new CampusError('文件夹路径最多六层。');
      for (const part of parts) {
        const folders = items.filter(n => n.type === 'afolder' && n.name === part);
        if (folders.length !== 1) throw new CampusError('文件夹不存在或名称重复。');
        items = await c.materials(target,folders[0].id,folders[0].enc);
      }
      return items.map(({name,type}) => ({name,type}));
    }],
  ['find_materials','按文件或文件夹名称搜索课程资料。', {course,keyword:string(),max_depth:integer(1,5)}, ['course','keyword'],
    async (c,a) => c.search(await c.course(a.course),a.keyword,a.max_depth ?? 2)],
];
definitions.push([
  'test_mcp_image_content',
  '仅测试环境提供：返回一张合成测试图片，用于确认 MCP 客户端是否接收并理解 image content block。图片中有红色正方形和蓝色圆形。不会访问学习通或任何私人数据。',
  {},[],
  async () => withMcpContent([
    {type:'text',text:JSON.stringify({test:'mcp-image-content',expected_visual:'red square and blue circle',note:'Synthetic fixture only; no personal data.'})},
    {type:'image',mimeType:'image/png',data:testImagePng},
  ])
]);
const operations = new Map(definitions.map(([name,description,properties,required,run]) => [name,{
  schema:{name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},
    annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:true}},run
}]));
const headers = {'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
const json = (value, status = 200) => Response.json(value,{status,headers});
function valid(args,{properties,required}) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return false;
  return required.every(key => Object.hasOwn(args,key)) && Object.entries(args).every(([key,value]) => {
    if (!Object.hasOwn(properties,key)) return false;
    const p = properties[key];
    if (p.enum) return p.enum.includes(value);
    if (p.type === 'boolean') return typeof value === 'boolean';
    if (p.type === 'integer') return Number.isInteger(value) && value>=p.minimum && value<=p.maximum;
    return typeof value === 'string' && value.trim().length>=p.minLength && value.length<=p.maxLength;
  });
}
const message = error => error instanceof CampusError ? error.message : '学习通连接失败或响应格式有变，请稍后重试。';
export function createWorker(fetcher = fetch) {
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
    const client = new Campus(fetcher,budget);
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
    const fresh = cached ? new Campus(fetcher,budget) : client;
    await fresh.login(env);
    const entry = {snapshot:fresh.snapshot(),expires:Date.now()+sessionTtl};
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
    if (name === 'test_mcp_image_content') {
      if (env.MCP_IMAGE_TEST_MODE !== 'true') throw new CampusError('测试工具仅在独立图片验证环境启用。');
      return op.run(normalized);
    }
    if (Object.hasOwn(publicOperations,name)) {
      const data = await op.run(normalized,fetcher);
      if (data.sources?.length && data.sources.every(source=>source.error)) throw new CampusError(data.sources[0].error);
      return data;
    }
    return withCampus(env,context,client=>op.run(client,normalized,context),name==='connection_status');
  }
  return {async fetch(request,env) {
    const url = new URL(request.url);
    const {origin,pathname:path} = url;
    const userId = request.headers.get('oai-authenticated-user-id')?.trim();
    const allowedUsers = typeof env.ALLOWED_USER_IDS==='string' ? env.ALLOWED_USER_IDS.split(',').map(id=>id.trim()).filter(Boolean) : [];
    const signedIn = Boolean(userId && allowedUsers.includes(userId));
    const context = {origin,userId};
    const denied = allowedUsers.length ? '仅允许已配置的校园通所有者访问。' :
      '校园通尚未配置所有者白名单，请在 Sites 安全设置中配置 ALLOWED_USER_IDS。';
    if (path === '/health' && request.method === 'GET' && env.MCP_IMAGE_TEST_MODE === 'true') {
      return json({ok:true,service:'campus-connect-image-content-test',mode:'synthetic-only',private_data:false});
    }
    if (path === '/health' && request.method === 'GET' && env.MCP_IMAGE_TEST_MODE === 'true') {
      return json({ok:true,service:'campus-connect-image-content-test',mode:'synthetic-only',private_data:false});
    }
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
        const file = await withCampus(env,context,async client=>{
          const {item} = await selectedHomework(client,args);
          return client.homeworkAttachment(item,args.attachment_id);
        });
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
    if (method === 'tools/list') {
      const tools = env.MCP_IMAGE_TEST_MODE === 'true' ? [operations.get('test_mcp_image_content').schema] :
        [...operations.values()].filter(op => op.schema.name !== 'test_mcp_image_content').map(op => op.schema);
      return result({tools});
    }
    if (method !== 'tools/call') return rpcError(id,-32601,'Method not found');
    const syntheticTestCall = env.MCP_IMAGE_TEST_MODE === 'true' && params?.name === 'test_mcp_image_content';
    if (!signedIn && !syntheticTestCall) return rpcError(id,-32001,'Sign-in required');
    try {
      const data = await invoke(params?.name,params?.arguments ?? {},env,context);
      const content=data?.[mcpContentKey];
      if (content) {
        const serialized=JSON.stringify(content);
        if (serialized.length>4_500_000) throw new CampusError('图片结果过大，请缩小图片分页范围。');
        return result({content});
      }
      const text = JSON.stringify(data);
      if (text.length > 120000) throw new CampusError('查询结果过大，请缩小范围。');
      return result({content:[{type:'text',text}]});
    } catch (error) { return result({isError:true,content:[{type:'text',text:message(error)}]}); }
  }};
}
export default createWorker();
