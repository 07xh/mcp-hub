import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorker,toMcpContent} from './worker.mjs';
import {Campus} from './upstream.mjs';

const session = 'MOCK-SESSION-SENTINEL';
const workUrl = 'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/task?enc=MOCK-SIGNATURE%26part%3Da';
const assignedUrl = 'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/task?enc=MOCK-SIGNATURE&courseId=1&classId=2&workId=42';
const assignedRedirect = '/mooc-ans/mooc2/work/dowork?enc=MOCK-SIGNATURE&courseId=1&classId=2&workid=42';
const cloudFrame = '<iframe class="attach-iframe" src="/ananas/common-modules/attachment/insertCloud.html" objectid="fixture-embedded" filename="课堂材料.csv"></iframe>';
const peerUrl = 'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/eval-list?courseId=1&classId=2&cpi=3&workId=4&answerId=5&enc=MOCK-SIGNATURE';
const course = '模拟课程';
const env = {ALLOWED_USER_IDS:'mock-user',CHAOXING_PHONE:'mock-phone',CHAOXING_PASSWORD:'mock-password'};
const notices = {status:true,notices:{list:[{title:'模拟通知',content:'<b>模拟正文</b>',isread:'0'}],lastPage:true}};
const pages = new Map([
  ['/base',`var uid = '1'; var fid = '42'`],
  ['/mooc2-ans/visit/courselistdata',`<a href="stucoursemiddle?courseid=1&clazzid=2&cpi=3"></a><span class="course-name" title="${course}"></span>`],
  ['/visit/stucoursemiddle','<input id="enc" value="base"><input id="workEnc" value="work"><input id="openc" value="open">'],
  ['/mooc2/work/list',`<li onclick="goTask(this);" data="${workUrl}"><p class="overHidden2 fl">模拟作业</p><p class="status fl">已完成</p></li>
    <li onclick="goTask(this);" data="https://mooc1.chaoxing.com/mooc2/work/task"><p class="overHidden2 fl">残缺条目</p></li>
    <li onclick="goTask(this);" data="${peerUrl}"><p class="overHidden2 fl">模拟互评</p><p class="status fl">已互评</p></li>
    <li onclick="goTask(this);" data="${peerUrl.replace('courseId=1','courseId=9')}"><p class="overHidden2 fl">外课程互评</p><p class="status fl">已互评</p></li>
    <li onclick="goTask(this);" data="${assignedUrl}"><p class="overHidden2 fl">未提交作业</p><p class="status fl">未交</p></li>
    <li onclick="goTask(this);" data="${assignedUrl.replace('workId=42','workId=43')}"><p class="overHidden2 fl">错误跳转作业</p><p class="status fl">未交</p></li>
    <li onclick="goTask(this);" data="${assignedUrl.replace('workId=42','workId=44')}"><p class="overHidden2 fl">双层入口作业</p><p class="status fl">待批阅</p></li>
    <li onclick="goTask(this);" data="${assignedUrl.replace('workId=42','workId=45')}"><p class="overHidden2 fl">显示已交内容的待批阅作业</p><p class="status fl">待批阅</p></li>
    ${Array.from({length:11},(_,i)=>`<li onclick="goTask(this);" data="${workUrl}"><p class="overHidden2 fl">更多作业 ${i+1}</p><p class="status fl">已完成</p></li>`).join('')}`],
  ['/mooc-ans/mooc2/work/eval-list','<h2 class="taskTitle">互评</h2><div class="dataHead"></div><div class="dataBody"><div class="dataBody_td">fixture-private-classmate</div></div>'],
  ['/mooc-ans/mooc2/work/view','作业详情 模拟作业 题量：3 满分：100 作答时间：12-07 09:00 至 12-10 12:00 得分：0 分 <div class="stuAnswerContent"><a href="https://d0.cldisk.com/report.txt?sig=MOCK-SIGNATURE">报告.txt</a></div><div class="questionLi">成绩 99 分</div>'],
  ['/exam-ans/exam/test/examcode/examlist','<tr class="dataTr"><td>1</td><td>模拟考试</td><td>12-10</td><td>90</td><td>未考</td><td></td><td></td><td>线上</td><td></td></tr>'],
  ['/mooc2-ans/mycourse/studentcourse','已完成任务点: <span>1</span>/2<div class="chapter_item" title="模拟小节"><span class="catalog_sbar">1.1</span><span class="catalog_points_yi">1</span></li>'],
  ['/mooc2-ans/coursedata/stu-datalist',`<dt onclick="toOpen('模拟讲义','pdf',4,'','','',0,0,'','MOCK-SIGNATURE'">`],
  ['/pc/curriculum/getMyLessons',JSON.stringify({result:1,data:{curriculum:{firstWeekDate:1796572800000,currentWeek:1},lessonArray:[{name:course,dayOfWeek:1,beginNumber:1,length:2}]}})],
  ['/pc/notice/getNoticeList',JSON.stringify(notices)],
]);
const post = new Set(['/pc/curriculum/getMyLessons','/pc/notice/getNoticeList']);
let fileReads = 0;
const worker = createWorker(async function (target,init) {
  assert.equal(this,undefined);
  const url = new URL(target);
  assert.equal(init.redirect,'manual');
  if (url.pathname === '/login') return new Response('<title>用户登录</title>', {
    headers:{'set-cookie':'prelogin=mock; Path=/; Secure'}
  });
  if (url.pathname === '/fanyalogin') {
    assert.equal(init.headers.get('cookie'),'prelogin=mock');
    assert.equal(init.method,'POST');
    const form = new URLSearchParams(init.body);
    assert.notEqual(form.get('password'),env.CHAOXING_PASSWORD);
    assert.equal(form.get('independentNameId'),'0');
    return new Response('{"status":true}',{headers:{'set-cookie':`s=${session}; Domain=.chaoxing.com; Path=/; Secure`}});
  }
  assert.equal(init.method,post.has(url.pathname)?'POST':'GET');
  if (url.hostname==='d0.cldisk.com') {
    fileReads++;
    assert.equal(init.headers.has('cookie'),false);
    assert.equal(init.headers.get('referer'),'https://mooc1.chaoxing.com/');
    if (url.pathname==='/download/fixture-embedded') return new Response('列一,列二\n一,二');
    return new Response('fixture attachment');
  }
  assert.equal(init.headers.get('cookie'),`s=${session}`);
  if (url.pathname==='/ananas/status/fixture-embedded') {
    assert.match(init.headers.get('referer'),/\/work\/(?:dowork|view)\?/);
    return Response.json({status:'success',download:'http://d0.cldisk.com/download/fixture-embedded?sig=MOCK-SIGNATURE'});
  }
  if (url.pathname === '/visit/stucoursemiddle') return new Response(null,{
    status:302,headers:{location:'https://mooc2-ans.chaoxing.com/mooc2-ans/mycourse/stu'+url.search}
  });
  if (url.pathname === '/mooc2-ans/mycourse/stu') return new Response(pages.get('/visit/stucoursemiddle'));
  if (url.pathname === '/mooc-ans/mooc2/work/task' && url.searchParams.get('workId')==='43') {
    return new Response(null,{status:302,headers:{location:assignedRedirect}});
  }
  if (url.pathname === '/mooc-ans/mooc2/work/task') {
    if (!url.searchParams.has('workId')) assert.equal(url.searchParams.get('enc'),'MOCK-SIGNATURE&part=a');
    return new Response(null,{status:302,headers:{location:'/mooc-ans/mooc2/work/view'+url.search}});
  }
  if (url.pathname === '/mooc-ans/mooc2/work/view' && url.searchParams.get('workId')==='44') {
    return new Response(`<a href="${assignedRedirect.replace('workid=42','workid=44')}">开始作业</a>`);
  }
  if (url.pathname === '/mooc-ans/mooc2/work/view' && url.searchParams.get('workId')==='45') {
    return new Response(`<a href="${assignedRedirect.replace('workid=42','workid=45')}">查看题面</a>
    <div class="mark_table"><div class="mark_item"><div class="questionLi">
      <div class="qtContent">实验题目</div>
      <div class="stuAnswerContent">本人提交正文<a href="https://d0.cldisk.com/report.txt?sig=MOCK-SIGNATURE">已交报告.txt</a></div>
      <div class="rightAnswerContent"><a href="https://d0.cldisk.com/answer.txt">参考答案.txt</a></div>
    </div></div></div>`);
  }
  if (url.pathname === '/mooc-ans/mooc2/work/dowork' || url.pathname === '/mooc-ans/mooc2/work/view' && url.searchParams.get('workId')==='42') {
    return new Response(`<input id="allowDownloadAttachment" value="1"><script src="/mooc-ans/space/work/js/preview-attach.js"></script>
    <form id="submitForm" method="post" action="/mooc-ans/mooc2/work/save"><div class="mark_table ans-cc"><div class="questionLi"><h3 class="mark_name">
      <a href="https://d0.cldisk.com/teacher.txt?sig=MOCK-SIGNATURE">教师材料.txt</a>
      ${cloudFrame}
      <div class="stem_answer">${cloudFrame.replace('课堂材料.csv','草稿.csv').replace('fixture-embedded','private-draft')}</div>
      <div class="stuAnswerContent"><a href="https://d0.cldisk.com/editor.txt">编辑区草稿.txt</a></div>
      <div class="rightAnswerContent"><a href="https://d0.cldisk.com/answer.txt">参考答案.txt</a></div>
      <a href="/mooc-ans/mooc2/work/save" download="save.txt">未授权入口</a>
    </h3><div class="stem_answer"><textarea>fixture-private-draft</textarea><ul class="choice-fixture"><li><label><span>A</span><span>7</span></label></li><li><label><span>B</span><span>9</span><span class="rightAnswerContent">fixture-hidden-key</span></label></li></ul></div></div></div></form>`);
  }
  assert.ok(pages.has(url.pathname));
  return new Response(pages.get(url.pathname));
});
const identity = {'oai-authenticated-user-id':'mock-user','content-type':'application/json'};
const rpc = (method,params,authorized=true,values=env) => worker.fetch(new Request('https://campus.test/mcp',
  {method:'POST',headers:authorized?identity:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}),values).then(r=>r.json());
