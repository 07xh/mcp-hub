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
