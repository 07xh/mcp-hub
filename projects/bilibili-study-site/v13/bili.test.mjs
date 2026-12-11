import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createWorker} from './worker.mjs';
import {videoRef,runBili} from './bili.mjs';
import {parseDanmaku} from './danmaku.mjs';
import {importSubtitles} from './subtitle-import.mjs';

const bvid='BV1xx411c7mD';
const data={bvid,aid:7,title:'模拟公开视频',duration:61,owner:{name:'示例'},pages:[{page:1,cid:11},{page:2,cid:22}]};
const at='https://www.bilibili.com/video/'+bvid+'/?p=2';
const wrap=data=>Response.json({code:0,data});
const tracks={subtitle:{subtitles:[{lan:'zh-CN',id_str:'9007199254740993',subtitle_url:'//fixture.hdslb.com/subtitle?private=sample',aiType:1},
  {lan:'en',subtitle_url:'//fixture.hdslb.com/en',aiStatus:0}]}};
const dm=Uint8Array.from([0x0a,9,0x10,100,0x3a,3,65,66,67,0x60,1]);
function fixture(onSubtitle=()=>Response.json({body:[{from:1.5,to:3.2,content:'学习 示例'},{from:4,to:5,content:'第二段'}]})) {
  return async (target,init)=>{
    const url=new URL(target);
    assert.equal(init.redirect,'manual');
    assert(!('cookie' in init.headers));
    if (url.hostname==='fixture.hdslb.com') return onSubtitle(url);
    assert.equal(url.hostname,'api.bilibili.com');
    switch(url.pathname) {
      case '/x/web-interface/view': return wrap(data);
      case '/x/v2/dm/view': return wrap({subtitle:{subtitles:[]}});
      case '/x/player/v2': assert.equal(url.searchParams.get('cid'),'22'); return wrap(tracks);
      case '/x/player/videoshot': assert.equal(url.searchParams.get('cid'),'22');return wrap({index:[0,2],image:['//i0.hdslb.com/one.jpg?k=hidden']});
      case '/x/v2/dm/web/seg.so': assert.equal(url.searchParams.get('oid'),'22');return new Response(dm);
      case '/x/v2/reply/main': assert.equal(url.searchParams.get('next'),'5');return wrap({cursor:{next:6,is_end:false},replies:[{rpid:2,member:{uname:'公开用户'},content:{message:'很有帮助'}}]});
      default: throw Error('Unexpected request');
    }
  };
}
test('validates standard video references and preserves P priority',()=>{
  assert.equal(videoRef(at).page,2);
  assert.deepEqual(videoRef('av123',3),{params:{aid:'123'},page:3});
  assert.equal(videoRef(at,1).page,1);
  assert.throws(()=>videoRef('https://example.com/video/'+bvid),/B 站/);
  assert.throws(()=>videoRef(at.replace('p=2','p=0')),/分 P/);
});
test('paginates imported BCC cues after filtering',()=>{
  const subtitle_text=JSON.stringify({body:[
    {from:0,to:1,content:'目标一'},{from:1,to:2,content:'其他'},
    {from:2,to:3,content:'目标二'},{from:3,to:4,content:'目标三'}]});
  const result=importSubtitles({subtitle_text,query:'目标',offset:1,max_segments:1});
  assert.deepEqual(result.segments,[{start:2,end:3,text:'目标二'}]);
  assert.equal(result.next_offset,2);
});
test('filters transcript timestamps and exports a page as WebVTT',async()=>{
  const args={video:at,metadata_source:'api',subtitle_source:'player',start_seconds:3.5};
  const transcript=await runBili('get_video_transcript',args,fixture());
  assert.deepEqual(transcript.segments.map(x=>x.text),['第二段']);
  const page=await runBili('export_video_subtitles',{...args,output_format:'vtt',max_segments:1},fixture());
  assert.match(page.content,/^WEBVTT\n/);
  assert.match(page.content,/00:00:04\.000 --> 00:00:05\.000\n第二段/);
});
test('explicit auto source tries dm-view before player only for empty metadata',async()=>{
  const paths=[];
  const fetcher=async (target,init)=>{
    const path=new URL(target).pathname;
    paths.push(path);
    if(path==='/x/v2/dm/view') return wrap({subtitle:{subtitles:[]}});
    return fixture()(target,init);
  };
  const result=await runBili('get_video_subtitle_tracks',{video:at,metadata_source:'api',subtitle_source:'auto'},fetcher);
  assert.equal(result.tracks.length,2);
  assert.deepEqual(paths,['/x/web-interface/view','/x/v2/dm/view','/x/player/v2']);
});
test('does not fall back to the player after dm-view is denied',async()=>{
  const paths=[];
  const fetcher=async target=>{
    const path=new URL(target).pathname;
    paths.push(path);
    return path==='/x/web-interface/view' ? wrap(data) : new Response(null,{status:412});
  };
  await assert.rejects(runBili('get_video_subtitle_tracks',{video:at,metadata_source:'api'},fetcher),error=>error.http_status===412);
  assert.deepEqual(paths,['/x/web-interface/view','/x/v2/dm/view']);
});
test('decodes the explicit Protobuf subtitle source and checks video binding',async()=>{
  const field=(tag,bytes)=>[(tag<<3)|2,bytes.length,...bytes];
  const str=value=>new TextEncoder().encode(value);
  const production='https://aisubtitle.hdslb.com/bfs/ai_subtitle/prod/';
  const track=[
    ...field(2,str('42')),...field(3,str('ai-zh')),
    ...field(5,str(production+'722'+'a'.repeat(32)))
  ];
  const bytes=Uint8Array.from(field(1,field(3,track)));
  const fetcher=async target=>new URL(target).pathname==='/x/web-interface/view' ? wrap(data) : new Response(bytes);
  const result=await runBili('get_video_subtitle_tracks',{video:at,metadata_source:'api',subtitle_source:'protobuf'},fetcher);
  assert.equal(result.tracks[0].track_id,'42');
  assert.equal(result.tracks[0].metadata_source,'protobuf');
  assert.equal(result.tracks[0].ownership,'aid_cid_verified');
});
test('reports cache hits through MCP without sending metadata keys',async()=>{
  let calls=0;
  const worker=createWorker(async()=>{calls++; return wrap(data);});
  const call=async(name,args={})=>{
    const response=await worker.fetch(new Request('https://private.test/mcp',{method:'POST',
      headers:{'oai-authenticated-user-id':'fixture-owner'},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})}));
    return JSON.parse((await response.json()).result.content[0].text);
  };
  await call('get_video_info',{video:at,metadata_source:'api'});
  await call('get_video_info',{video:at,metadata_source:'api'});
  assert.equal(calls,1);
  const info=await call('get_subtitle_cache_status');
  assert.deepEqual(info.metadata,{size:1,hits:1,misses:1});
  assert(!JSON.stringify(info).includes(bvid));
});
test('supports the new offline tool and excludes Gemini from the MCP catalog',async()=>{
  const worker=createWorker(()=>assert.fail('offline import must not fetch'));
  const rpc=async (method,params)=>(await (await worker.fetch(new Request('https://private.test/mcp',{
    method:'POST',headers:{'oai-authenticated-user-id':'fixture-owner'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})
  }))).json()).result;
  const list=await rpc('tools/list');
  assert(list.tools.some(t=>t.name==='import_native_subtitle_json'));
  assert(!list.tools.some(t=>t.name.includes('gemini')));
  const result=await rpc('tools/call',{name:'import_native_subtitle_json',arguments:{
    subtitle_json:'{"body":[{"from":1,"to":2,"content":"字幕"}]}'}
  });
  assert.equal(JSON.parse(result.content[0].text).segments[0].text,'字幕');
});
test('uses the upstream anonymous request headers for dm-view and its subtitle body',async()=>{
  const referer='https://www.bilibili.com/video/'+bvid+'/';
  const digest='a'.repeat(32);
  const paths=[];
  const result=await runBili('get_video_transcript',{video:at,metadata_source:'api',subtitle_source:'dm-view'},async (target,init)=>{
    const url=new URL(target);
    const headers=new Headers(init.headers);
    paths.push(url.pathname);
    assert.equal(headers.get('accept'),'application/json');
    assert.equal(headers.get('user-agent'),'BilibiliStudyMCP/0.7');
    assert.equal(headers.get('cookie'),null);
    if(url.pathname==='/x/web-interface/view'){
      assert.equal(headers.get('referer'),null);
      return wrap(data);
    }
    if(url.pathname==='/x/v2/dm/view'){
      assert.equal(headers.get('referer'),referer);
      assert.equal(headers.get('origin'),'https://www.bilibili.com');
      return wrap({subtitle:{subtitles:[{lan:'ai-zh',
        subtitle_url:'//aisubtitle.hdslb.com/bfs/ai_subtitle/prod/722'+digest}]}});
    }
    assert.equal(headers.get('referer'),null);
    assert.equal(headers.get('origin'),null);
    return Response.json({body:[{from:0,to:1,content:'测试字幕'}]});
  });
  assert.equal(result.segment_count,1);
  assert.equal(paths.length,3);
});
test('upgrades player subtitle URLs to HTTPS and still rejects unrelated hosts',async()=>{
  let fetched;
  const fetcher=async target=>{
    const url=new URL(target);
    if(url.pathname==='/x/web-interface/view') return wrap(data);
    if(url.pathname==='/x/player/v2') return wrap({subtitle:{subtitles:[
      {lan:'zh-CN',subtitle_url:'http://fixture.hdslb.com/subtitle'},
      {lan:'en',subtitle_url:'http://example.com/subtitle'}
    ]}});
    fetched=url.href;
    return Response.json({body:[{from:0,to:1,content:'字幕'}]});
  };
  const result=await runBili('get_video_transcript',{video:at,metadata_source:'api',subtitle_source:'player'},fetcher);
  assert.equal(fetched,'https://fixture.hdslb.com/subtitle');
  assert.equal(result.tracks.length,1);
  assert.equal(result.segments[0].text,'字幕');
});
test('imports BCC cues through MCP with validation and keyword search',async()=>{
  const worker=createWorker(()=>assert.fail('offline import must not fetch'));
  const request=new Request('https://private.test/mcp',{
    method:'POST',headers:{'oai-authenticated-user-id':'fixture-owner'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{
      name:'import_timestamped_subtitles',arguments:{query:'hello',subtitle_text:JSON.stringify({body:[
        {from:0.25,to:1.5,content:' Hello! '},{from:2,to:3,content:'World'},
        {from:-1,to:0,content:'Invalid'},{from:4,to:3,content:'Invalid'}
      ]})}
    }})
  });
  const rpc=await (await worker.fetch(request)).json();
  assert.equal(rpc.result.isError,undefined);
  const result=JSON.parse(rpc.result.content[0].text);
  assert.deepEqual(result,{source:'user_supplied_subtitles',format:'bcc',status:'ok',
    segment_count:2,segments:[{start:0.25,end:1.5,text:'Hello!'}],offset:0,next_offset:null,skipped_cues:2,truncated:false});
});
test('imports SRT beyond the former 48000-character MCP limit',async()=>{
  const worker=createWorker(()=>assert.fail('offline import must not fetch'));
  const subtitle_text=Array.from({length:650},(_,i)=>`${i+1}\n00:00:00,000 --> 00:00:01,000\n${'长'.repeat(55)}`).join('\n\n');
  assert(subtitle_text.length>48000);
  const rpc=await (await worker.fetch(new Request('https://private.test/mcp',{
    method:'POST',headers:{'oai-authenticated-user-id':'fixture-owner'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{
      name:'import_timestamped_subtitles',arguments:{subtitle_text,max_segments:1}
    }})
  }))).json();
  assert.equal(rpc.result.isError,undefined);
  const result=JSON.parse(rpc.result.content[0].text);
  assert.equal(result.segment_count,650);
  assert.equal(result.segments.length,1);
  assert.equal(result.truncated,true);
});
test('reports a Bilibili API error from mislabeled danmaku responses',async()=>{
  const body=new TextEncoder().encode('\uFEFF \n{"code":-412,"message":"upstream text"}');
  for(const type of [null,'text/plain','application/octet-stream']){
    const fetcher=async url=>new URL(url).pathname==='/x/web-interface/view'
      ? wrap(data) : new Response(body,{headers:type?{'content-type':type}:{}});
    await assert.rejects(runBili('get_video_danmaku',{video:at,metadata_source:'api'},fetcher),/API -412/);
  }
});
test('reports HTML and preserves protobuf with a JSON-looking leading length byte',async()=>{
  const fetcher=body=>async url=>new URL(url).pathname==='/x/web-interface/view'
    ? wrap(data) : new Response(body);
  await assert.rejects(runBili('get_video_danmaku',{video:at,metadata_source:'api'},
    fetcher('<html><body>denied</body></html>')),/未返回弹幕数据/);
  const protobuf=Uint8Array.from([0x0a,0x7b,0x3a,121,...new Uint8Array(121).fill(65)]);
  const result=await runBili('get_video_danmaku',{video:at,metadata_source:'api'},fetcher(protobuf));
  assert.equal(result.items[0].text,'A'.repeat(121));
});
test('builds a standalone Worker from a CRLF checkout',async()=>{
  const dir=await mkdtemp(fileURLToPath(new URL('./.worker-test-',import.meta.url)));
  try{
    await writeFile(join(dir,'package.json'),'{"type":"module"}');
    for(const file of ['danmaku.mjs','bili.mjs','subtitle-import.mjs','worker.mjs','account.mjs','build.mjs','LICENSE']){
      const source=await readFile(new URL(file,import.meta.url),'utf8');
      await writeFile(join(dir,file),source.replace(/\r?\n/g,'\r\n'));
    }
    execFileSync(process.execPath,['build.mjs'],{cwd:dir});
    const worker=await import(pathToFileURL(join(dir,'dist/server/index.js')).href);
    assert.equal(typeof worker.default.fetch,'function');
  }finally{
    await rm(dir,{recursive:true,force:true});
  }
});
test('uses the selected part for subtitles, storyboard and danmaku',async()=>{
  const f=fixture();
  const transcript=await runBili('get_video_transcript',{video:at,metadata_source:'api',max_segments:1},f);
  assert.deepEqual(transcript.segments,[{start:1.5,end:3.2,text:'学习 示例',location:null,from:1.5,to:3.2,content:'学习 示例'}]);
  assert.equal(transcript.truncated,true);
  assert.equal(transcript.next_offset,1);
  const next=await runBili('get_video_transcript',{video:at,metadata_source:'api',track_id:'9007199254740993',offset:1,max_segments:1},f);
  assert.equal(next.segments[0].text,'第二段');
  assert.equal(next.next_offset,null);
  assert.equal(transcript.tracks[0].source_classification,'ai');
  assert.equal(transcript.tracks[1].source_classification,'unknown');
  assert.doesNotMatch(JSON.stringify(transcript),/private=sample/);
  assert.equal((await runBili('get_video_storyboard',{video:at,metadata_source:'api'},f)).contact_sheet_urls[0],'https://i0.hdslb.com/one.jpg');
  const danmaku=await runBili('get_video_danmaku',{video:at,metadata_source:'api'},f);
  assert.equal(danmaku.items[0].progress_ms,100);
  assert.deepEqual(danmaku.diagnostics.unknown_inner_fields,[12]);
  assert.equal((await runBili('get_video_comments',{video:at,metadata_source:'api',cursor_next:5},f)).cursor.next,6);
  assert.equal((await runBili('search_transcript',{video:at,metadata_source:'api',query:'示例'},f)).matches[0].start,1.5);
  assert.match(await runBili('export_video_notes',{video:at,metadata_source:'api'},f),/00:00:01.500/);
});
test('rejects unsafe redirects, handles missing and unavailable subtitles',async()=>{
  await assert.rejects(runBili('get_video_transcript',{video:at,metadata_source:'api'},fixture(()=>new Response(null,{status:302,headers:{location:'https://evil.example/'}}))),/不在允许范围/);
  await assert.rejects(runBili('get_video_transcript',{video:at,metadata_source:'api',language:'ja'},fixture()),/指定语言/);
  const noSubs=await runBili('get_video_transcript',{video:at,metadata_source:'api',subtitle_source:'player'},async u=>new URL(u).pathname==='/x/player/v2'?wrap({}):wrap(data));
  assert.deepEqual(noSubs.segments,[]);
  let calls=0;
  await assert.rejects(runBili('get_video_info',{video:bvid},async()=>{calls++;return new Response(null,{status:429});}),/429/);
  assert.equal(calls,1);
  await assert.rejects(runBili('get_video_info',{video:bvid},async()=>new Response('invalid')),/无法解析/);
  await assert.rejects(runBili('get_video_info',{video:bvid},async()=>new Response('large',{headers:{'content-length':'3000000'}})),/2 MiB/);
  assert.equal(parseDanmaku(Uint8Array.from([0x80]),1).diagnostics.parse_errors,1);
  assert.equal(parseDanmaku(Uint8Array.from([0x0b]),1).diagnostics.parse_errors,1);
});
test('discovers twenty tools and requires Sites identity for calls',async()=>{
  const worker=createWorker(fixture());
  const rpc=async (method,params={},authenticated=false)=>(await worker.fetch(new Request('https://private.test/mcp',{
    method:'POST',headers:authenticated?{'oai-authenticated-user-id':'fixture-owner'}:{},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}))).json();
  assert.equal((await rpc('tools/list')).result.tools.length,20);
  const params={name:'get_video_info',arguments:{video:bvid}};
  assert.equal((await rpc('tools/call',params)).error.code,-32003);
  assert.equal(JSON.parse((await rpc('tools/call',params,true)).result.content[0].text).title,data.title);
  assert.equal((await rpc('tools/call',{...params,arguments:{...params.arguments,arbitrary:'url'}},true)).error.code,-32602);
});

