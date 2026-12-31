import {connectHost,latestSelection,payload} from './bridge.mjs';
import {describe,contextBlock,detailFields} from './model.mjs';

const root=document.getElementById('card');
const icons={
  check:'M5 12.5 10 17l9-10',
  right:'m9 5 7 7-7 7',
  left:'m15 5-7 7 7 7',
  arrowUpRight:'M7 17 17 7 M9 7h8v8',
  external:'M14 5h5v5 M10 14 19 5 M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5',
  refresh:'M20 4v6h-6 M20 10a8.2 8.2 0 1 0-.7 6.4',
  book:'M5 3h14v18H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z M3 17h16 M8 8h6',
  list:'M4 6h16 M4 12h16 M4 18h10',
  back:'m15 18-6-6 6-6',
  cal:'M8 2v4 M16 2v4 M3 10h18 M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z'
};
function el(tag,cls,content){
  const n=document.createElement(tag);
  if(cls)n.className=cls;
  if(content!=null)n.textContent=content;
  return n;
}
function icon(name) {
  const ns='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  path.setAttribute('d',icons[name]);svg.append(path);return svg;
}
function button(title,cls,fn,glyph) {
  const b=el('button',cls);
  b.type='button';
  if(glyph) {b.setAttribute('aria-label',title);b.title=title;b.append(icon(glyph))}
  else b.textContent=title;
  b.addEventListener('click',fn);return b;
}

const selected=new Map(), history=[], details=new Map(), requests=new Map(), cache=new Map();
let screen, original, current, detailItem=null, generation=0, lastH=-1, frame, state='idle';
let displayMode='inline', requestedFullscreen=false, navDir='';
let footer, loader, refreshBtn, toastEl, status, observer, toastTimer;
const pageSize=12;
const cacheTtl=180000;

function size(){
  if(frame)return;
  frame=requestAnimationFrame(()=>{
    frame=0;
    const h=Math.ceil(root.getBoundingClientRect().height);
    if(h>0 && lastH!==h){lastH=h;host.size(h)}
  });
}
function setSkeletonNote(text){
  const note=root.querySelector('.sk-note');
  if(note) note.textContent=text;
}
function makeListSkeleton(title,subtitle){
  const wrap=el('div','view dir-forward');
  const top=el('header');
  const back=button('','icon back',goBack);
  back.append(icon('back'),el('span',null,'返回'));
  top.append(back);
  const head=el('div','head');
  head.append(el('h2',null,title||'加载中…'));
  if(subtitle) head.append(el('div','subtitle',subtitle));
  top.append(head);
  const sk=el('div','skeleton');
  for(let i=0;i<4;i++){
    const row=el('div','sk-row');row.append(el('b'),el('i'));sk.append(row);
  }
  wrap.append(top,sk);
  return wrap;
}
function makeDetailSkeleton(){
  const box=el('div','sk-lines');
  box.append(el('div','sk-line'),el('div','sk-line'),el('div','sk-line'));
  return box;
}
function context(c){
  if(c.theme==='dark'||c.theme==='light') document.documentElement.dataset.theme=c.theme;
  if(c.safeAreaInsets) {
    const {top=0,bottom=0}=c.safeAreaInsets;
    document.documentElement.style.setProperty('--safe-top',top+'px');
    document.documentElement.style.setProperty('--safe-bottom',bottom+'px');
  }
  if(c.displayMode) {
    const prev=displayMode;
    displayMode=c.displayMode;
    document.documentElement.dataset.displayMode=displayMode;
    if(prev==='fullscreen' && displayMode==='inline' && detailItem && requestedFullscreen) {
      requestedFullscreen=false;
      detailItem=null;navDir='back';display();
    }
  }
  if(Object.hasOwn(c,'openai/modelContext') && !sync.busy()) {
    const content=c['openai/modelContext']?.content||[];
    selected.clear();
    for(const b of content) if (b.type==='text' && b.text?.startsWith('校园通选中条目 ')) selected.set(b.text,b);
    state=selected.size?'ok':'idle';
    syncRowSelection();renderFooter();
  }
}
function fail(reason) {
  root.replaceChildren(el('div','problem',reason));
  size();
}
function canonical(value){
  if(!value || typeof value!=='object') return JSON.stringify(value);
  if(Array.isArray(value)) return '['+value.map(canonical).join(',')+']';
  return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
}
function output(result){
  try {
    const base=payload(result);
    const key=canonical(base);
    if(original===key) return;
    // Ignore duplicate host replays of the same initial tool/query while user is browsing details or sub-views
    if(screen && (detailItem || history.length) && original && signature(base.tool,base.query)===signature(history[0]?.base.tool??screen.base.tool,history[0]?.base.query??screen.base.query)) return;
    original=key;
    ++generation;
    history.length=0;cache.clear();details.clear();
    detailItem=null;current=null;navDir='';
    show(base);
  } catch(e){fail(e.message)}
}