test('converts extracted DOCX images to native MCP image content blocks',()=>{
  const content=toMcpContent({
    name:'报告.docx',
    embedded_images:{total:1,offset:0,items:[{number:1,mime_type:'image/png'}]},
    _mcp_images:[{type:'image',data:'aGVsbG8=',mimeType:'image/png'}],
  });
  assert.equal(content.length,2);
  assert.equal(content[0].type,'text');
  assert.doesNotMatch(content[0].text,/aGVsbG8=/);
  assert.deepEqual(content[1],{type:'image',data:'aGVsbG8=',mimeType:'image/png'});
});

test('MCP discovery and strict read-only allowlist',async () => {
  assert.deepEqual((await rpc('server/discover')).result.supportedVersions,['2026-07-28']);
  const tools = (await rpc('tools/list')).result.tools;
  assert.equal(tools.length,28);
  assert.ok(tools.every(t=>t.annotations.readOnlyHint));
  const parser=tools.find(tool=>tool.name==='parse_homework_attachment');
  assert.ok(!Object.hasOwn(parser.inputSchema.properties,'ocr'));
  assert.ok(!parser.inputSchema.required.includes('ocr'));
  assert.equal(parser.inputSchema.properties.include_images.type,'boolean');
  assert.equal(parser.inputSchema.properties.image_limit.maximum,3);
  assert.ok(!parser.inputSchema.required.includes('include_images'));
  assert.equal((await rpc('tools/call',{name:'login'})).result.isError,true);
  assert.equal((await rpc('tools/call',{name:'list_courses'},false)).error.code,-32001);
  assert.equal((await rpc('tools/call',{name:'list_courses'},true,{ALLOWED_USER_IDS:'mock-user'})).result.isError,true);
});
for (const [name,args,check] of [
  ['connection_status',{verify:true},v=>v.connection==='connected'],
  ['list_courses',{},v=>v[0].name===course],
  ['get_schedule',{week:2},v=>v.week===2 && v.lessons[0].name===course],
  ['list_homework',{course,include_deadlines:true},v=>v.items[0].deadline==='12-10 12:00' && v.items[1].title==='模拟互评'],
  ['get_homework_detail',{course,index:1},v=>v.question_count===3 && v.score===0],
  ['list_exams',{},v=>v[0].name==='模拟考试'],
  ['get_progress',{course},v=>v.progress.completed===1],
  ['list_chapters',{course},v=>v.nodes[0].status==='1 个待完成'],
  ['list_notices',{unread_only:true},v=>v[0].summary==='模拟正文'],
  ['list_materials',{course},v=>v[0].name==='模拟讲义'],
  ['find_materials',{course,keyword:'讲义'},v=>v.items[0].path==='模拟讲义'],
]) test('模拟 ' + name,async () => {
  const {result} = await rpc('tools/call',{name,arguments:args});
  assert.equal(result.isError,undefined,result.content[0].text);
  const data = result.content[0].text;
  assert.doesNotMatch(data,/MOCK-SESSION-SENTINEL|MOCK-SIGNATURE|mock-password|mock-phone/);
  assert.ok(check(JSON.parse(data)));
});
test('private status and same-origin connection test',async () => {
  const request = (path,init,values=env) => worker.fetch(new Request('https://campus.test'+path,init),values);
  assert.equal((await request('/')).status,401);
  assert.match(await (await request('/',{headers:identity})).text(),/授权与连接/);
  assert.equal((await (await request('/api/status',{headers:identity},{ALLOWED_USER_IDS:'mock-user'})).json()).authorization,'missing');
  assert.equal((await request('/api/test',{method:'POST',headers:identity})).status,403);
  const res=await request('/api/test',{method:'POST',headers:{...identity,origin:'https://campus.test'}});
  assert.equal((await res.json()).connection,'connected');
});