test('metadata access denials stop before either subtitle source',async()=>{
  for (const subtitle_source of ['player','dm-view']) {
    for (const status of [401,403,412,429]) {
      const paths=[];
      await assert.rejects(runBili('get_video_transcript',{video:at,metadata_source:'api',subtitle_source},async url=>{
        paths.push(new URL(url).pathname);
        return new Response(null,{status});
      }),error=>error.http_status===status && error.stage==='视频信息与分 P');
      assert.deepEqual(paths,['/x/web-interface/view']);
    }
  }
});

test('dm-view validates the exact current video and part before reading a track',async()=>{
  const digest='a'.repeat(32);
  const path='/bfs/ai_subtitle/prod/';
  const calls=[];
  const result=await runBili('get_video_transcript',{video:at,metadata_source:'api',subtitle_source:'dm-view'},async target=>{
    const url=new URL(target);
    calls.push(url.pathname);
    if (url.pathname==='/x/web-interface/view') return wrap(data);
    if (url.pathname==='/x/v2/dm/view') {
      assert.equal(url.searchParams.get('aid'),'7');
      assert.equal(url.searchParams.get('oid'),'22');
      return wrap({subtitle:{subtitles:['7221','721','822','722'].map(id=>({
        lan:'ai-zh',subtitle_url:'https://aisubtitle.hdslb.com'+path+id+digest,
      }))}});
    }
    assert.equal(url.pathname,path+'722'+digest);
    return Response.json({body:[{from:0,to:1.92,content:'测试字幕'}]});
  });
  assert.equal(result.tracks.length,1);
  assert.equal(result.selected_track.ownership,'aid_cid_verified');
  assert.equal(result.segments[0].to,1.92);
  assert.equal(calls.length,3);
});