let linked=false;
const startup=setTimeout(()=>{
  if(!screen && root.querySelector('.skeleton')){
    setSkeletonNote(linked?'已连接，正在等待查询结果…':'正在等待聊天窗口响应…');
  }
},8000);

const host=connectHost(window,{
  output,context,fail,
  ready(){linked=true;setSkeletonNote('正在读取校园通数据…')},
  input(){setSkeletonNote('正在查询校园通…')},
  resize(){lastH=-1;size()},
  stop(){clearTimeout(startup);clearTimeout(toastTimer);observer?.disconnect();if(frame)cancelAnimationFrame(frame)}
});
const sync=latestSelection(content=>host.attach(content),ok=>{state=ok?'ok':'local';renderFooter()});
if(typeof ResizeObserver==='function') {observer=new ResizeObserver(size);observer.observe(root)}
window.addEventListener('resize',size);
size();

function flashToast(msg){
  if(!toastEl)return;
  toastEl.textContent=msg;toastEl.hidden=false;
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>{if(toastEl){toastEl.hidden=true;toastEl.textContent=''}},2200);
}
function syncRowSelection(onlyIndex){
  if(onlyIndex!=null){
    const n=root.querySelector(`[data-item="${onlyIndex}"]`);
    if(!n)return;
    const yes=selected.has(screen?.view.rows[onlyIndex]?.block.text);
    n.classList.toggle('selected',yes);
    n.querySelector('.check')?.setAttribute('aria-checked',String(yes));
    return;
  }
  root.querySelectorAll('[data-item]').forEach(n=>{
    const yes=selected.has(screen?.view.rows[Number(n.dataset.item)]?.block.text);
    n.classList.toggle('selected',yes);
    n.querySelector('.check')?.setAttribute('aria-checked',String(yes));
  });
}
function renderFooter(){
  if(!footer)return;
  footer.replaceChildren();
  const count=selected.size;
  if(state==='ok' && count>0){
    if(!footer.hidden){footer.hidden=true;size()}
    return;
  }
  const shouldHide=!count && state!=='local';
  if(shouldHide){
    if(!footer.hidden){footer.hidden=true;size()}
    return;
  }
  footer.hidden=false;
  if(!count){
    footer.append(el('span','hint','已取消选择'),button('知道了','light',()=>{state='idle';renderFooter()}));
    size();return;
  }
  footer.append(el('span','count','已选 '+count+' 项'));
  if(state==='local') {
    footer.append(button('复制所选','link',async()=>{
      const summary=[...selected.values()].map(({text})=>text).join('\n');
      try {await navigator.clipboard.writeText(summary);footer.querySelector('.link').textContent='已复制'}
      catch{
        if(footer.querySelector('textarea'))return;
        const box=el('textarea','copy');box.value=summary;box.readOnly=true;
        box.setAttribute('aria-label','长按复制选中内容');footer.append(box);box.select();
      }
    }));
  } else footer.append(el('span','hint','正在同步到输入框…'));
  footer.append(button('清空','light',()=>{selected.clear();state='sending';syncRowSelection();renderFooter();sync.set([])}));
  size();
}
function choose(r){
  const key=r.block.text;
  if(selected.has(key)) selected.delete(key);
  else if(selected.size<10) selected.set(key,r.block);
  else {tell('一次最多选择 10 项。');return}
  tell('');
  state='sending';
  syncRowSelection(r.index);
  renderFooter();
  sync.set([...selected.values()]);
}
function tell(message){if(status){status.textContent=message;status.hidden=!message;size()}}
function cached(map,k,v,cap) {map.delete(k);map.set(k,v);if(map.size>cap)map.delete(map.keys().next().value)}
function signature(tool,query){return JSON.stringify([tool,query])}
async function queryCard(tool,query) {
  const key=signature(tool,query);
  if(requests.has(key))return requests.get(key);
  const task=host.call(tool,query).then(r=>payload(r,{tool,query})).finally(()=>requests.delete(key));
  requests.set(key,task);return task;
}
function busy(b){
  root.setAttribute('aria-busy',String(b));
  refreshBtn?.classList.toggle('waiting',b);
  if(refreshBtn) refreshBtn.disabled=b;
  if(loader)loader.hidden=!b;
}
async function go(tool,query,mode='next',previewTitle){
  const id=++generation;
  const key=signature(tool,query);
  const c=cache.get(key);
  const hit=mode!=='refresh' && c && Date.now()-c.time<cacheTtl;
  tell('');
  // Instant 0ms drill-down skeleton when navigating forward without cache
  let pushed=false;
  if(!hit && mode==='next' && screen){
    if(history.length>=12)history.shift();
    history.push(screen);
    pushed=true;
    root.replaceChildren(makeListSkeleton(previewTitle||'课程作业','正在读取…'));
    size();
  } else {
    busy(!hit);
  }
  try{
    const base=hit?c.value:await queryCard(tool,query);
    if(id!==generation)return;
    if(mode==='next' && !pushed){
      if(history.length>=12)history.shift();
      history.push(screen);
      navDir='forward';
    } else if(pushed) {
      navDir='';
    } else navDir='';
    if(mode==='refresh')details.clear();
    detailItem=null;
    show(base,mode==='refresh'?{phase:screen.phase,limit:screen.limit}:undefined);
    if(mode==='refresh') flashToast('已刷新');
  }catch(e){
    if(id!==generation)return;
    if(pushed){
      screen=history.pop();
      display();
    }
    tell(e.message||'暂时无法读取，请稍后重试。');
  }finally{if(id===generation)busy(false)}
}
function show(base,memory) {
  const view=describe(base);
  for(const row of view.rows)row.block=contextBlock(row);
  const signatureKey=signature(base.tool,base.query);
  if(cache.get(signatureKey)?.value!==base)cached(cache,signatureKey,{value:base,time:Date.now()},16);
  screen={base,view,phase:view.phases.includes(memory?.phase)?memory.phase:'',limit:memory?.limit||pageSize};
  display();
}
function goBack() {
  ++generation;
  navDir='back';
  if(detailItem){
    detailItem=null;
    if(requestedFullscreen){requestedFullscreen=false;host.displayMode('inline')}
    display();return;
  }
  if(history.length){screen=history.pop();display()}
}