test('login failures report safe categories', async () => {
  for (const [reply, expected] of [
    [{status:false,msg2:'需要短信验证码 MOCK-PRIVATE'}, /要求人工验证/],
    [{status:false,msg2:'账号或密码错误 MOCK-PRIVATE'}, /账号或密码错误/],
    [{status:false,msg2:'MOCK-PRIVATE'}, /未提供可识别的原因/],
    [{status:true,containTwoFactorLogin:true}, /二次验证/],
    [{status:true}, /没有收到有效的会话 Cookie/],
  ]) {
    const isolated = createWorker(async url => new URL(url).pathname === '/login' ? new Response('login') : Response.json(reply));
    const response = await isolated.fetch(new Request('https://campus.test/mcp',{
      method:'POST',headers:identity,body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',
        params:{name:'connection_status',arguments:{verify:true}}})
    }),env);
    const {result} = await response.json();
    assert.equal(result.isError,true);
    assert.match(result.content[0].text,expected);
    assert.doesNotMatch(result.content[0].text,/MOCK-PRIVATE/);
  }
});

test('peer links are scoped to the listed course and never return classmates’ rows',async () => {
  const name = 'get_homework_peer_review';
  const ok = (await rpc('tools/call',{name,arguments:{course,index:2}})).result;
  assert.equal(ok.isError,undefined,ok.content[0].text);
  assert.equal(JSON.parse(ok.content[0].text).entry_verified,true);
  assert.doesNotMatch(ok.content[0].text,/fixture-private-classmate|MOCK-SIGNATURE/);
  const invalid = (await rpc('tools/call',{name,arguments:{course,index:3}})).result;
  assert.equal(invalid.isError,true);
  assert.match(invalid.content[0].text,/与当前课程不匹配/);
});