test('rejects substituted metadata and dm-view redirects to a different object',async()=>{
  const other='BV1Y2DGYoEEw';
  let calls=0;
  await assert.rejects(runBili('get_video_transcript',{video:at,metadata_source:'api',subtitle_source:'dm-view'},async()=>{
    calls++;
    return wrap({...data,bvid:other});
  }),error=>error.status==='video_identity_mismatch');
  assert.equal(calls,1);
  const digest='a'.repeat(32);
  const prefix='https://aisubtitle.hdslb.com/bfs/ai_subtitle/prod/';
  await assert.rejects(runBili('get_video_transcript',{video:at,metadata_source:'api',subtitle_source:'dm-view'},async target=>{
    const url=new URL(target);
    if (url.pathname==='/x/web-interface/view') return wrap(data);
    if (url.pathname==='/x/v2/dm/view') return wrap({subtitle:{subtitles:[{lan:'ai-zh',subtitle_url:prefix+'722'+digest}]}});
    assert.equal(url.href,prefix+'722'+digest);
    return new Response(null,{status:302,headers:{location:prefix+'721'+digest}});
  }),/字幕跳转无法确认/);
});

test('imports SRT and VTT offline while preserving original timestamps',async()=>{
  const {importSubtitles}=await import('./subtitle-import.mjs');
  const srt='1\r\n00:00:01,500 --> 00:00:03,200\r\n导数\r\n\r\n2\r\n00:00:12,000 --> 00:00:13,000\r\n极限';
  assert.deepEqual(importSubtitles({subtitle_text:srt,query:'导数'}).segments,[{start:1.5,end:3.2,text:'导数'}]);
  const vtt='WEBVTT\n\nNOTE ignore\n\ncue\n01:04.300 --> 01:05.400 align:start\n公式';
  assert.deepEqual(importSubtitles({subtitle_text:vtt}).segments,[{start:64.3,end:65.4,text:'公式'}]);
  assert.throws(()=>importSubtitles({subtitle_text:'没有时间戳'}),/未识别/);
});