function makeBar(labelText,onRefresh,externalUrl){
  const bar=el('div','bar');
  const left=el('div','bar-left');
  left.append(icon('list'),el('span',null,labelText));
  const right=el('div','bar-right');
  toastEl=el('span','toast');toastEl.hidden=true;
  refreshBtn=button('刷新','icon',onRefresh,'refresh');
  right.append(toastEl,refreshBtn);
  if(externalUrl){
    right.append(button('打开网页版','icon',()=>host.openLink(externalUrl),'external'));
  }
  bar.append(left,right);
  return bar;
}

function display() {
  if(detailItem){renderDetail(detailItem);return}
  const {base,view}=screen;
  const {tool,query:q,data}=base;
  const wrap=el('div','view'+(navDir?' dir-'+navDir:''));
  navDir='';

  const top=el('header');
  if(history.length){
    const back=button('','icon back',goBack);
    back.append(icon('back'),el('span',null,'返回'));
    top.append(back);
  }
  const head=el('div','head');
  const heading=el('h2',null,view.title);
  heading.append(el('span','number',view.rows.length));
  head.append(heading);
  if(view.info)head.append(el('div','subtitle',view.info));
  top.append(head);

  if(tool==='get_schedule' && +data.week>=1 && +data.week<=30) {
    for (const [offset,name,glyph] of [[-1,'上周','left'],[1,'下周','right']]){
      const week=Number(data.week)+offset;
      const btn=button(name,'icon',()=>go(tool,{week},'switch'),glyph);
      btn.disabled=week<1||week>30;top.append(btn);
    }
  }
  if(view.loadDates)top.append(button('查截止时间','dates',()=>go(tool,{...q,include_deadlines:true},'switch')));

  loader=el('div','loading');loader.hidden=true;
  loader.setAttribute('role','status');loader.setAttribute('aria-label','查询中');
  status=el('div','warning');status.setAttribute('role','status');status.hidden=true;

  wrap.append(top,loader,status);
  if(view.warning)wrap.append(el('div','warning',view.warning));

  if(view.phases.length){
    const tabs=el('nav','tabs');tabs.setAttribute('aria-label','按类别筛选');
    for(const p of ['',...view.phases]) {
      const tab=button(p||'全部','tab',()=>{
        if(screen.phase===p)return;
        screen.phase=p;screen.limit=pageSize;
        for (const other of tabs.children)other.setAttribute('aria-pressed', String(other===tab));
        list();
      });
      tab.setAttribute('aria-pressed',String(p===screen.phase));tabs.append(tab);
    }
    wrap.append(tabs);
  }

  current=el('section','list'); current.setAttribute('aria-label',view.title);
  footer=el('div','selection');footer.setAttribute('aria-live','polite');
  const bar=makeBar(view.info||view.title,()=>go(tool,q,'refresh'));

  wrap.append(current,footer,bar);
  root.replaceChildren(wrap);
  list();busy(false);size();
}

