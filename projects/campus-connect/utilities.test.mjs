import test from 'node:test';
import assert from 'node:assert/strict';
import {utilities} from './utilities.mjs';
const env={YKT_USER_ID:'owner',YKT_TOKEN:'test'};
const dates={fromDate:'2026-12-01',toDate:'2026-12-31'};
test('unbound users cannot access water records',async()=>{
 let called=false;
 await assert.rejects(utilities('list_water_trades',dates,env,'other',()=>{called=true}),/授权/);
 assert.equal(called,false);
});
test('reject invalid calendar dates',async()=>{
 await assert.rejects(utilities('list_water_trades',{...dates,fromDate:'2026-02-30'},env,'owner'),/日期/);
});
test('water output excludes room and device identifiers',async()=>{
 const row={date:'2026-12-11 12:00:00',amt:'1.00',roomName:'private',posCode:'private'};
 const result=await utilities('list_water_trades',dates,env,'owner',async()=>Response.json({success:true,resultData:{list:[row],pageNo:0,totalPage:1,totalSize:1}}));
 assert.equal(result.next_page,null);
 assert.deepEqual(result.records,[{date:row.date,amt:1}]);
});
test('power estimate excludes hidden balance and account number',async()=>{
 const room=Object.fromEntries('utilityType bigArea area building unit level room subArea appId'.split(' ').map(k=>[k,'test']));
 const templateList=[{name:'剩余电量',value:'20',unit:'度',show:true},{name:'电价',value:'0.50',unit:'元/度',show:true},{name:'户号',value:'private',show:true}];
 const result=await utilities('get_dorm_electricity',{},{...env,YKT_ROOM_JSON:JSON.stringify(room)},'owner',async()=>Response.json({success:true,resultData:{templateList}}));
 assert.deepEqual(result,{remaining_kwh:20,yuan_per_kwh:0.5,estimated_value_yuan:10});
});

import {createWorker} from './worker.mjs';
async function call(worker,user,name,args){
  const r=await worker.fetch(new Request('https://campus.test/mcp',{
    method:'POST',headers:{'content-type':'application/json','oai-authenticated-user-id':user},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})
  }),{...env,ALLOWED_USER_IDS:'owner,guest'});
  return (await r.json()).result;
}
test('water pagination begins at zero, includes the last page and stops',async()=>{
  const pages=[];
  const worker=createWorker(async(url,init)=>{
    const {pageNo,pageSize}=JSON.parse(init.body);
    pages.push([pageNo,pageSize]);
    const list=Array(pageNo===0?20:1).fill({date:'2026-12-01 12:00:00',amt:'0.80'});
    return Response.json({success:true,resultData:{list,pageNo,totalPage:2,totalSize:21}});
  });
  for(const args of [dates,{...dates,pageNo:0},{...dates,pageNo:1}]){
    const r=await call(worker,'owner','list_water_trades',args);
    const d=JSON.parse(r.content[0].text);
    assert.equal(d.next_page,args.pageNo===1?null:1);
  }
  assert.deepEqual(pages,[[0,20],[0,20],[1,20]]);
});
test('both utilities enforce owner and reject room overrides before fetch',async()=>{
  let calls=0;
  const worker=createWorker(()=>{calls++});
  for(const [name,args] of [['get_dorm_electricity',{}],['list_water_trades',dates]]){
    assert.equal((await call(worker,'guest',name,args)).isError,true);
    assert.equal((await call(worker,'owner',name,{...args,room:'other'})).isError,true);
  }
  assert.equal(calls,0);
});
test('expired session is not an empty water bill',async()=>{
  const r=await call(createWorker(()=>new Response('private',{status:401})),'owner','list_water_trades',dates);
  assert.equal(r.isError,true);
  assert.match(r.content[0].text,/授权已失效/);
  assert.doesNotMatch(r.content[0].text,/private/);
});
test('empty and incomplete pages are distinct',async()=>{
  const run=total=>utilities('list_water_trades',dates,env,'owner',async()=>Response.json({success:true,resultData:{pageNo:0,totalPage:total,totalSize:total,list:null}}));
  assert.deepEqual((await run(0)).records,[]);
  await assert.rejects(run(1));
});
test('get_card_balance returns numeric balance and excludes personal identity fields',async()=>{
  const result=await utilities('get_card_balance',{},env,'owner',async(url)=>{
    assert.ok(url.endsWith('/server/recharge/config'));
    return Response.json({success:true,resultData:{balance:'16.95',idSerial:'private-id',username:'private-name'}});
  });
  assert.deepEqual(result,{balance_yuan:16.95});
});
test('list_card_trades parses merchant/amount, maps tradeType, and paginates by 30',async()=>{
  const seen=[];
  const fetcher=async(url,init)=>{
    assert.ok(url.endsWith('/server/user/tradeList'));
    const body=JSON.parse(init.body);
    seen.push(body);
    const list=body.pageNo===0
      ? Array(30).fill({date:'2026-12-31 11:38:52',merchantName:'江淮一餐厅一楼',summary:'POS扫码微信消费',amt:'-11.50',isRefund:'0',journo:'private'})
      : [{date:'2026-12-30 18:13:17',merchantName:'江淮一餐厅二楼',summary:'POS扫码微信消费',amt:'-13.00',isRefund:'0',journo:'private'}];
    return Response.json({success:true,resultData:list});
  };
  const p0=await utilities('list_card_trades',{...dates,tradeType:'consume',pageNo:0},env,'owner',fetcher);
  assert.equal(p0.records.length,30);
  assert.equal(p0.next_page,1);
  assert.deepEqual(p0.records[0],{date:'2026-12-31 11:38:52',merchant:'江淮一餐厅一楼',summary:'POS扫码微信消费',amt:-11.5,is_refund:false});
  const p1=await utilities('list_card_trades',{...dates,tradeType:'consume',pageNo:1},env,'owner',fetcher);
  assert.equal(p1.records.length,1);
  assert.equal(p1.next_page,null);
  assert.equal(seen[0].tradeType,'1');
  assert.equal(seen[0].pageSize,'30');
});