test('keeps access denial distinct from upstream anonymous restrictions',async()=>{
  const worker=createWorker(async()=>new Response(null,{status:403}));
  const response=await worker.fetch(new Request('https://site.example/mcp',{
    method:'POST',headers:{'oai-authenticated-user-id':'fixture'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'get_video_transcript',arguments:{video:bvid}}})}));
  assert.deepEqual((await response.json()).result.structuredContent,
    {status:'access_denied',stage:'视频信息与分 P',http_status:403});
});


test('separates login-gated, explicitly empty and unknown subtitle responses', async () => {
  for (const [subtitle,expected] of [
    [{need_login_subtitle:true,subtitles:[]},'login_required'],
    [{need_login_subtitle:false,subtitles:[]},'no_subtitle_tracks'],
    [{subtitles:[{lan:'zh-CN'}]},'subtitle_tracks_unavailable'],
    [{},'subtitle_tracks_unknown'],
  ]) {
    const requested=[];
    const fetcher=async url=>{
      const {pathname}=new URL(url);
      requested.push(pathname);
      return pathname==='/x/player/v2' ? wrap({subtitle}) : wrap(data);
    };
    const result=await runBili('get_video_transcript',{video:at,metadata_source:'api',subtitle_source:'player'},fetcher);
    assert.equal(result.status,expected);
    assert.equal(result.segments.length,0);
    assert.deepEqual(requested,['/x/web-interface/view','/x/player/v2']);
  }
});