function list(){
  const {base,view,phase,limit}=screen;
  const shown=phase?view.rows.filter(r=>r.phase===phase):view.rows;
  const num=root.querySelector('.number');
  if(num)num.textContent=shown.length;
  current.replaceChildren();
  if(!shown.length){
    const empty=el('div','empty');empty.append(icon('book'),el('span',null,view.empty));current.append(empty);
  } else {
    const body=el('div','rows');
    body.setAttribute('role','list');
    for(const r of shown.slice(0,limit))body.append(makeRow(r));
    current.append(body);
  }
  const more=el('div','more');
  if (view.courses.length) {
    const courseBox=el('div','picker');
    const toggle=button('按课程查看作业','link',()=>{
      courseBox.hidden=!courseBox.hidden;
      toggle.setAttribute('aria-expanded',String(!courseBox.hidden));
      toggle.textContent=courseBox.hidden?'按课程查看作业':'收起课程';
      size();
    });
    courseBox.hidden=true;toggle.setAttribute('aria-expanded','false');
    for(const c of view.courses){
      const entry=button('','choice',()=>go('list_homework',{course:c.course_id},'next',c.course));
      entry.append(el('span','title',c.course),el('span','hint',c.status==='checked'?c.pending_count+' 份待交':'未查全'),icon('right'));
      courseBox.append(entry);
    }
    current.append(courseBox);more.append(toggle);
  }
  if(shown.length>pageSize){
    const remain=shown.length-limit;
    const showMore=button(remain>0?'展开剩余 '+remain+' 项':'收起列表','link',()=>{
      screen.limit=shown.length>screen.limit?shown.length:pageSize;
      list();
    });
    more.prepend(showMore);
  }
  if(view.next) {
    const n=base.tool==='list_pending_homework'||base.tool==='get_weekly_briefing'?'下一批课程':'下一页';
    more.append(button(n,'link',()=>go(base.tool,view.next,'next',view.title)));
  }
  if(more.childNodes.length)current.append(more);
  syncRowSelection();renderFooter();size();
}

function makeRow(r){
  const row=el('article','row'+(r.done?' done':''));
  row.dataset.item=r.index;row.setAttribute('role','listitem');
  const line=el('div','line');
  const select=button('选择 '+r.title+' 用于追问','check',()=>choose(r),'check');
  select.setAttribute('role','checkbox');
  const open=button('','expand',()=>openDetail(r));
  const body=el('span','main'),title=el('span','title',r.title);
  if(r.unread) title.prepend(el('i','dot'));
  body.append(title);
  if(r.sub)body.append(el('span','secondary',r.sub));
  open.append(body);
  if(r.right) open.append(el('span','date',r.right.replace('\n',' ')));
  open.append(icon('arrowUpRight'));
  line.append(select,open);row.append(line);
  return row;
}

