// The only transport used by the card is its host. No network or persistent storage.
export function connectHost(win, handlers) {
  const peer=win.parent;
  const waiting=new Map();
  let next=0,ready=false,closed=false,hostOrigin,cap={},hadResult=false,lastLegacyRef=null;
  const post=message=>peer.postMessage({jsonrpc:'2.0',...message},hostOrigin||'*');

  function send(method,params,timeout=45000){
    return new Promise((resolve,reject)=>{
      if(closed || peer===win) return reject(Error('无法连接聊天窗口。'));
      const id=++next;
      const timer=win.setTimeout(()=>{waiting.delete(id);reject(Error('请求超时，请稍后重试。'))},timeout);
      waiting.set(id,{resolve,reject,timer,method});
      try {post({id,method,params})}
      catch(e){waiting.delete(id);win.clearTimeout(timer);reject(e)}
    });
  }

  function receive(event) {
    const m=event.data;
    if (closed || event.source!==peer || peer===win || m?.jsonrpc!=='2.0' ||
        hostOrigin && event.origin!==hostOrigin) return;
    if (m.id!=null && m.method==null) {
      const task=waiting.get(m.id);
      if (!task) return;
      waiting.delete(m.id);win.clearTimeout(task.timer);
      if(task.method==='ui/initialize' && !m.error && /^https?:\/\//.test(event.origin)) hostOrigin=event.origin;
      if (m.error) {
        const msg=typeof m.error?.message==='string' && m.error.message.trim()
          ? m.error.message.trim().slice(0,120) : '当前窗口未能完成操作。';
        task.reject(Error(msg));
      } else task.resolve(m.result);
      return;
    }
    const p=m.params||{};
    switch(m.method) {
      case 'ui/notifications/tool-input':
      case 'ui/notifications/tool-input-partial':
        handlers.input?.(p);break;
      case 'ui/notifications/tool-result':
        hadResult=true;handlers.output(p);break;
      case 'ui/notifications/tool-cancelled':
        handlers.fail('本次查询已取消');break;
      case 'ui/notifications/host-context-changed':
        handlers.context(p);break;
      case 'ui/resource-teardown':
        if (m.id!=null) post({id:m.id,result:{}});
        dispose();break;
      default:
        if (!ready) return;
        if (m.id!=null) post({id:m.id,error:{code:-32601,message:'Method not found'}});
    }
  }

  function legacy(event) {
    if (closed) return;
    const g=event?.detail?.globals||win.openai;
    if (!g) return;
    const patch={};
    if (g.theme) patch.theme=g.theme;
    if (g.displayMode) patch.displayMode=g.displayMode;
    if (g.safeArea?.insets) patch.safeAreaInsets=g.safeArea.insets;
    if (Object.keys(patch).length) handlers.context(patch);
    if (g.toolOutput && !hadResult && g.toolOutput!==lastLegacyRef) {
      lastLegacyRef=g.toolOutput;
      handlers.output(g.toolOutput);
    }
  }

  function dispose(){
    closed=true;
    win.removeEventListener('message',receive);
    win.removeEventListener('openai:set_globals',legacy);
    for(const t of waiting.values()) {win.clearTimeout(t.timer);t.reject(Error('卡片已关闭。'))}
    waiting.clear();handlers.stop?.();
  }

  win.addEventListener('message',receive);
  win.addEventListener('openai:set_globals',legacy);

  const connected=send('ui/initialize',{
    protocolVersion:'2026-01-26',
    appInfo:{name:'Campus Agenda',version:'1.2.0'},
    appCapabilities:{availableDisplayModes:['inline','fullscreen']}
  },10000).then(r=>{
    cap=r?.hostCapabilities||{};
    ready=true;handlers.ready?.();
    post({method:'ui/notifications/initialized',params:{}});
    handlers.context(r?.hostContext||{});
    handlers.resize?.();
  }).catch(()=>{legacy()});

  queueMicrotask(()=>legacy());

  return {
    dispose,
    size(height){
      if(ready && !closed) post({method:'ui/notifications/size-changed',params:{height}});
      else win.openai?.notifyIntrinsicHeight?.(height);
    },
    async displayMode(mode){
      if(closed) return;
      try {
        if(ready) return await send('ui/request-display-mode',{mode},3000);
        if(typeof win.openai?.requestDisplayMode==='function') return await win.openai.requestDisplayMode({mode});
      } catch {}
    },
    async openLink(url){
      if(closed || !/^https?:\/\//i.test(url)) return;
      try {
        if(ready) return await send('ui/open-link',{url},5000);
        if(typeof win.openai?.openExternal==='function') return await win.openai.openExternal({href:url});
      } catch {}
    },
    async call(name,args){
      if(!ready && !win.openai?.callTool) await connected;
      if(ready && (cap.serverTools || !win.openai?.callTool)) return send('tools/call',{name,arguments:args});
      if(win.openai?.callTool) return win.openai.callTool(name,args);
      throw Error('当前窗口不支持卡片内查询，可在对话中继续。');
    },
    async attach(content){
      if(!ready) await connected;
      if(ready && (cap.updateModelContext || cap.experimental?.['openai/modelContext'])) {
        const answer=await send('ui/update-model-context',{content},5000);
        if(answer?.isError) throw Error('未添加到输入框。');
        return;
      }
      if(typeof win.openai?.updateModelContext==='function') return win.openai.updateModelContext({content});
      throw Error('当前窗口不支持添加上下文。');
    }
  };
}

// Model context replaces the entire selection. Coalesce fast taps and never
// let a slow acknowledgement restore an earlier selection.
export function latestSelection(attach,done) {
  let scheduled=false,inflight=false,pending=null,version=0;
  async function flush(){
    scheduled=false;
    if(inflight || !pending) return;
    const current=version;
    const content=pending;
    pending=null;inflight=true;
    let ok=false;
    try {await attach(content);ok=true} catch {}
    inflight=false;
    if(current===version)done(ok);
    if(pending)queueMicrotask(flush);
  }
  return {
    set(value){pending=value;version++;if(!scheduled){scheduled=true;queueMicrotask(flush)}},
    busy(){return inflight || scheduled || pending!==null}
  };
}

export function payload(result,request) {
  if(result?.isError) throw Error(result.content?.[0]?.text?.slice(0,180)||'暂时无法读取。');
  const value=result?.structuredContent??result;
  if (value?.tool && 'data' in value) {
    if(request && request.tool!==value.tool) throw Error('数据与查询不匹配，请重试。');
    return {tool:value.tool,query:value.query??request?.query??{},data:value.data};
  }
  if(request) {
    const t=result?.content?.find?.(v=>v.type==='text')?.text;
    return {...request,data:t?JSON.parse(t):value};
  }
  throw Error('当前窗口没有提供卡片数据，可查看文字结果。');
}