test('authenticated attachment listing and download keep upstream signatures server-side',async () => {
  const listed = (await rpc('tools/call',{name:'list_homework_attachments',arguments:{course,index:1}})).result;
  assert.equal(listed.isError,undefined,listed.content[0].text);
  assert.doesNotMatch(listed.content[0].text,/MOCK-SIGNATURE|cldisk/);
  const [file] = JSON.parse(listed.content[0].text).items;
  assert.equal(file.name,'报告.txt');
  const before = fileReads;
  const result = (await worker.fetch(new Request('https://preview.test/mcp',{
    method:'POST',headers:identity,body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',
      params:{name:'download_homework_attachment',arguments:{course,index:1,attachment_id:file.attachment_id}}})
  }),env).then(r=>r.json())).result;
  assert.equal(fileReads,before);
  assert.equal(result.isError,undefined,result.content[0].text);
  const {download_url} = JSON.parse(result.content[0].text);
  assert.doesNotMatch(download_url,/MOCK-SIGNATURE|cldisk/);
  assert.equal(new URL(download_url).origin,'https://preview.test');
  assert.equal((await worker.fetch(new Request(download_url),env)).status,401);
  const response=await worker.fetch(new Request(download_url,{headers:identity}),env);
  assert.equal(response.status,200);
  assert.equal(await response.text(),'fixture attachment');
  assert.equal(fileReads,before+1);
});

test('unsubmitted homework exposes only teacher question attachments',async () => {
  const assignment = {course,index:4};
  const listed = (await rpc('tools/call',{name:'list_homework_attachments',arguments:assignment})).result;
  assert.equal(listed.isError,undefined,listed.content[0].text);
  const {items} = JSON.parse(listed.content[0].text);
  assert.equal(items.length,2);
  const [file] = items;
  assert.equal(file.name,'教师材料.txt');
  assert.equal(file.source,'teacher_question');
  assert.doesNotMatch(listed.content[0].text,/草稿|参考答案|save\.txt|MOCK-SIGNATURE/);
  const download = (await rpc('tools/call',{name:'download_homework_attachment',arguments:{...assignment,attachment_id:file.attachment_id}})).result;
  assert.equal(download.isError,undefined,download.content[0].text);
  const {download_url} = JSON.parse(download.content[0].text);
  assert.equal((await worker.fetch(new Request(download_url),env)).status,401);
  const accessible = await worker.fetch(new Request(download_url,{headers:identity}),env);
  assert.equal(await accessible.text(),'fixture attachment');
  const embedded = (await rpc('tools/call',{name:'parse_homework_attachment',arguments:{...assignment,attachment_id:items[1].attachment_id,limit:1}})).result;
  assert.equal(embedded.isError,undefined,embedded.content[0].text);
  assert.equal(JSON.parse(embedded.content[0].text).items[0].text,'列一,列二');
  const answers = (await rpc('tools/call',{name:'list_homework_answers',arguments:assignment})).result;
  assert.equal(answers.isError,true);
  const mismatched = (await rpc('tools/call',{name:'list_homework_attachments',arguments:{course,index:5}})).result;
  assert.equal(mismatched.isError,true);
  assert.match(mismatched.content[0].text,/未访问该页/);
  const linkPage = (await rpc('tools/call',{name:'list_homework_attachments',arguments:{course,index:6}})).result;
  assert.equal(linkPage.isError,undefined,linkPage.content[0].text);
  const pending = JSON.parse(linkPage.content[0].text);
  assert.deepEqual(pending.items.map(file=>file.name),['教师材料.txt','课堂材料.csv']);
  assert.equal(pending.submission_status,'submission_attachments_not_exposed');
});

