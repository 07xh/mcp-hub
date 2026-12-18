import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createWorker} from './worker.mjs';

test('shared mapping exactly covers runtime read-only tool names',async()=>{
  const mapping=await readFile(new URL('./docs/SKILL_TOOL_MAPPING.md',import.meta.url),'utf8');
  const rows=[...mapping.matchAll(/^\| \*\*([a-z][a-z_]+)\*\* \|/gm)].map(m=>m[1]);
  const worker=createWorker(()=>{throw new Error('Discovery must not call upstream');});
  const response=await worker.fetch(new Request('https://campus.test/mcp',{
    method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list'}),
  }),{});
  const {result}=await response.json();
  assert.deepEqual(rows.sort(),result.tools.map(x=>x.name).sort());
  assert.ok(result.tools.every(x=>x.annotations.readOnlyHint&&x.annotations.destructiveHint===false&&x.inputSchema.additionalProperties===false));
});
