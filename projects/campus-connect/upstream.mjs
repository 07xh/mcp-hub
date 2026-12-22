import {approvedMaterialTarget} from './course-material-service.mjs';
import {attachmentDownloadTarget, attachmentTarget, findHomeworkAttachments, isAttachmentPreview, readAttachmentBytes, teacherAttachmentEvidence} from './attachments.mjs';
import {CampusError, decode, parseJson, safeDecodeURIComponent, readBoundedText} from './shared.mjs';
import {homeworkText, homeworkNodes, homeworkQuestions, homeworkTree, hasHomeworkPeerPage, pendingHomeworkContent, teacherHomeworkQuestions} from './homework.mjs';
// Adapted from xuexitong-cli (Wu Jiale, MIT). See LICENSE and vendor/client.reference.txt.
const domain = 'chaoxing.com';
const endpoint = {
  loginPage: ['passport2', '/login'], login: ['passport2', '/fanyalogin'], base: ['i', '/base'],
  schedule: ['kb', '/pc/curriculum/getMyLessons'],
  courses: ['mooc2-ans', '/mooc2-ans/visit/courselistdata'],
  course: ['mooc1', '/visit/stucoursemiddle'],
  materials: ['mooc2-ans', '/mooc2-ans/coursedata/stu-datalist'],
  homework: ['mooc1', '/mooc2/work/list'],
  exams: ['mooc1-api', '/exam-ans/exam/test/examcode/examlist'],
  chapters: ['mooc2-ans', '/mooc2-ans/mycourse/studentcourse'],
  notices: ['notice', '/pc/notice/getNoticeList'],
};
// Chaoxing serves course pages under both prefixed and unprefixed read routes.
const moocOrigins = new Set(['https://mooc1.chaoxing.com', 'https://mooc2-ans.chaoxing.com', 'https://mooc1-1.chaoxing.com']);
const moocReadPaths = {
  course: /^\/(?:visit\/stucoursemiddle|mooc-ans\/visit\/stucoursemiddle|mooc2-ans\/(?:visit\/stucoursemiddle|mycourse\/stu))\/?$/,
  homework: /^\/(?:mooc-ans\/|mooc2-ans\/)?mooc2\/work\/list\/?$/,
  peer: /^\/mooc-ans\/mooc2\/work\/eval-list\/?$/,
  detail: /^\/(?:mooc-ans\/|mooc2-ans\/)?mooc2\/work\/(?:task|view)\/?$/,
};
const assignedWorkPath = /^\/(?:mooc-ans\/mooc2\/)?work\/dowork\/?$/;
const assignedWorkHost = 'https://mooc1.chaoxing.com';
const unsubmittedStatus = status => /^(?:未交|未提交|待提交|逾期未交|逾期未提交)$/.test(status);
const unverifiedWorkRoute = () => fail('学习通只提供未核实副作用的作答入口，未访问该页。','readonly_route_unverified');
const nonemptyOrUnknown = (items,label) => {
  if (!items.length) fail(label+'未返回可确认的列表或明确空状态。','upstream_unrecognized');
  return items;
};
const pendingSubmission = status => /^(?:待批阅|已提交)$/.test(status);
function assignedWorkIdentity(url) {
  const ids = new Map();
  for (const [name,value] of url.searchParams) {
    const key = name.toLowerCase();
    if (!['courseid','classid','workid'].includes(key)) continue;
    if (ids.has(key) || !/^\d{1,20}$/.test(value)) return null;
    ids.set(key,value);
  }
  if (ids.size !== 3) return null;
  return ['courseid','classid','workid'].map(key=>ids.get(key)).join(':');
}
function allowedAssignedWork(source, target) {
  const identity = assignedWorkIdentity(source);
  return Boolean(identity && target.origin === assignedWorkHost && assignedWorkPath.test(target.pathname) &&
    !target.username && !target.password && !target.hash && assignedWorkIdentity(target) === identity);
}
function readHomeworkQuestions(page,status,metadata) {
  if (page.submissionPage) {
    const questions = homeworkQuestions(page.submissionPage.html,decode,status,metadata);
    if (questions?.some(question=>question.student_answer)) return questions;
  }
  return assignedWorkPath.test(new URL(page.pageUrl).pathname) ? pendingHomeworkContent(page.html,decode,page.submittedRecord).questions :
    homeworkQuestions(page.html,decode,status,metadata);
}
function allowedReadRedirect(name, current, next) {
  if (next.username || next.password || next.hash) return false;
  if (name === 'peer') return next.origin === current.origin &&
    moocReadPaths.peer.test(next.pathname) && next.search === current.search;
  if (moocReadPaths[name] && moocOrigins.has(next.origin) && moocReadPaths[name].test(next.pathname)) return true;
  return next.origin === current.origin &&
    next.pathname.replace(/\/$/, '') === current.pathname.replace(/\/$/, '');
}
const plain = value => decode(String(value ?? '').replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
const hidden = (page, id) => (page.match(new RegExp('id="' + id + '"[^>]*value="([^"]*)"')) ??
  page.match(new RegExp('value="([^"]*)"[^>]*id="' + id + '"')))?.[1] ?? '';
const fallback = (value, alt = '') => value == null ? alt : value;
const fail = (message,code) => { throw new CampusError(message,code); };
const encoder = new TextEncoder();
async function encrypt(value) {
  const iv = encoder.encode('u2oh6Vu^HWe4_AES');
  const key = await crypto.subtle.importKey('raw', iv, 'AES-CBC', false, ['encrypt']);
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.encrypt({name: 'AES-CBC', iv}, key, encoder.encode(value)))));
}
export function configured(env) { return Boolean(env.CHAOXING_PHONE && env.CHAOXING_PASSWORD); }
function cookieExpiration(attributes, now) {
  const age = attributes.find(value=>/^\s*max-age=/i.test(value))?.trim().slice(8);
  if (age !== undefined && /^-?\d+$/.test(age)) {
    return Number(age)<=0 ? now : Math.min(now+Number(age)*1000,Number.MAX_SAFE_INTEGER);
  }
  const expires = attributes.find(value=>/^\s*expires=/i.test(value))?.trim().slice(8);
  const timestamp = Date.parse(expires);
  return Number.isFinite(timestamp) ? timestamp : null;
}
const navigationTtl = 30_000;
const navigationRouteLimit = 16;
export class Campus {
  #cookies = new Map();
  #budget;
  #deadlineBudget;
  #fid;
  #courses;
  #navigation;
  constructor(fetcher = fetch, budget = {remaining:45}, navigation) {
    this.fetcher = fetcher;
    this.#budget = budget;
    this.#navigation = navigation;
  }
  #pruneCookies(now = Date.now()) {
    for (const [key,cookie] of this.#cookies) {
      if (cookie.expiresAt != null && cookie.expiresAt<=now) this.#cookies.delete(key);
    }
  }
  snapshot() {
    this.#pruneCookies();
    return {fid:this.#fid,cookies:[...this.#cookies].map(([key,cookie])=>[key,{...cookie}])};
  }
  restore(snapshot) {
    this.#fid = snapshot.fid;
    this.#cookies = new Map(snapshot.cookies.map(([key,cookie])=>[key,{...cookie}]));
    this.#pruneCookies();
    return /^\d{1,20}$/.test(this.#fid??'') && this.#cookies.size > 0;
  }
  async verifySession() {
    const base = await this.request('base');
    const fid=base.match(/"fid"\s*:\s*(?:"(\d{1,20})"|(\d{1,20})(?=\s*[,}]))|\bvar\s+fid\s*=\s*(['"])(\d{1,20})\3/);
    this.#fid=fid?.[1]??fid?.[2]??fid?.[4];
    if(!this.#fid)fail('未能验证学习通会话的学校标识。','session_expired');
  }
  deadlineClient() {
    const reader = new Campus(this.fetcher,this.#budget);
    reader.restore(this.snapshot());
    reader.#deadlineBudget = {remaining:3};
    return reader;
  }
  async request(name, params = {}, detailUrl, nextUrl, redirects = 0, attachmentReferrer) {
    if (this.#deadlineBudget && this.#deadlineBudget.remaining-- <= 0) fail('截止时间查询已到页面跳转上限。','budget_exceeded');
    if (this.#budget.remaining-- <= 0) fail('已达到单次查询上限，请缩小范围。','budget_exceeded');
    const isAssigned = name === 'assignedDetail';
    const returnsPage = isAssigned || name === 'attachmentDetail' || name === 'homework';
    const route = isAssigned || name === 'attachmentDetail' ? 'detail' : name;
    const isMaterial = name === 'courseMaterialFile';
    const isFileRequest = name === 'attachment' || name === 'attachmentPreview' || isMaterial;
    const isAttachmentStatus = name === 'attachmentStatus';
    let url;
    if (detailUrl) {
      url = new URL(detailUrl);
      if (isFileRequest) {
        if (!(isMaterial ? approvedMaterialTarget(url.href) : attachmentTarget(url.href))) fail('附件链接不在允许范围内。');
      } else if (isAttachmentStatus) {
        if (!moocOrigins.has(url.origin) || url.username || url.password || url.hash || url.search ||
            !/^\/ananas\/status\/[a-z0-9_-]{6,128}$/i.test(url.pathname)) fail('附件状态链接不在允许范围内。');
      } else if (!(isAssigned && allowedAssignedWork(url,url)) &&
        (!moocOrigins.has(url.origin) || url.username || url.password || url.hash || !moocReadPaths[route]?.test(url.pathname))) fail('上游作业详情链接不在允许范围内。');
    } else {
      const [host, path] = endpoint[name];
      url = new URL('https://' + host + '.' + domain + path);
    }
    if (nextUrl) url = nextUrl;
    const post = ['login', 'schedule', 'notices'].includes(name) ||
      (isFileRequest && !nextUrl && /\/ueditorupload\/read$/.test(url.pathname));
    const form = new URLSearchParams(params);
    if (!post && !detailUrl && !nextUrl) url.search = form.toString();
    const headers = new Headers({accept: '*/*'});
    if (post) headers.set('content-type', 'application/x-www-form-urlencoded');
    if (name === 'login') {
      headers.set('accept', 'application/json, text/javascript, */*; q=0.01');
      headers.set('origin', url.origin);
      headers.set('referer', url.origin + '/login');
      headers.set('x-requested-with', 'XMLHttpRequest');
    }
    if ((isFileRequest || isAttachmentStatus) && attachmentReferrer) {
      const referrer = new URL(attachmentReferrer);
      if (moocOrigins.has(referrer.origin) && referrer.origin === url.origin) {
        headers.set('referer',referrer.href);
        if (post) headers.set('origin',referrer.origin);
      } else if (moocOrigins.has(referrer.origin)) {
        headers.set('referer',referrer.origin+'/');
      }
    }
    this.#pruneCookies();
    const cookies = (moocOrigins.has(url.origin) || !isFileRequest ? [...this.#cookies.values()] : []).filter(c => c.host === url.hostname ||
      (!c.hostOnly && url.hostname.endsWith('.' + c.host))).filter(c => url.pathname === c.path ||
      url.pathname.startsWith(c.path.endsWith('/') ? c.path : c.path + '/'));
    if (cookies.length) headers.set('cookie', cookies.sort((a,b) => b.path.length - a.path.length).map(c => c.pair).join('; '));
    let res;
    try {
      const signal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(12000) : undefined;
      const fetchUpstream = this.fetcher;
      res = await fetchUpstream(url.href, {method: post ? 'POST' : 'GET', headers, body: post ? form.toString() : undefined,
        redirect: 'manual', signal});
    } catch {
      fail('站点无法连接学习通上游，或上游响应超时。','upstream_unavailable');
    }
    let cookieHeaders = res.headers.getSetCookie?.() ?? [];
    if (!cookieHeaders.length && typeof res.headers.getAll === 'function') {
      cookieHeaders = res.headers.getAll('Set-Cookie');
    }
    const receivedAt = Date.now();
    for (const line of cookieHeaders) {
      const [pair, ...attrs] = line.split(';');
      const hostAttr = attrs.find(a => /^\s*domain=/i.test(a))?.split('=')[1]?.trim().replace(/^\./, '').toLowerCase();
      const host = hostAttr || url.hostname;
      if (host !== domain && !host.endsWith('.' + domain)) continue;
      if (url.hostname !== host && !url.hostname.endsWith('.' + host)) continue;
      const path = attrs.find(a => /^\s*path=\//i.test(a))?.trim().slice(5) ?? (url.pathname.slice(0, url.pathname.lastIndexOf('/')) || '/');
      const key = [pair.split('=')[0], host, path].join('|');
      const expiresAt = cookieExpiration(attrs,receivedAt);
      if (expiresAt !== null && expiresAt <= receivedAt) this.#cookies.delete(key);
      else this.#cookies.set(key, {pair, host, hostOnly: !hostAttr, path, expiresAt});
    }
    if (!res.ok) {
      const stage = {login:'登录接口',base:'会话验证',course:'课程入口',
        homework:'作业列表',detail:'作业详情',peer:'互评记录'}[route] ?? '查询接口';
      const location = res.headers.get('location');
      let next;
      if (location && [301,302,303,307,308].includes(res.status)) {
        try { next = new URL(location,url); } catch { fail('学习通'+stage+'返回无效的跳转地址。'); }
        if (/antispider|verify/i.test(next.pathname)) fail('学习通' + stage + '要求人工验证。','upstream_captcha');
        if (next.origin === 'https://passport2.chaoxing.com' && !['login','loginPage'].includes(name)) {
          fail('学习通' + stage + '要求重新登录。','session_expired');
        }
      }
      if (next && !isMaterial && (!post || isFileRequest && [301,302,303].includes(res.status)) && redirects < 3) {
        if (next.protocol === 'http:' && !next.port && (moocReadPaths[route]?.test(next.pathname) ||
            isAssigned && assignedWorkPath.test(next.pathname)) &&
            moocOrigins.has('https://' + next.hostname)) next.protocol = 'https:';
        if (name==='attachmentDetail' && assignedWorkPath.test(next.pathname)) unverifiedWorkRoute();
        const destination = isFileRequest ? attachmentDownloadTarget(next.href) : next;
        const allowed = isAttachmentStatus ? false : isFileRequest ? destination :
          isAssigned && assignedWorkPath.test(next.pathname) ? allowedAssignedWork(new URL(detailUrl),next) :
          allowedReadRedirect(route, url, next);
        if (allowed) {
          return this.request(name, params, detailUrl, destination, redirects + 1, attachmentReferrer);
        }
        if (isAssigned && assignedWorkPath.test(next.pathname)) fail('教师题面链接与当前课程或作业不匹配。');
        if (next.hostname.endsWith('.chaoxing.com')) {
          const workRoute = route === 'detail' && moocOrigins.has(next.origin) &&
            next.pathname.match(/^\/(?:mooc-ans\/|mooc2-ans\/)?mooc2\/work\/([A-Za-z]{2,24})\/?$/)?.[1];
          if (workRoute) fail('学习通作业详情返回 HTTP ' + res.status + '，作业页面路由：' + workRoute + '。');
          const path = next.pathname.split('/').filter(Boolean).map(part =>
            /^(?:mooc-ans|mooc2-ans|visit|stucoursemiddle|studentcourse|mycourse|stu|login|sso|toLogin|fanyalogin|work|task|list|mooc2)$/i.test(part) ? part : '…').join('/');
          fail('学习通' + stage + '返回 HTTP ' + res.status + '，跳转到 ' + next.hostname + '/' + path + '。');
        }
      }
      if (res.status === 401 && !['login','loginPage'].includes(name) && url.hostname.endsWith('.chaoxing.com') && (!isFileRequest || moocOrigins.has(url.origin))) fail('学习通会话已失效，请检查授权。','session_expired');
      if ((isFileRequest || isAttachmentStatus) && res.status === 403) {
        const phase = !moocOrigins.has(url.origin) ? '文件服务器' : name === 'attachmentPreview' ? '附件预览' :
          isAttachmentStatus ? '附件状态' : '附件下载';
        fail('学习通'+phase+'拒绝此请求（HTTP 403）。');
      }
      if (res.status === 429) fail('上游请求过于频繁，请稍后重试。','upstream_rate_limited');
      fail('学习通' + stage + '返回 HTTP ' + res.status + '。',
        name==='homework' && [400,403].includes(res.status) ? 'work_route_rejected' : 'upstream_http_error');
    }
    if (name === 'attachment' || isMaterial || name === 'attachmentPreview' &&
        /attachment|application\/(?:octet-stream|pdf|vnd\.)/i.test(
          (res.headers.get('content-type') ?? '')+' '+(res.headers.get('content-disposition') ?? ''))) return res;
    let body;
    try{body=await readBoundedText(res,(['schedule','notices','login','attachmentStatus'].includes(name)?2:4)*1024*1024);}
    catch(error){if(error instanceof CampusError)throw error;fail('读取学习通响应失败或超时。','upstream_unavailable');}
    if (/<(?:form|script|img|iframe)\b[^>]*(?:antispiderShowVerify|processVerifyPng)\.ac|^\s*请(?:完成|通过)人机验证[。！]?\s*$/i.test(body)) fail('上游要求人工验证。','upstream_captcha');
    if (/^\s*没有此页面访问权限[。！]?\s*$|<title[^>]*>[^<]*没有此页面访问权限/.test(body))fail('上游拒绝读取该页面。','upstream_forbidden');
    if (!['login','loginPage'].includes(name) && /<title[^>]*>[^<]*用户登录|<form[^>]+passport2\.chaoxing\.com\/login|^\s*请(?:(?:先|重新)登录|登录后查看)[。！]?\s*$/.test(body)) fail('上游要求重新登录。','session_expired');
    return returnsPage ? {html:body,pageUrl:url.href} : body;
  }
  async login(env) {
    if (!configured(env)) fail('请在 Sites 安全设置中配置学习通授权。');
    await this.request('loginPage');
    const [uname, password] = await Promise.all([encrypt(env.CHAOXING_PHONE.trim()), encrypt(env.CHAOXING_PASSWORD)]);
    const body = await this.request('login', {fid: '-1', uname, password, refer: 'http%3A%2F%2Fi.mooc.chaoxing.com',
      t: 'true', forbidotherlogin: '0', validate: '', doubleFactorLogin: '0', independentId: '0', independentNameId: '0'});
    let reply;
    try { reply = JSON.parse(body); }
    catch { fail('学习通登录接口未返回预期格式，可能需要在学习通完成验证。','upstream_unrecognized'); }
    if (reply?.status !== true) {
      const reason = typeof reply?.msg2 === 'string' ? reply.msg2 : '';
      if (/验证码|二次验证|安全验证|人机验证|短信验证|设备验证|身份验证/.test(reason)) {
        fail('学习通要求人工验证，请在学习通官方页面处理。','upstream_captcha');
      }
      if (/密码.{0,8}(错误|不正确|不匹配)|账号.{0,8}(不存在|错误)|用户不存在/.test(reason)) {
        fail('学习通报告账号或密码错误。','upstream_login_failed');
      }
      if (/频繁|稍后再试|锁定/.test(reason)) {
        fail('学习通暂时限制登录，请稍后再试。','upstream_rate_limited');
      }
      fail('学习通拒绝登录，未提供可识别的原因。','upstream_login_failed');
    }
    if (reply.containTwoFactorLogin === true) fail('学习通要求在官方页面完成二次验证。','upstream_captcha');
    if (!this.#cookies.size) fail('学习通确认登录成功，但站点没有收到有效的会话 Cookie。');
    await this.verifySession();
  }
  async courses({refresh=false}={}) {
    if (this.#courses) return this.#courses;
    const previous=this.#navigation?.courses;
    if (!refresh && previous?.expires>Date.now()) {
      this.#courses=previous.items;
      return this.#courses;
    }
    if (!this.#fid) fail('上游账号页面未返回学校标识。');
    const page = await this.request('courses', {courseType: 1, courseFid: this.#fid, courseTeacherid: 0, courseOrderBy: 0});
    const courses = new Map();
    for (const m of page.matchAll(/stucoursemiddle\?courseid=(\d+)&clazzid=(\d+)&cpi=(\d+)/g)) {
      const [_, courseid, clazzid, cpi] = m;
      const id = courseid + '-' + clazzid + '-' + cpi;
      if (courses.has(id)) continue;
      const part = page.slice(m.index + m[0].length, m.index + m[0].length + 2500);
      courses.set(id, {id, courseid, clazzid, cpi, name: decode(part.match(/course-name[^>]*title="([^"]+)"/)?.[1] ?? ''),
        teacher: decode(part.match(/<p class="line2 color3"[^>]*title="([^"]+)"/)?.[1] ?? '')});
    }
    this.#courses = Object.freeze(nonemptyOrUnknown([...courses.values()].filter(c=>c.name),'课程页').map(Object.freeze));
    if (this.#navigation && this.#courses.length) {
      this.#navigation.courses={items:this.#courses,expires:Date.now()+navigationTtl};
    }
    return this.#courses;
  }
  async course(query) {
    const courses = await this.courses();
    const matches = courses.filter(c => c.id === query || c.name === query);
    const result = matches.length ? matches : courses.filter(c => c.name.includes(query));
    if (result.length !== 1) fail(result.length ? '匹配多门课程，请从课程列表选择课程 ID。' : '未找到这门课程。');
    return result[0];
  }
  ids(c) { return {courseid: c.courseid, clazzid: c.clazzid, cpi: c.cpi}; }
  coursePage(c) { return this.request('course', {...this.ids(c), ismooc2: 1, v: 2}); }
  async schedule(week) {
    const reply = parseJson(await this.request('schedule', week ? {week} : {}),'课表接口');
    if (reply?.result !== 1 || !Array.isArray(reply.data?.lessonArray)) fail('课表接口未返回可识别的结果。');
    const cur = reply.data.curriculum ?? {};
    const inputWeek=Number(week ?? cur.realCurrentWeek ?? cur.currentWeek);
    const selectedWeek=Number.isSafeInteger(inputWeek)&&inputWeek>=1&&inputWeek<=30?inputWeek:null;
    const start=Number(cur.firstWeekDate);
    const validStart=Number.isSafeInteger(start)&&start>=Date.UTC(2000,0,1)&&start<Date.UTC(2100,0,1);
    return {...(!reply.data.lessonArray.length?{schedule_status:'empty_unverified',source:'chaoxing'}:{}),week: selectedWeek, timezone: 'Asia/Shanghai', lessons: reply.data.lessonArray.map(l => {
      const day=Number(l?.dayOfWeek);
      l=l&&typeof l==='object'?l:{};
      const date=selectedWeek!==null&&validStart&&Number.isSafeInteger(day)&&day>=1&&day<=7
        ? new Date(start+((selectedWeek-1)*7+day-1)*86400000+28800000).toISOString().slice(0,10):null;
      return {name:l.name, teacher:l.teacherName, location:l.location, weekday:l.dayOfWeek, first_section:l.beginNumber, sections:l.length, date};
    })};
  }
  async materialsPage(c, id = 0, enc = '') {
    const params = {...this.ids(c), ut:'s'};
    if (id) Object.assign(params, {dataId:id, enc});
    const page=await this.request('materials',params);
    if(!/<dt\b[^>]*\bonclick\s*=\s*(['"])toOpen\(/i.test(page))
      fail('课程资料页未返回可确认的列表或明确空状态。','upstream_unrecognized');
    return page;
  }
  async materials(c,id=0,enc='') {
    const page=await this.materialsPage(c,id,enc);
    return [...page.matchAll(/<dt onclick="toOpen\('([^']*)','([^']*)',(\d+),'([^']*)',\s*'([^']*)','([^']*)',([^,]+),([^,]+),'([^']*)','([^']*)'/g)]
      .map(m => ({name: safeDecodeURIComponent(m[1]), type:m[2], id:m[3], enc:m[10]}));
  }
  async search(c, keyword, depth) {
    const queue = [{id:0, enc:'', prefix:'', level:1}];
    const visited = new Set();
    const items = [];
    let depthLimited=false;
    while (queue.length && items.length < 50 && visited.size < 30) {
      const node = queue.shift();
      if (visited.has(node.id)) continue;
      visited.add(node.id);
      for (const {name,type,id,enc} of await this.materials(c,node.id,node.enc)) {
        const path = node.prefix + name;
        if (path.toLowerCase().includes(keyword.toLowerCase())) items.push({name,type,path});
        if (type === 'afolder') {
          if(node.level < depth)queue.push({id,enc,prefix:path+'/',level:node.level+1});
          else depthLimited=true;
        }
      }
    }
    return {items:items.slice(0,50), truncated: Boolean(depthLimited || queue.length || items.length > 50)};
  }
  async #workRoute(c) {
    const part = await this.coursePage(c);
    const enc = hidden(part, 'workEnc');
    if (!enc) fail('课程未返回作业访问参数。');
    return {enc,openc:hidden(part,'openc'),stuenc:hidden(part,'enc')};
  }
  // Coalesce only concurrent reads in this request. Never cache list positions across calls.
  #homeworkReads = new Map();
  async homework(c) {
    if (!c.id) return this.#loadHomework(c);
    const existing=this.#homeworkReads.get(c.id);
    if (existing) return existing;
    const read=this.#loadHomework(c);
    this.#homeworkReads.set(c.id,read);
    try { return await read; }
    finally { this.#homeworkReads.delete(c.id); }
  }
  async #loadHomework(c) {
    const routes=this.#navigation?.workRoutes;
    const cached=routes?.get(c.id);
    const fromCache=cached?.expires>Date.now();
    const load=async () => {
      const route=await this.#workRoute(c);
      if (routes) {
        routes.set(c.id,{route,expires:Date.now()+navigationTtl});
        if (routes.size>navigationRouteLimit) routes.delete(routes.keys().next().value);
      }
      return route;
    };
    const parseList=({html:page,pageUrl})=>{
      const items = [];
      for (const row of homeworkNodes(homeworkTree(page))) {
        if (row.tag!=='li' || !/^goTask\s*\(/.test(row.attrs.onclick ?? '') || !row.attrs.data) continue;
        const fields = [...homeworkNodes(row,node=>node!==row && node.tag==='li')];
        const field = name => fields.find(node=>node.tag==='p' && (node.attrs.class ?? '').split(/\s+/).includes(name));
        const title = homeworkText(field('overHidden2'),decode).trim();
        const statusNode = field('status');
        if (!title || !statusNode) continue;
        const raw = decode(row.attrs.data.trim());
        // Decode only if the entire upstream link was URL-encoded.
        const link = /^(?:https?%3a%2f%2f|%2f)/i.test(raw) ? decode(safeDecodeURIComponent(raw)) : raw;
        let url;
        try { url = new URL(link,pageUrl).href; } catch { continue; }
        items.push({index:items.length+1,title,status:homeworkText(statusNode,decode).trim(),url});
      }
      return nonemptyOrUnknown(items,'作业页');
    };
    const list=async route=>parseList(await this.request('homework',{courseId:c.courseid,classId:c.clazzid,cpi:c.cpi,
      ut:'s',...route,t:Date.now(),isdisplaytable:2}));
    try{return await list(fromCache?cached.route:await load());}
    catch(error){
      if(!(fromCache&&error instanceof CampusError&&['work_route_rejected','upstream_unrecognized'].includes(error.code)))throw error;
      if(routes.get(c.id)===cached)routes.delete(c.id);
      return list(await load());
    }
  }
  async homeworkReview(course, item) {
    if (!item) fail('作业序号超出范围。');
    const link = new URL(item.url);
    if (!['已互评','待互评','互评中','互评'].includes(item.status) ||
        !moocReadPaths.peer.test(link.pathname) || link.origin !== 'https://mooc1.chaoxing.com' ||
        link.username || link.password) fail('此条目没有本人可见的互评记录入口。');
    const ids = {courseId:course.courseid,classId:course.clazzid,cpi:course.cpi};
    for (const [key,value] of Object.entries(ids)) {
      const values = link.searchParams.getAll(key);
      if (values.length !== 1 || values[0] !== value) fail('互评链接与当前课程不匹配。');
    }
    if (link.hash || [...link.searchParams.keys()].some(key => !['courseId','classId','cpi','workId','answerId','enc'].includes(key))) {
      fail('互评链接包含未识别的参数。');
    }
    for (const key of ['workId','answerId','enc']) {
      const values = link.searchParams.getAll(key);
      if (values.length !== 1 || !values[0]) fail('互评链接缺少上游授权参数。');
    }
    const body = await this.request('peer',{},link.href);
    if (!hasHomeworkPeerPage(body)) fail('学习通当前页面没有可验证的互评入口。');
    return {title:item.title,index:item.index,status:item.status,entry_verified:true,
      details_available:false, detail_status:'此页面未提供可单独验证为本人记录的互评明细。'};
  }
  async homeworkAttachmentList(item, includeEvidence = false) {
    if (!item) fail('作业序号超出范围。');
    const teacherOnly = unsubmittedStatus(item.status);
    if (!teacherOnly && !/^(?:已完成|已批阅|已批改|待批阅|已提交)$/.test(item.status)) {
      fail('此条目没有可查询的本人作业附件入口。','unsupported_homework_status');
    }
    const {html,pageUrl,submissionPage,submittedRecord} = await this.homeworkPageForRead(item,true);
    const onAssignedPage = assignedWorkPath.test(new URL(pageUrl).pathname);
    const submittedEditors = submittedRecord ? pendingHomeworkContent(html,decode,submittedRecord).submissions : [];
    const files = findHomeworkAttachments(html,pageUrl,false,teacherOnly || onAssignedPage,onAssignedPage || teacherOnly,submittedEditors)
      .map(file=>({...file,pageUrl}));
    if (submissionPage) {
      const submitted = findHomeworkAttachments(submissionPage.html,submissionPage.pageUrl)
        .filter(file=>file.source==='student_submission');
      files.push(...submitted.map(file=>({...file,pageUrl:submissionPage.pageUrl})));
    }
    const attachmentTotal=files.length;
    const evidence = includeEvidence && teacherOnly && !files.length ? teacherAttachmentEvidence(html,pageUrl) : null;
    const submissionScope = pendingSubmission(item.status) && !files.some(file=>file.source==='student_submission') ?
      'submission_attachments_not_exposed' : null;
    const identified = await Promise.all(files.slice(0,40).map(async (file,index)=>{
      const ids = ['objectId','objectid','fileId','fileid','id'].map(k=>file.url?.searchParams.get(k)??'');
      const fingerprint = [file.url?.origin,file.url?.pathname,file.name,file.source,...ids,index].join('|');
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(fingerprint)));
      const id = [...digest.subarray(0,12)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
      return {...file,id};
    }));
    return {files:identified,evidence,submissionScope,attachmentTotal,attachmentsTruncated:attachmentTotal>40};
  }
  async openTeacherPage(course,item) {
    const source = new URL(item.url);
    const id = assignedWorkIdentity(source);
    if (!unsubmittedStatus(item.status) || !id || !id.startsWith(course.courseid+':'+course.clazzid+':'))
      fail('未能核对未交作业与课程。');
    const page = await this.request('assignedDetail',{},source.href);
    const final = new URL(page.pageUrl);
    if (assignedWorkIdentity(final)!==id) fail('作业标识已变化。');
    if (allowedAssignedWork(source,final) || teacherHomeworkQuestions(page.html,decode).length) return page;
    return this.followTeacherLink(item,source,page);
  }
  async homeworkPageForRead(item,allowAssignedPage) {
    if (item.teacherPage && unsubmittedStatus(item.status)) return item.teacherPage;
    const source = new URL(item.url);
    if (!allowAssignedPage || !pendingSubmission(item.status)) {
      if(assignedWorkPath.test(source.pathname)) unverifiedWorkRoute();
      return this.request('attachmentDetail',{},source.href);
    }
    const page = await this.request('assignedDetail',{},source.href);
    const finalUrl = new URL(page.pageUrl);
    if (assignedWorkPath.test(finalUrl.pathname)) {
      if (!pendingSubmission(item.status) || !allowedAssignedWork(source,finalUrl)) return page;
      const recordId = url=>{
        const matches = [...url.searchParams].filter(([key])=>key.toLowerCase()==='answerid');
        return matches.length===1 && /^[1-9]\d{0,19}$/.test(matches[0][1]) ? matches[0][1] : null;
      };
      const answerId = recordId(finalUrl);
      const sourceHasRecord = [...source.searchParams.keys()].some(key=>key.toLowerCase()==='answerid');
      if (!answerId || sourceHasRecord && recordId(source)!==answerId) return page;
      const workId = assignedWorkIdentity(finalUrl).split(':')[2];
      return {...page,submittedRecord:{workId,answerId}};
    }
    return this.followTeacherLink(item,source,page);
  }
  async followTeacherLink(item,source,page) {
    const links = new Set();
    for (const node of homeworkNodes(homeworkTree(page.html))) {
      if (node.tag !== 'a' || !node.attrs.href) continue;
      let link;
      try { link = new URL(decode(node.attrs.href),page.pageUrl); } catch { continue; }
      if (allowedAssignedWork(source,link)) links.add(link.href);
    }
    if (links.size > 1) fail('页面提供了多个教师题面入口，无法确认当前作业。');
    if (!links.size) return page;
    const assigned = await this.request('assignedDetail',{},[...links][0]);
    if (assignedWorkIdentity(new URL(assigned.pageUrl))!==assignedWorkIdentity(source)) fail('作业标识已变化。');
    const detailUrl = new URL(page.pageUrl);
    if (pendingSubmission(item.status) && /\/view\/?$/.test(detailUrl.pathname) &&
        assignedWorkIdentity(detailUrl) === assignedWorkIdentity(source)) {
      return {...assigned,submissionPage:page};
    }
    return assigned;
  }
  async homeworkAttachmentEntry(item,id) {
    const {files} = await this.homeworkAttachmentList(item);
    const file = files.find(f=>f.id===id);
    if (!file) fail('找不到此附件，请重新列出该作业的附件。');
    if (['disabled','preview_only'].includes(file.download_status)) fail('学习通页面未开放此附件的下载，请在官方页面查看。');
    if (file.unavailable) fail('学习通未提供可验证的附件下载入口，请在官方页面查看。');
    return file;
  }
  async homeworkAttachment(item,id) {
    const file = await this.homeworkAttachmentEntry(item,id);
    if (file.statusUrl) {
      const body = await this.request('attachmentStatus',{},file.statusUrl,undefined,0,file.pageUrl);
      let status;
      try { status = JSON.parse(body); } catch { fail('学习通附件状态未返回有效数据。'); }
      if (status?.status!=='success' || !status.download) fail('学习通未提供文件下载链接，链接可能已过期或附件权限不足。');
      const download = attachmentDownloadTarget(status.download,file.statusUrl);
      if (!download || isAttachmentPreview(download)) fail('学习通返回了未识别的附件下载链接。');
      return readAttachmentBytes(await this.request('attachment',{},download.href,undefined,0,file.pageUrl),file);
    }
    if (!isAttachmentPreview(file.url)) return readAttachmentBytes(await this.request('attachment',{},file.url.href,undefined,0,file.pageUrl),file);
    const preview = await this.request('attachmentPreview',{},file.url.href,undefined,0,file.pageUrl);
    if (preview instanceof Response) return readAttachmentBytes(preview,file);
    const candidates = findHomeworkAttachments(preview,file.url.href,true).filter(link=>!link.unavailable && !isAttachmentPreview(link.url));
    const buttons = candidates.filter(link=>link.downloadButton);
    const links = buttons.length ? buttons : candidates;
    const matching = links.filter(link=>link.name===file.name);
    const resolved = matching.length===1 ? matching[0] : links.length===1 ? links[0] : null;
    if (!resolved) fail('学习通预览页未提供可确认的附件下载链接。');
    return readAttachmentBytes(await this.request('attachment',{},resolved.url.href,undefined,0,file.url.href),file);
  }
  async homeworkQuestionList(course,item) {
    if (!item) fail('作业序号超出范围。');
    if (!unsubmittedStatus(item.status)) {
      const {metadata,questions} = await this.homeworkRead(item);
      const partial=(metadata.question_count!==null&&metadata.question_count!==questions.length)||
        questions.some((q,i)=>q.number!==i+1);
      return {metadata,questions,question_scope:'own_submitted',question_access:partial?'partial':'available',
        ...(partial?{question_access_note:'作业页面只返回部分可识别题目，保留原题号。'}:{})};
    }
    const unavailable = () => ({metadata:this.homeworkMetadata(item,''),questions:[],
      question_scope:'teacher_visible',question_access:'not_exposed',
      question_access_note:'未找到无需进入作答页的教师题面，未访问未经验证的作答入口。请在学习通查看或提供截图。'});
    const url = new URL(item.url);
    const identity = assignedWorkIdentity(url);
    if (!identity || identity.split(':')[0]!==course.courseid || identity.split(':')[1]!==course.clazzid) return unavailable();
    let page;
    try{page=await this.homeworkPageForRead(item,true);}
    catch(error){if(error instanceof CampusError&&error.code==='readonly_route_unverified')return unavailable();throw error;}
    const finalUrl = new URL(page.pageUrl);
    if (assignedWorkIdentity(finalUrl)!==identity) return unavailable();
    const metadata = this.homeworkMetadata(item,page.html);
    const questions = teacherHomeworkQuestions(page.html,decode);
    const incomplete = metadata.question_count!=null && questions.length!==metadata.question_count ||
      questions.some(q=>q.option_access==='not_exposed');
    return {metadata,questions,question_scope:'teacher_visible',
      question_access:!questions.length ? 'not_exposed' : incomplete ? 'partial' : 'available',
      ...(!questions.length || incomplete ? {question_access_note:'只返回页面实际显示的教师题面和选项；缺失内容请从官方页面查看或提供截图。'} : {})};
  }
  async homeworkRead(item) {
    if (!item) fail('作业序号超出范围。');
    if (!/^(?:已完成|已批阅|已批改|待批阅|已提交)$/.test(item.status)) {
      fail('仅可从本人已提交的作业记录读取题目和作答。');
    }
    const page = await this.homeworkPageForRead(item,pendingSubmission(item.status));
    const metadata = this.homeworkMetadata(item,page.html);
    const questions = readHomeworkQuestions(page,item.status,metadata);
    if (!questions?.length) fail('学习通当前页面没有可识别的本人作答题目。');
    return {metadata,questions};
  }
  async detail(item, course, includeAvailability = false) {
    if (!item) fail('作业序号超出范围。');
    if (course && moocReadPaths.peer.test(new URL(item.url).pathname)) {
      const peerReview = await this.homeworkReview(course,item);
      return {...this.homeworkMetadata(item,''),peer_review:peerReview};
    }
    let page;
    try{page=await this.homeworkPageForRead(item,pendingSubmission(item.status));}
    catch(error){
      if(error instanceof CampusError&&error.code==='readonly_route_unverified')
        return {...this.homeworkMetadata(item,''),deadline_status:'not_checked_readonly',detail_access:'not_exposed'};
      throw error;
    }
    const metadata = this.homeworkMetadata(item,page.html);
    if (!includeAvailability || !/^(?:已完成|已批阅|已批改|待批阅|已提交)$/.test(item.status)) return metadata;
    const questions = readHomeworkQuestions(page,item.status,metadata);
    if (!questions?.length) return metadata;
    return {...metadata,available_content:{
      questions:questions.length,
      student_answers:questions.filter(q => q.student_answer?.text || q.student_answer?.images.length || q.student_answer?.formulas.length).length,
      published_answers:questions.filter(q => q.published_answer).length,
      graded_questions:questions.filter(q => q.grading.score != null || q.grading.verdict != null).length,
      questions_with_points:questions.filter(q => q.points != null).length,
      incorrect_questions:questions.filter(q => q.grading.verdict === 'incorrect').length,
      partial_credit_questions:questions.filter(q => q.grading.verdict === 'partial').length,
    }};
  }
  homeworkMetadata(item,html) {
    const {index,title,status} = item;
    const tree = homeworkTree(html);
    const info = homeworkText(tree,decode,node=>(node.attrs.class ?? '').split(/\s+/)
      .some(name=>['mark_table','questionLi','mark_item','qtContent','stuAnswerContent','rightAnswerContent','stem_answer'].includes(name)))
      .replace(/\s+/g,' ').trim();
    const timing = info.match(/作答时间[:：]\s*((?:\d{4}-)?\d{1,2}-\d{1,2}\s+\d{1,2}:\d{2})\s*至\s*((?:\d{4}-)?\d{1,2}-\d{1,2}\s+\d{1,2}:\d{2})/);
    const validTime=value=>{
      if(!value)return null;
      const m=value.match(/^(?:(\d{4})-)?(\d{1,2})-(\d{1,2})\s+(\d{1,2}):(\d{2})$/);
      if(!m)return null;
      const [,y,month,day,h,min]=m;
      if(Number(h)>23||Number(min)>59||Number(month)<1||Number(month)>12||Number(day)<1)return null;
      const year=Number(y??2000);
      if(year<2000||year>2100||new Date(Date.UTC(year,Number(month),Number(day))).getUTCDate()!==Number(day))return null;
      return value;
    };
    const score = /^(?:已完成|已批阅|已批改)$/.test(status) ?
      info.match(/(?:智能分析|得分|总评|成绩|批阅)[:：]?\s*(\d+(?:\.\d+)?)\s*分/)?.[1] : undefined;
    return {index,title,status,question_count:Number(info.match(/题量[:：]\s*(\d+)/)?.[1]) || null,
      full_score:Number(info.match(/满分[:：]\s*(\d+(?:\.\d+)?)/)?.[1]) || null, start_time:validTime(timing?.[1]),
      deadline:validTime(timing?.[2]), timezone:'Asia/Shanghai',
      score:score===undefined ? null : Number(score)};
  }
  async exams() {
    const page = await this.request('exams');
    const results=[...page.matchAll(/<tr[^>]*class="dataTr"[^>]*>([\s\S]*?)<\/tr>/g)]
      .map(r => [...r[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(t => plain(t[1])))
      .filter(row => row.length >= 9).map(([, name,time,duration,status,answer_status,score,format]) =>
        ({name,time,duration,status,answer_status,score,format})).filter(x=>x.name);
    return nonemptyOrUnknown(results,'考试页');
  }
  async chapters(c, includeNodes) {
    const part = await this.coursePage(c);
    const enc = hidden(part,'enc');
    if (!enc) fail('课程未返回章节访问参数。');
    const page = await this.request('chapters',{...this.ids(c),enc,openc:hidden(part,'openc'),fromMiddle:1,ut:'s',t:Date.now()});
    const totals = page.match(/已完成任务点[:：]\s*<span[^>]*>(\d+)<\/span>\s*\/\s*(\d+)/);
    const progress = totals ? {completed:Number(totals[1]),total:Number(totals[2])} : null;
    if (!includeNodes) {if(!progress)fail('章节页未返回可确认的学习进度。','upstream_unrecognized');return {course:c.name,progress,...(progress.total===0?{progress_status:'no_task_points_reported',source:'chaoxing'}:{})};}
    const nodes = [...page.matchAll(/<div class="catalog_num fl"><span><i><em[^>]*>(\d+)<\/em><\/i><\/span><\/div>\s*<div class="catalog_name newCatalog_name"[^>]*>\s*<a class="clicktitle">\s*<span title="([^"]*)"/g)]
      .map(m => [m.index,{level:0,number:m[1],name:decode(m[2])}]);
    for (const m of page.matchAll(/<div class="chapter_item"[^>]*title="([^"]*)"/g)) {
      const part = page.slice(m.index,m.index+2200).split('</li>')[0];
      const number = part.match(/<span class="catalog_sbar">([\d.]+)<\/span>/)?.[1];
      if (!number) continue;
      const remaining = part.match(/<span class="catalog_points_yi">(\d+)<\/span>/)?.[1];
      const status = part.includes('icon_yiwanc') ? '已完成' : remaining ? remaining+' 个待完成' :
        part.includes('暂未开放') ? '未开放' : '无任务点';
      nodes.push([m.index,{level:1,number,name:decode(m[1]),status}]);
    }
    // An explicit zero total is evidence about tasks only, never proof of an empty syllabus.
    if (!nodes.length && progress?.completed===0 && progress.total===0)
      return {course:c.name,progress,nodes:[],source:'chaoxing',chapters_status:'empty_unverified',progress_status:'no_task_points_reported'};
    nonemptyOrUnknown(nodes,'章节页');
    return {course:c.name,progress,...(progress?.total===0?{progress_status:'no_task_points_reported'}:{}),nodes:nodes.sort((a,b) => a[0]-b[0]).map(n => n[1])};
  }
  async notices(limit, unread, keyword, includeCoverage=false) {
    const items = [];
    let cursor = '';
    const query = keyword.toLowerCase();
    let complete=false, pagesRead=0;
    for (let i=0;i<5 && items.length<limit;i++) {
      const reply = parseJson(await this.request('notices',{type:0,notice_type:0,lastValue:cursor,sort:0,folderUUID:'',
        kw:'',startTime:'',endTime:'',gKw:'',gName:'',year:'',tag:'',fidsCode:'',filterSenderPuids:'',filterTags:''}),'通知接口');
      if (!reply?.status || !Array.isArray(reply.notices?.list)) fail('通知接口未返回可识别的结果。');
      const page = reply.notices;
      pagesRead++;
      for (const n of page.list) {
        const title = plain(n.title);
        const body = plain(n.content);
        const isUnread = String(n.isread) === '0';
        if ((!unread || isUnread) && (title+'\n'+body).toLowerCase().includes(query)) items.push({title,summary:body.slice(0,160),
          unread:isUnread,time:fallback(n.insertTime ?? n.sendTime,null)});
      }
      if (!page.list.length || page.lastPage){complete=true;break;}
      if(!page.lastGetId || page.lastGetId===cursor)break;
      cursor = page.lastGetId;
    }
    const bounded=items.slice(0,limit);
    return includeCoverage ? {items:bounded,pages_checked:pagesRead,coverage:complete&&items.length<=limit?'complete':'partial',truncated:!complete||items.length>limit}:bounded;
  }
}