test('authorizes owner identities precisely and verifies session reuse and refresh',async()=>{
  let logins = 0;
  let requests = 0;
  let matchSession = 1;
  const protectedWorker = createWorker(async (target,init)=>{
    requests++;
    const {pathname} = new URL(target);
    if (pathname==='/login') return new Response('登录');
    if (pathname==='/fanyalogin') {
      logins++;
      return Response.json({status:true},{headers:{'set-cookie':`session=${logins}; Domain=.chaoxing.com; Path=/`}});
    }
    const cookie = init.headers.get('cookie');
    if (cookie!==`session=${matchSession}`) return new Response(null,{status:401});
    if (pathname==='/base') return new Response(pages.get(pathname));
    return new Response(pages.get(pathname));
  });
  const call = async (values,user='mock-user',name='list_courses')=>{
    const data = await protectedWorker.fetch(new Request('https://owner.test/mcp',{method:'POST',
      headers:{...identity,'oai-authenticated-user-id':user},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:{}}})}),values);
    return data.json();
  };
  for (const values of [{}, {ALLOWED_USER_IDS:' , '},env]) {
    const wrong = await call(values,'mock-user-other');
    assert.equal(wrong.error.code,-32001);
  }
  assert.equal((await call({})).error.code,-32001);
  assert.equal(requests,0);
  assert.equal((await call(env)).result.isError,undefined);
  assert.equal((await call(env)).result.isError,undefined);
  assert.equal(logins,1);
  matchSession=2;
  assert.equal((await call(env)).result.isError,undefined);
  assert.equal(logins,2);
  matchSession=3;
  assert.equal((await call({...env,CHAOXING_PASSWORD:'changed-password'})).result.isError,undefined);
  assert.equal(logins,3);
  matchSession=5;
  assert.equal((await call(env)).result.isError,true);
  assert.equal(logins,4);
});


test('uses the verified assigned page to read pending homework questions only',async()=>{
  const result = (await rpc('tools/call',{name:'list_homework_questions',arguments:{course,index:6}})).result;
  assert.equal(result.isError,undefined,result.content[0].text);
  const {items} = JSON.parse(result.content[0].text);
  assert.equal(items.length,1);
  assert.match(items[0].stem,/教师材料/);
  assert.doesNotMatch(items[0].stem,/参考答案|草稿/);
  const answers = (await rpc('tools/call',{name:'list_homework_answers',arguments:{course,index:6}})).result;
  const unavailable = JSON.parse(answers.content[0].text);
  assert.equal(unavailable.total,0);
  assert.match(unavailable.attempt_scope,/未提供可确认的本人作答正文/);
});
test('keeps visible pending submissions from the verified detail page alongside teacher files',async()=>{
  const assignment = {course,index:7};
  const call = async (name,args=assignment)=>{
    const {result} = await rpc('tools/call',{name,arguments:args});
    assert.equal(result.isError,undefined,result.content[0].text);
    return JSON.parse(result.content[0].text);
  };
  const attachments = await call('list_homework_attachments');
  assert.deepEqual(attachments.items.map(({name,source})=>[name,source]),[
    ['教师材料.txt','teacher_question'],['课堂材料.csv','teacher_question'],['已交报告.txt','student_submission']
  ]);
  assert.doesNotMatch(JSON.stringify(attachments),/MOCK-SIGNATURE|草稿|参考答案/);
  const submitted = attachments.items.at(-1);
  const file = await call('parse_homework_attachment',{...assignment,attachment_id:submitted.attachment_id});
  assert.equal(file.items[0].text,'fixture attachment');
  const answers = await call('list_homework_answers');
  assert.equal(answers.total,1);
  assert.match(answers.items[0].answer.text,/本人提交正文/);
  assert.equal((await call('list_published_homework_answers')).total,0);
  assert.equal((await call('get_homework_detail')).available_content.student_answers,1);
});
test('caps deadline enrichment at eight and keeps the next offset accurate',async()=>{
  const result = (await rpc('tools/call',{name:'list_homework',arguments:{course,limit:20,include_deadlines:true}})).result;
  assert.equal(result.isError,undefined,result.content[0].text);
  const {items,total,next_offset} = JSON.parse(result.content[0].text);
  assert.equal(total,18);
  assert.equal(items.length,8);
  assert.equal(next_offset,8);
});

test('returns specific errors when learning-tool JSON is malformed',async()=>{
  const badWorker = createWorker(async target=>{
    const {pathname} = new URL(target);
    if (pathname==='/login') return new Response('登录');
    if (pathname==='/fanyalogin') return Response.json({status:true},{headers:{'set-cookie':'mock=1; Domain=.chaoxing.com; Path=/'}});
    if (pathname==='/base') return new Response(pages.get(pathname));
    return new Response('<html>unexpected fixture</html>');
  });
  for (const [name,label] of [['get_schedule','课表接口'],['list_notices','通知接口']]) {
    const response = await badWorker.fetch(new Request('https://campus.test/mcp',{method:'POST',headers:identity,
      body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:{}}})}),env);
    const {result} = await response.json();
    assert.equal(result.isError,true);
    assert.equal(result.content[0].text,label+'未返回有效 JSON。');
  }
});

