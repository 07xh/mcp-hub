import test from 'node:test';
import assert from 'node:assert/strict';
import {ncwuList,ncwuArticle,ncwuCalendar,noticeSources} from './ncwu.mjs';
import {createWorker} from './worker.mjs';

const schoolPage = noticeSources.school[1];
const article = 'https://www.ncwu.edu.cn/info/12/34.htm';
const row = (href,date='2026-12-09') =>
  `<li id="line_u1_1"><a href="${href}">关于放假的通知</a><span>${date}</span></li>`;
const list = rows=>'<html><body><ul>'+rows+'</ul></body></html>';

test('uses normalized URL identity and preserves distinct announcements with the same title',async()=>{
  const fetcher = async url => new Response(list(
    url===schoolPage ? row('/info/12/34.htm?a=1')+row('https://ncwu.edu.cn/info/12/34.htm#same')+row('/info/12/35.htm','2025-12-09')
      : row(new URL(url).pathname.split('/').slice(0,2).join('/')+'/info/12/34.htm')));
  const result = await ncwuList(undefined,1,'放假',1,fetcher);
  assert.equal(result.items.length,5);
  assert.equal(result.items.filter(item=>item.source==='school').length,2);
  assert.equal(result.items[0].url,article);
});

test('queries in flight stay within their request, and completed HTML can be reused',async()=>{
  const pending = [];
  const fetcher = ()=>new Promise(resolve=>pending.push(resolve));
  const one = ncwuList('school',1,undefined,1,fetcher);
  const two = ncwuList('school',1,undefined,1,fetcher);
  assert.equal(pending.length,2);
  for (const done of pending) done(new Response(list(row('/info/12/34.htm'))));
  assert.deepEqual(await one,await two);
  assert.deepEqual(await ncwuList('school',1,undefined,1,fetcher),await one);
  assert.equal(pending.length,2);
});

test('extracts article body and valid attachments while rejecting unapproved destinations',async()=>{
  const html = '<html><title>测试通知</title><body><div id="vsb_content">一段公告正文</div>'+
    '<a href="/files/test.pdf">附件</a><a href="https://outside.example/f.pdf">站外文件</a></body></html>';
  const result = await ncwuArticle(article,async()=>new Response(html));
  assert.equal(result.body,'一段公告正文');
  assert.deepEqual(result.attachments,[{name:'附件',url:'https://www.ncwu.edu.cn/files/test.pdf'}]);
  let hops=0;
  await assert.rejects(ncwuArticle(article,async()=>{hops++;return Response.redirect('https://outside.example/f.pdf');}),/查询范围/);
  assert.equal(hops,1);
});

test('HTTP validates input separately from upstream failure',async()=>{
  const fetcher = async url => {
    if (url===noticeSources.school[1]) return new Response(list(row('/info/12/34.htm')));
    return new Response('unavailable',{status:503});
  };
  const worker = createWorker(fetcher);
  const get = (path,user='owner',env={ALLOWED_USER_IDS:'owner'}) =>worker.fetch(new Request('https://test.example/api/ncwu?'+path,
    {headers:{'oai-authenticated-user-id':user}}),env);
  assert.equal((await get('source=school','other')).status,401);
  assert.equal((await get('source=school','owner',{})).status,401);
  assert.equal((await get('source=invalid')).status,400);
  assert.equal((await get('mode=detail&url=https://outside.example/x')).status,400);
  assert.equal((await get('mode=detail&url='+encodeURIComponent(article))).status,502);
  assert.equal((await get('source=academic')).status,502);
  const mixed = await get('');
  assert.equal(mixed.status,200);
  assert.equal((await mixed.json()).items.length,1);
});

test('extracts the labeled publication date and strips a site title suffix',async()=>{
  const html = '<html><title>通知-补充说明-欢迎访问华北水利水电大学江淮校区</title><body>'+
    '<div class="keywords">发布者:校区 发布日期:2026年11月7日 )</div>'+
    '<div id="vsb_content">截止日期：2026年11月30日<p>发布日期：2024年5月1日</p></div>'+
    '<div class="keywords">更新日期:2026-11-08</div></body></html>';
  const result = await ncwuArticle(article,async()=>new Response(html));
  assert.equal(result.title,'通知-补充说明');
  assert.equal(result.date,'2026-11-07');
  const stripped = html.replace('发布日期:2026年11月7日','发布日期:2026年2月30日');
  assert.equal((await ncwuArticle(article,async()=>new Response(stripped))).date,null);
  const metadata = html.replace('<title>','<meta property="article:published_time" content="2026-11-06T09:00:00+08:00"><title>');
  assert.equal((await ncwuArticle(article,async()=>new Response(metadata))).date,'2026-11-06');
});

test('preserves the calendar page date and separates explicit attachment years',async()=>{
  const html = '<html><title>学校校历-教务处（教学质量监控与评价中心）</title><body>'+
    '<div class="publish-info">审核人： | 发布日期：2021-05-10</div><div id="vsb_content">'+
    '<a href="/files/2026.jpg">2026-2027学年.jpg</a><a href="/files/other.pdf">历史校历</a></div></body></html>';
  const result = await ncwuCalendar(async()=>new Response(html));
  assert.equal(result.title,'学校校历');
  assert.equal(result.date,'2021-05-10');
  assert.equal(result.page_date,result.date);
  assert.deepEqual(result.attachments.map(a=>a.academic_year),['2026-2027',null]);
});
test('keeps earlier announcements when a subsequent page is unavailable',async()=>{
 const next='https://www.ncwu.edu.cn/xxtz/2.htm';
 const fetcher=async url=>url===schoolPage
   ?new Response(list(row('/info/12/34.htm')+`<a href="${next}">下一页</a>`))
   :new Response('维护',{status:503});
 const result=await ncwuList('school',1,undefined,2,fetcher);
 assert.equal(result.items.length,1);
 assert.equal(result.sources[0].coverage,'partial');
 assert.equal(result.sources[0].has_more,null);
});
test('list page cap gives an explicit stop and cannot request page 11',async()=>{
 const seen=[];
 const fetcher=async url=>{
   const n=Number(new URL(url).pathname.match(/\/(\d+)\.htm$/)?.[1]??1);
   seen.push(n);
   return new Response(list(row('/info/12/'+n+'.htm')+`<a href="https://www.ncwu.edu.cn/xxtz/${n+1}.htm">下一页</a>`));
 };
 const result=await ncwuList('school',9,undefined,3,fetcher);
 assert.equal(Math.max(...seen),10);
 assert.equal(result.next_page,null);
 assert.equal(result.sources[0].capped,true);
});
