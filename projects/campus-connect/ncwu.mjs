import {homeworkTree, homeworkNodes, homeworkText} from './homework.mjs';
import {CampusError, decode, readBoundedText} from './shared.mjs';

export const noticeSources = {
  school: ['学校官网','https://www.ncwu.edu.cn/xxtz.htm'],
  academic: ['教务处','https://www2.ncwu.edu.cn/jiaowu/jwdt/tzgg.htm'],
  student: ['学生工作处','https://www2.ncwu.edu.cn/xsc/xwtz/tzgg.htm'],
  jianghuai: ['江淮校区','https://www2.ncwu.edu.cn/jhxq/tzgg.htm'],
};
const calendarUrl = 'https://www2.ncwu.edu.cn/jiaowu/info/1028/1435.htm';
const ncwuOrigins = new Set(['https://www.ncwu.edu.cn','https://ncwu.edu.cn','https://www2.ncwu.edu.cn']);
const noticeTtl = 1800000;
const noticeCaches = new WeakMap();
const noticeFail = message => { throw new CampusError(message); };
const nodes = node => [...homeworkNodes(node)];
const phrase = node => homeworkText(node,decode).replace(/\s+/g,' ').trim();
const classesOf = node => (node.attrs.class ?? '').split(/\s+/);
const childClass = (node,...labels) => nodes(node).find(n => labels.some(label => classesOf(n).includes(label)));
const publicationDate = /\b(20\d{2})\s*[-年]\s*(\d{1,2})\s*[-月]\s*(\d{1,2})(?!\d)日?/;
function isoDate(match) {
  if (!match) return null;
  const [,year,month,day] = match;
  const iso = [year,month.padStart(2,'0'),day.padStart(2,'0')].join('-');
  const parsed = new Date(iso);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0,10)===iso ? iso : null;
}
function articleDate(all, body) {
  const metadata = all.filter(n=>n.tag==='meta' &&
    /^(?:article:published_time|datepublished|pubdate|publishdate|published_time)$/i.test(n.attrs.property ?? n.attrs.name ?? n.attrs.itemprop ?? ''));
  for (const node of metadata) {
    const date = isoDate(decode(node.attrs.content ?? '').match(publicationDate));
    if (date) return date;
  }
  const outsideBody = new Set(nodes(body));
  // Require a publication label outside the article before using page text.
  const label = new RegExp('(?:发布日期|发布时间)\\s*[:：]\\s*'+publicationDate.source);
  const labeled = [...new Set(all.filter(n=>!outsideBody.has(n) && ['div','p','span','time','td'].includes(n.tag))
    .map(n=>homeworkText(n,decode,child=>outsideBody.has(child)).replace(/\s+/g,' ').trim())
    .filter(value=>value.length<=250)
    .map(value=>isoDate(value.match(label))).filter(Boolean))];
  if (labeled.length) return labeled.length===1 ? labeled[0] : null;
  for (const node of all) {
    if (!outsideBody.has(node) && classesOf(node).some(c=>['publish-info','mygege'].includes(c))) {
      const date = isoDate(phrase(node).match(publicationDate));
      if (date) return date;
    }
  }
  return null;
}
function articleTitle(raw) {
  return raw.replace(/\s*[-–—_｜|]\s*(?:欢迎访问(?:华北水利水电大学|华水)(?:江淮校区|教务处|学生工作处)?|华北水利水电大学(?:江淮校区|教务处|学生工作处)?|教务处(?:[（(]教学质量监控与评价中心[）)])?|学生工作处|江淮校区)\s*$/u,'').trim() || raw;
}
function ncwuUrl(value, base) {
  try {
    const url = new URL(decode(value),base);
    if (!ncwuOrigins.has(url.origin) || url.username || url.password) return null;
    url.hash = '';
    return url;
  } catch { return null; }
}
function articleUrl(value,base) {
  const url = ncwuUrl(value,base);
  if (!url) return null;
  const jsp = url.pathname.match(/^(\/(?:jiaowu\/|xsc\/|jhxq\/)?)content\.jsp$/);
  if (jsp && url.searchParams.get('urltype') === 'news.NewsContentUrl') {
    const category = url.searchParams.get('wbtreeid');
    const id = url.searchParams.get('wbnewsid');
    if (/^\d+$/.test(category ?? '') && /^\d+$/.test(id ?? '')) {
      url.pathname = jsp[1]+'info/'+category+'/'+id+'.htm';
    }
  }
  const path = url.pathname.match(/^\/(?:(jiaowu|xsc|jhxq)\/)?info\/(\d{1,8})\/(\d{1,12})\.htm$/);
  if (!path || (path[1] ? url.hostname !== 'www2.ncwu.edu.cn' : url.hostname === 'www2.ncwu.edu.cn')) return null;
  url.search = '';
  if (url.hostname === 'ncwu.edu.cn') url.hostname = 'www.ncwu.edu.cn';
  return url.href;
}
function matchingListPage(url,root) {
  if (!url || url.origin !== root.origin || url.search) return false;
  const prefix = root.pathname.slice(0,-4)+'/';
  return url.pathname === root.pathname ||
    (url.pathname.startsWith(prefix) && /^\d+\.htm$/.test(url.pathname.slice(prefix.length)));
}
async function readNcwuHtml(url,fetcher,allowed) {
  let noticeCache = noticeCaches.get(fetcher);
  if (!noticeCache) {
    noticeCache = new Map();
    noticeCaches.set(fetcher,noticeCache);
  }
  const saved = noticeCache.get(url);
  if (saved && Date.now()-saved.timestamp < noticeTtl && allowed(new URL(saved.url))) return saved;
  try {
    let target = url;
    for (let hop=0;hop<3;hop++) {
      const response = await fetcher(target,{method:'GET',redirect:'manual',headers:{accept:'text/html'},
        signal:typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(9000) : undefined});
      if ([301,302,303,307,308].includes(response.status)) {
        const next = ncwuUrl(response.headers.get('location') ?? '',target);
        if (!next || !allowed(next)) noticeFail('官网跳转目标不在此查询范围内。');
        target = next.href;
        continue;
      }
      if (!response.ok) noticeFail('官网返回 HTTP '+response.status+'。');
      const html = await readBoundedText(response,2*1024*1024);
      if (!/<(?:html|body)\b/i.test(html)) noticeFail('官网未返回可解析的 HTML 页面。');
      const entry = {html,timestamp:Date.now(),url:target};
      noticeCache.delete(url);
      noticeCache.set(url,entry);
      if (noticeCache.size>40) noticeCache.delete(noticeCache.keys().next().value);
      return entry;
    }
    noticeFail('官网跳转次数过多。');
  } catch (error) {
    if (error instanceof CampusError) throw error;
    noticeFail('暂时无法连接学校官网，请稍后重试。');
  }
}
function listDate(row) {
  const field = childClass(row,'time','date');
  if (field) {
    const [day,yearMonth] = phrase(field).split(/\s+/);
    if (/^\d{1,2}$/.test(day) && /^\d{4}-\d\d$/.test(yearMonth ?? '')) {
      const date = isoDate((yearMonth+'-'+day).match(publicationDate));
      if (date) return {date,month_day:null};
    }
  }
  const full = phrase(row).match(publicationDate);
  const short = nodes(row).filter(n => n.tag==='span').map(phrase).find(t => /^\d\d-\d\d$/.test(t));
  return {date:isoDate(full),month_day:short ?? null};
}
function noticeListHtml(html,base,source) {
  const tree = homeworkTree(html);
  const all = nodes(tree);
  const rows = all.filter(n => classesOf(n).some(c => ['list-media','news-item'].includes(c)) ||
    (n.tag==='li' && (/^line_u\d+_\d+$/.test(n.attrs.id ?? '') || classesOf(n).some(c => c === 'fl' || c === 'fr'))));
  const items = [];
  for (const row of rows) {
    const links = nodes(row).filter(n => n.tag==='a' && n.attrs.href);
    for (const link of links) {
      const url = articleUrl(link.attrs.href,base);
      const title = decode(link.attrs.title ?? '') || phrase(nodes(link).find(n => ['em','h5'].includes(n.tag)) ?? link);
      if (!url || !title || title.length>400) continue;
      items.push({title,url,source,...listDate(row),summary:phrase(childClass(row,'summary','detail')).slice(0,500) || null});
    }
  }
  const next = all.find(n => n.tag==='a' && ['下页','下一页','下一页>'].includes(phrase(n)));
  return {items,next:next?.attrs.href ? ncwuUrl(next.attrs.href,base) : null};
}
export async function ncwuList(source,page,keyword,depth,fetcher) {
  const names = source ? [source] : Object.keys(noticeSources);
  const query = keyword?.normalize('NFKC').toLocaleLowerCase();
  const results = await Promise.all(names.map(async key => {
    const root = new URL(noticeSources[key][1]);
    const allowed = url => matchingListPage(url,root);
    let next = root;
    const items = [],seenPages=new Set();
    const maxPage=Math.min(page+depth-1,10);
    try {
      for(let n=1;n<=maxPage&&next&&allowed(next)&&!seenPages.has(next.href);n++){
        seenPages.add(next.href);
        const entry=await readNcwuHtml(next.href,fetcher,allowed);
        const parsed=noticeListHtml(entry.html,entry.url,key);
        if(!parsed.items.length)noticeFail('官网栏目结构已变化，未识别到公告。');
        if(n>=page)items.push(...parsed.items);
        next=parsed.next;
      }
      const more=Boolean(next&&allowed(next)&&!seenPages.has(next.href));
      return {source:key,items,has_more:more&&maxPage<10,capped:more&&maxPage===10,coverage:'complete'};
    }catch(error){
      return {source:key,items,has_more:null,capped:false,coverage:'partial',error:error instanceof CampusError?error.message:'官网读取失败。'};
    }
  }));
  const foundUrls = new Set();
  const items = [];
  for (const group of results) for (const item of group.items) {
    const search = (item.title+' '+(item.summary ?? '')).normalize('NFKC').toLocaleLowerCase();
    if (query && !search.includes(query) || foundUrls.has(item.url)) continue;
    foundUrls.add(item.url);
    items.push(item);
  }
  return {page,requested_pages_per_source:depth,next_page:page+depth<=10 && results.some(r=>r.has_more) ? page+depth : null,
    cache_ttl_seconds:1800,
    sources:results.map(({source,has_more,capped,coverage,error}) => ({source,name:noticeSources[source][0],has_more,capped,coverage,error})),items};
}
export async function ncwuArticle(input,fetcher) {
  const url = articleUrl(input);
  if (!url) throw new CampusError('请使用通知查询返回的学校官网正文链接。','invalid_argument');
  const entry = await readNcwuHtml(url,fetcher,next => articleUrl(next.href) === url);
  const tree = homeworkTree(entry.html);
  const all = nodes(tree);
  const body = all.find(n => /^vsb_content(?:_\d+)?$/.test(n.attrs.id ?? '')) ?? childClass(tree,'v_news_content');
  if (!body) noticeFail('官网页面中未识别到公告正文。');
  const title = phrase(all.find(n => (n.tag==='h2' || n.tag==='h3') && classesOf(n).some(c=>['mydetitle','tit','article-title'].includes(c)))) ||
    phrase(nodes(childClass(tree,'article')).find(n => n.tag==='h2')) ||
    phrase(all.find(n => n.tag==='title'));
  const date = articleDate(all,body);
  const attachments = new Map();
  for (const link of all.filter(n => n.tag==='a' && n.attrs.href)) {
    const href = ncwuUrl(link.attrs.href,entry.url);
    if (!href || !(/^\/system\/_content\/download\.jsp$/.test(href.pathname) &&
        href.searchParams.get('urltype')?.toLowerCase() === 'news.downloadattachurl' ||
        /\.(pdf|docx?|xlsx?|pptx?|zip|rar|jpe?g|png)$/i.test(href.pathname))) continue;
    attachments.set(href.href,{name:phrase(link) || decode(link.attrs.title ?? '') || href.pathname.split('/').at(-1),url:href.href});
  }
  const content = homeworkText(body,decode).replace(/[^\S\n]+/g,' ').replace(/\n[ \n]+/g,'\n').trim();
  return {url,title:articleTitle(title),date,body:content.slice(0,18000),truncated:content.length>18000,
    attachments:[...attachments.values()].slice(0,60),attachment_total:attachments.size,attachments_truncated:attachments.size>60,fetched_at:new Date(entry.timestamp).toISOString(),cache_ttl_seconds:1800};
}
export async function ncwuCalendar(fetcher) {
  const calendar = await ncwuArticle(calendarUrl,fetcher);
  return {...calendar,page_date:calendar.date,attachments:calendar.attachments.map(attachment=>{
    const years = attachment.name.match(/\b(20\d{2})\s*[-–—至]\s*(20\d{2})\s*学年/);
    const academic_year = years && Number(years[2])===Number(years[1])+1 ? years[1]+'-'+years[2] : null;
    return {...attachment,academic_year};
  })};
}