test('keeps Cookie expiry in snapshots and filters cookies both on restore and before sending',async t=>{
  const start = Date.UTC(2026,11,9);
  let now = start;
  t.mock.method(Date,'now',()=>now);
  const received = [];
  const fetcher = async (target,init)=>{
    received.push(init.headers.get('cookie'));
    if (new URL(target).pathname==='/base') {
      const headers = new Headers();
      headers.append('set-cookie','short=1; Path=/; Max-Age=1; Expires=Wed, 09 Dec 2020 00:00:00 GMT');
      headers.append('set-cookie','long=2; Path=/; Expires='+new Date(start+5000).toUTCString());
      headers.append('set-cookie','deleted=3; Path=/; Max-Age=0; Expires='+new Date(start+90000).toUTCString());
      headers.append('set-cookie','invalidAge=4; Path=/; Max-Age=bogus; Expires='+new Date(start+2000).toUTCString());
      headers.append('set-cookie','session=5; Path=/');
      return new Response("var fid = '1'",{headers});
    }
    return new Response('');
  };
  const writer = new Campus(fetcher);
  await writer.verifySession();
  const snapshot = writer.snapshot();
  assert.deepEqual(snapshot.cookies.map(([,cookie])=>[cookie.pair,cookie.expiresAt]),[
    ['short=1',start+1000],['long=2',start+5000],['invalidAge=4',start+2000],['session=5',null]]);
  now+=1000;
  const reader = new Campus(fetcher);
  assert.equal(reader.restore(snapshot),true);
  assert.equal(reader.snapshot().cookies.some(([,cookie])=>cookie.pair==='short=1'),false);
  now+=4000;
  await reader.request('base');
  assert.equal(received.at(-1),'session=5');
});

test('renews an expired snapshot before making a query and isolates identities and origins',async t=>{
  let now = Date.now(), logins=0;
  t.mock.method(Date,'now',()=>now);
  const upstream = createWorker(async (target,init)=>{
    const {pathname} = new URL(target);
    if (pathname==='/login') return new Response('登录');
    if (pathname==='/fanyalogin') return Response.json({status:true},{headers:{
      'set-cookie':`session=${++logins}; Domain=.chaoxing.com; Path=/; Max-Age=1`}});
    assert.ok(init.headers.has('cookie'),'expired session must be renewed before upstream access');
    return new Response(pages.get(pathname));
  });
  const values = {...env,ALLOWED_USER_IDS:'mock-user,second-owner'};
  const call = async (user,origin='https://campus.test')=>{
    const res=await upstream.fetch(new Request(origin+'/mcp',{method:'POST',
      headers:{...identity,'oai-authenticated-user-id':user},body:JSON.stringify({
        jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'list_courses',arguments:{}}
      })}),values);
    assert.equal((await res.json()).result.isError,undefined);
  };
  await call('mock-user');
  await call('second-owner');
  await call('mock-user','https://another-campus.test');
  await call('mock-user');
  assert.equal(logins,3);
  now+=1000;
  await call('mock-user');
  assert.equal(logins,4);
});

test('unsubmitted question read exposes only verified teacher stems and options',async()=>{
  const result = (await rpc('tools/call',{name:'list_homework_questions',arguments:{course,index:4,limit:1}})).result;
  assert.equal(result.isError,undefined,result.content[0].text);
  const out=JSON.parse(result.content[0].text);
  assert.equal(out.question_scope,'teacher_visible');
  assert.equal(out.homework.status,'未交');
  assert.equal(out.items.length,1);
  assert.deepEqual(out.items[0].options.map(({label,text})=>[label,text]),[['A','7'],['B','9']]);
  assert.doesNotMatch(result.content[0].text,/草稿|参考答案|未授权入口|fixture-hidden-key|fixture-private-draft|MOCK-SIGNATURE|published_answer|student_answer|grading/);
  const other=(await rpc('tools/call',{name:'list_homework_questions',arguments:{course,index:5}})).result;
  assert.equal(other.isError,undefined);
  assert.equal(JSON.parse(other.content[0].text).question_access,'not_exposed');
  const answers=(await rpc('tools/call',{name:'list_homework_answers',arguments:{course,index:4}})).result;
  assert.equal(answers.isError,true);
});

