import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './test-site-worker.mjs';

async function rpc(method,params={},id=1) {
  const response=await worker.fetch(new Request('https://test.example/mcp',{
    method:'POST',
    headers:{'content-type':'application/json'},
    body:JSON.stringify({jsonrpc:'2.0',id,method,params}),
  }));
  return {status:response.status,body:await response.json()};
}

test('standalone test site health endpoint is synthetic-only',async()=>{
  const response=await worker.fetch(new Request('https://test.example/health'));
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{
    ok:true,service:'campus-connect-image-content-test',mode:'synthetic-only',private_data:false
  });
});

test('MCP tools/list exposes only the synthetic image test tool',async()=>{
  const {status,body}=await rpc('tools/list');
  assert.equal(status,200);
  assert.deepEqual(body.result.tools.map(item=>item.name),['test_mcp_image_content']);
});

test('MCP tools/call returns a valid PNG image content block',async()=>{
  const {status,body}=await rpc('tools/call',{name:'test_mcp_image_content',arguments:{}});
  assert.equal(status,200);
  assert.equal(body.result.content[0].type,'text');
  assert.match(body.result.content[0].text,/Synthetic MCP image fixture/);
  assert.equal(body.result.content[1].type,'image');
  assert.equal(body.result.content[1].mimeType,'image/png');
  const bytes=Buffer.from(body.result.content[1].data,'base64');
  assert.deepEqual([...bytes.subarray(0,8)],[137,80,78,71,13,10,26,10]);
  assert.ok(bytes.length>1000);
});

test('standalone test site refuses all non-test tools',async()=>{
  const {body}=await rpc('tools/call',{name:'list_courses',arguments:{}});
  assert.equal(body.result.isError,true);
  assert.match(body.result.content[0].text,/Only the synthetic image test tool is enabled/);
});
