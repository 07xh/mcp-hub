import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorker} from './worker.mjs';

test('isolated test mode exposes only a synthetic MCP image tool without auth',async()=>{
  const worker=createWorker(async()=>{throw new Error('upstream fetch must never be called');});
  const env={MCP_IMAGE_TEST_MODE:'true'};
  const health=await worker.fetch(new Request('https://test.example/health'),env);
  assert.equal(health.status,200);
  assert.deepEqual(await health.json(),{ok:true,service:'campus-connect-image-content-test',mode:'synthetic-only',private_data:false});

  const list=await worker.fetch(new Request('https://test.example/mcp',{
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list'}),
  }),env);
  const listed=await list.json();
  assert.deepEqual(listed.result.tools.map(tool=>tool.name),['test_mcp_image_content']);

  const call=await worker.fetch(new Request('https://test.example/mcp',{
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'test_mcp_image_content',arguments:{}}}),
  }),env);
  const called=await call.json();
  assert.equal(called.result.content[0].type,'text');
  assert.equal(called.result.content[1].type,'image');
  assert.equal(called.result.content[1].mimeType,'image/png');
  assert.ok(called.result.content[1].data.length>1000);

  const blocked=await worker.fetch(new Request('https://test.example/mcp',{
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'list_courses',arguments:{}}}),
  }),env);
  assert.equal((await blocked.json()).error.code,-32001);
});