test('reuses short-lived navigation metadata but refreshes assignment status and isolates owners',async t=>{
  let now=Date.now();
  t.mock.method(Date,'now',()=>now);
  const calls=[];
  let status='未交';
  let rejectStaleRoute=false;
  const runner=createWorker(async(input,init)=>{
    const url=new URL(input), path=url.pathname;
    calls.push(path);
    if(path==='/login')return new Response('登录');
    if(path==='/fanyalogin')return Response.json({status:true},{headers:{'set-cookie':'session=1; Domain=.chaoxing.com; Path=/'}});
    if(path==='/visit/stucoursemiddle')return new Response('<input id="workEnc" value="'+(rejectStaleRoute?'NEW':'OLD')+'">');
    if(path==='/mooc2/work/list'){
      if(rejectStaleRoute && url.searchParams.get('enc')==='OLD')return new Response('',{status:403});
      return new Response('<li onclick="goTask(this)" data="'+assignedUrl+'"><p class="overHidden2">测试</p><p class="status">'+status+'</p></li>');
    }
    return new Response(pages.get(path));
  });
  const wrappedEnv={...env,ALLOWED_USER_IDS:'mock-user,second-owner'};
  const call=async (user='mock-user',name='list_homework')=>{
    const result=await runner.fetch(new Request('https://campus.example/mcp',{method:'POST',headers:{...identity,'oai-authenticated-user-id':user},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:name==='list_homework'?{course}:{}}})}),wrappedEnv);
    const payload=(await result.json()).result;
    assert.equal(payload.isError,undefined,payload.content[0].text);
    return JSON.parse(payload.content[0].text);
  };
  const count=p=>calls.filter(x=>x===p).length;
  assert.equal((await call()).items[0].status,'未交');
  status='已提交';
  assert.equal((await call()).items[0].status,'已提交');
  assert.equal(count('/mooc2/work/list'),2);
  assert.equal(count('/mooc2-ans/visit/courselistdata'),1);
  assert.equal(count('/visit/stucoursemiddle'),1);
  rejectStaleRoute=true;
  assert.equal((await call()).items[0].status,'已提交');
  assert.equal(count('/visit/stucoursemiddle'),2);
  await call('second-owner');
  assert.equal(count('/mooc2-ans/visit/courselistdata'),2);
  assert.equal(count('/visit/stucoursemiddle'),3);
  now+=31000;
  await call();
  assert.equal(count('/mooc2-ans/visit/courselistdata'),3);
  assert.equal(count('/visit/stucoursemiddle'),4);
});

const deadlineRows=Array.from({length:6},(_,i)=>
  '<li onclick="goTask(this);" data="https://mooc1.chaoxing.com/mooc-ans/mooc2/work/view?enc=mock-'+i+'"><p class="overHidden2">作业 '+i+'</p><p class="status">已完成</p></li>').join('');
const exerciseDeadlinePool=callback=>createWorker(async target=>{
  const url=new URL(target);
  if(url.pathname==='/login')return new Response('登录');
  if(url.pathname==='/fanyalogin')return Response.json({status:true},{headers:{'set-cookie':'mock=1; Domain=.chaoxing.com; Path=/'}});
  if(url.pathname==='/mooc2/work/list')return new Response(deadlineRows);
  if(url.pathname.endsWith('/work/view'))return callback(Number(url.searchParams.get('enc').split('-')[1]));
  return new Response(pages.get(url.pathname));
});
const allDeadlines=runner=>runner.fetch(new Request('https://campus.test/mcp',{method:'POST',headers:identity,
  body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'list_homework',arguments:{course,include_deadlines:true}}})}),env)
  .then(r=>r.json()).then(r=>JSON.parse(r.result.content[0].text));
const deadlineMock=i=>new Response('作答时间：12-01 09:00 至 12-0'+(i+1)+' 20:00');

test('fills free deadline slots without waiting for the slowest result and preserves result order',async()=>{
  const hold=Promise.withResolvers();
  const fast=Promise.withResolvers();
  const started=[];
  let active=0,maxActive=0;
  const runner=exerciseDeadlinePool(async i=>{
    started.push(i); maxActive=Math.max(maxActive,++active);
    if(i===0)await hold.promise;
    if(i===2)fast.resolve();
    if(i===1||i===2)await fast.promise;
    active--;
    return deadlineMock(i);
  });
  const result=allDeadlines(runner);
  await fast.promise;
  await new Promise(resolve=>setImmediate(resolve));
  const didRefill=started.includes(3);
  hold.resolve();
  const report=await result;
  assert.ok(didRefill,'the fourth read should start while the first is pending');
  assert.equal(maxActive,3);
  assert.deepEqual(report.items.map(x=>x.deadline),['12-01','12-02','12-03','12-04','12-05','12-06'].map(x=>x+' 20:00'));
});

test('stops launching deadlines after a 429 and keeps partial results in order',async()=>{
  const started=[];
  const runner=exerciseDeadlinePool(async i=>{
    started.push(i);
    return i===0?new Response('',{status:429}):deadlineMock(i);
  });
  const {items}=await allDeadlines(runner);
  assert.deepEqual(started,[0,1,2]);
  assert.deepEqual(items.map(x=>x.deadline),[null,'12-02 20:00','12-03 20:00',null,null,null]);
  assert.match(items[3].deadline_error,/过于频繁/);
});