function openDetail(r){
  if(r.kind==='course' && r.more){
    go(r.more.tool,r.more.query,'next',r.title);return;
  }
  detailItem=r;
  navDir='forward';
  renderDetail(r);
  if(displayMode!=='fullscreen'){
    requestedFullscreen=true;
    requestAnimationFrame(()=>{if(detailItem===r)host.displayMode('fullscreen')});
  }
}

function renderFieldBlocks(pairs) {
  const frag=document.createDocumentFragment();
  const short=[], long=[];
  for(const [k,v] of pairs){
    const s=String(v);
    if(k==='正文'||k==='摘要'||k==='提示'||s.length>42||s.includes('\n')) long.push([k,s]);
    else short.push([k,s]);
  }
  if(short.length){
    const grid=el('div','meta-grid');
    for(const [k,v] of short){
      const card=el('div','meta-card');
      card.append(el('div','meta-k',k),el('div','meta-v',v));
      grid.append(card);
    }
    frag.append(grid);
  }
  for(const [k,v] of long){
    const sec=el('div');
    if(k!=='正文') sec.append(el('div','article-label',k));
    sec.append(el('div','article',v));
    frag.append(sec);
  }
  return frag;
}

function renderDetail(r){
  const wrap=el('div','view detail-view'+(navDir?' dir-'+navDir:''));
  navDir='';
  const nav=el('div','detail-nav');
  const back=button('','icon back',goBack);
  back.append(icon('back'),el('span',null,'返回列表'));
  nav.append(back);
  const isSel=selected.has(r.block.text);
  const selBtn=button(isSel?'已加入上下文':'加入上下文','pill-btn'+(isSel?' primary':''),()=>{
    choose(r);
    const now=selected.has(r.block.text);
    selBtn.textContent=now?'已加入上下文':'加入上下文';
    selBtn.classList.toggle('primary',now);
  });
  nav.append(selBtn);
  wrap.append(nav);

  if(r.right || r.phase){
    const meta=el('div','detail-meta');
    if(r.right){
      const chip=el('span','meta-chip');
      chip.append(icon('cal'),el('span',null,r.right.replace('\n',' ')));
      meta.append(chip);
    }
    if(r.phase){meta.append(el('span','tag',r.phase))}
    wrap.append(meta);
  }

  wrap.append(el('h1','detail-title',r.title));
  const body=el('div','detail-body');
  if(r.fields.length) body.append(renderFieldBlocks(r.fields));
  const extra=el('div');
  body.append(extra);
  wrap.append(body);

  loader=el('div','loading');loader.hidden=true;
  status=el('div','warning');status.hidden=true;
  footer=el('div','selection');footer.hidden=true;

  const m=r.more;
  function present(values){
    if(r.kind==='hw'){
      const labels=new Set(values.map(([k])=>k));
      const rest=r.fields.filter(([k])=>!labels.has(k));
      body.replaceChildren(renderFieldBlocks([...rest,...values]));
    } else extra.replaceChildren(renderFieldBlocks(values));
    size();
  }
  async function loadMore(force=false){
    if(!m)return;
    if(!force && details.has(r.ref)){present(details.get(r.ref));return}
    extra.replaceChildren(makeDetailSkeleton());
    busy(true);size();
    try{
      const {data}=await queryCard(m.tool,m.query);
      const values=detailFields(r,data);
      if(detailItem!==r)return;
      cached(details,r.ref,values,24);
      present(values);
      if(force) flashToast('已刷新');
    }catch(e){
      if(detailItem!==r)return;
      const box=el('div','detail-status');
      box.append(el('span','danger',e.message||'无法加载详情，请重试。'),button('重试','pill-btn',()=>loadMore(true)));
      extra.replaceChildren(box);size();
    }finally{busy(false)}
  }

  const externalUrl=r.kind==='news' && m?.query?.url ? m.query.url : null;
  const bar=makeBar(screen.view.title,()=>m?loadMore(true):go(screen.base.tool,screen.base.query,'refresh'),externalUrl);
  wrap.append(loader,status,footer,bar);
  root.replaceChildren(wrap);
  renderFooter();size();

  if(m){
    if(details.has(r.ref)) present(details.get(r.ref));
    else loadMore(false);
  }
}