function pendingFixture(){
  const courseHtml=Array.from({length:5},(_,i)=>
    '<a href="stucoursemiddle?courseid='+String(10+i)+'&clazzid=2&cpi=3"></a><span class="course-name" title="测试课程 '+i+'"></span>').join('');
  const seen=[];
  const runner=createWorker(async target=>{
    const url=new URL(target);
    const path=url.pathname;
    if(path==='/login')return new Response('登录');
    if(path==='/fanyalogin')return Response.json({status:true},{headers:{'set-cookie':'s=1; Domain=.chaoxing.com; Path=/'}});
    if(path.endsWith('/courselistdata'))return new Response(courseHtml);
    if(path==='/visit/stucoursemiddle')return new Response('<input id="workEnc" value="fixture">');
    if(path==='/mooc2/work/list'){
      const id=url.searchParams.get('courseId');
      seen.push(id);
      if(id==='11')return new Response('down', {status:500});
      return new Response('<li onclick="goTask(this);" data="https://mooc1.chaoxing.com/mooc-ans/mooc2/work/view?enc=fixture-'+id+'"><p class="overHidden2">待交测试 '+id+'</p><p class="status">未交</p></li>'+
        '<li onclick="goTask(this);" data="https://mooc1.chaoxing.com/mooc-ans/mooc2/work/view?enc=hidden"><p class="overHidden2">已提交测试</p><p class="status">已提交</p></li>');
    }
    if(path.endsWith('/work/view'))return new Response(url.searchParams.get('enc')==='fixture-10' ? '作答时间：12-01 09:00 至 12-12 20:00' : '无截止时间字段');
    return new Response(pages.get(path));
  });
  return {runner,seen};
}

test('lists only my pending homework across a bounded course page with truthful date coverage',async()=>{
  const {runner,seen}=pendingFixture();
  const call=async(args,authorized=true)=>{
    const response=await runner.fetch(new Request('https://campus.test/mcp',{method:'POST',headers:authorized?identity:{'content-type':'application/json'},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'list_pending_homework',arguments:args}})}),env);
    return response.json();
  };
  assert.equal((await call({},false)).error.code,-32001);
  assert.equal((await call({course_limit:5})).result.isError,true);
  const result=(await call({include_deadlines:true})).result;
  assert.equal(result.isError,undefined,result.content[0].text);
  const data=JSON.parse(result.content[0].text);
  assert.equal(data.coverage,'partial');
  assert.equal(data.deadline_coverage,'partial');
  assert.equal(data.next_course_offset,4);
  assert.deepEqual(data.courses.map(c=>c.status),['checked','read_failed','checked','checked']);
  assert.deepEqual(seen,['10','11','12','13']);
  assert.deepEqual(data.items.map(i=>[i.course_id,i.index,i.deadline_status]),[
    ['10-2-3',1,'not_checked_readonly'],['12-2-3',1,'not_checked_readonly'],['13-2-3',1,'not_checked_readonly']
  ]);
  assert.doesNotMatch(result.content[0].text,/enc=|已提交测试|fixture-/);
  const next=(await call({course_offset:4})).result;
  assert.equal(next.isError,undefined,next.content[0].text);
  const page=JSON.parse(next.content[0].text);
  assert.equal(page.coverage,'partial');
  assert.equal(page.page_coverage,'complete');
  assert.equal(page.deadline_coverage,'not_requested');
  assert.equal(page.next_course_offset,null);
  assert.equal(page.items[0].deadline_status,'not_checked');
});

test('serves the pending-homework dashboard and its non-cacheable owner-only feed',async()=>{
  const request=(path,headers=identity)=>worker.fetch(new Request('https://campus.test'+path,{headers}),env);
  assert.equal((await request('/api/pending-homework',{})).status,401);
  assert.equal((await request('/api/pending-homework?course_offset=nope')).status,400);
  const page=await request('/');
  assert.match(await page.text(),/id="pending-query"/);
  const response=await request('/api/pending-homework?include_deadlines=0');
  assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'no-store');
  const body=await response.json();
  assert.equal(body.items.length,2);
  assert.ok(body.items.every(x=>x.deadline_status==='not_checked'&&!Object.hasOwn(x,'url')));
});

test('uses the same bounded course page on HTTP and MCP',async()=>{
  const {runner,seen}=pendingFixture();
  const args={course_offset:0,course_limit:1,include_deadlines:true};
  const call=async(query,headers=identity)=>runner.fetch(new Request('https://campus.test/api/pending-homework?'+query,{headers}),env);
  const http=await call('course_offset=0&course_limit=1&include_deadlines=1');
  const mcpResponse=await runner.fetch(new Request('https://campus.test/mcp',{method:'POST',headers:identity,
    body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'list_pending_homework',arguments:args}})}),env);
  const {result}=await mcpResponse.json();
  assert.equal(http.status,200);
  const page=await http.json();
  assert.deepEqual(page,JSON.parse(result.content[0].text));
  assert.equal(page.next_course_offset,1);
  assert.deepEqual(seen,['10','10']);
  for(const limit of ['0','5','1.5','', 'abc']){
    assert.equal((await call('course_limit='+limit)).status,400,'limit='+limit);
  }
  assert.equal((await call('course_limit=1',{})).status,401);
});
