import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function readZip(buffer) {
  let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  assert.notEqual(eocd, -1, 'ZIP end-of-central-directory record exists');
  const count = buffer.readUInt16LE(eocd + 10);
  let cursor = buffer.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    assert.equal(buffer.readUInt32LE(cursor), 0x02014b50, 'central directory signature');
    const method = buffer.readUInt16LE(cursor + 10);
    const checksum = buffer.readUInt32LE(cursor + 16);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.toString('utf8', cursor + 46, cursor + 46 + nameLength);
    assert.ok(!entries.has(name), 'no duplicate ZIP entry: ' + name);
    assert.equal(buffer.readUInt32LE(localOffset), 0x04034b50, 'local header signature');
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
    const data = method === 8 ? inflateRawSync(compressed) : method === 0 ? compressed : null;
    assert.ok(data, 'supported ZIP compression for ' + name);
    assert.equal(data.length, uncompressedSize, 'uncompressed size for ' + name);
    assert.equal(crc32(data), checksum, 'CRC32 for ' + name);
    entries.set(name, data);
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

test('Claude Skill plugin package is valid, deterministic, complete, and excludes runtime secrets', async () => {
  const manifest = JSON.parse(await readFile(path.join(root, '.claude-plugin/plugin.json'), 'utf8'));
  const output = path.join(root, 'dist', manifest.name + '-' + manifest.version + '.zip');
  execFileSync(process.execPath, ['scripts/package-plugin.mjs'], { cwd: root, stdio: 'pipe' });
  const first = await readFile(output);
  const entries = readZip(first);

  const skills = ['document-reading', 'assignment-coach', 'campus-briefing', 'course-materials-tutor', 'campus-notices'];
  const expected = [
    '.claude-plugin/plugin.json', 'README.md', 'LICENSE',
    ...skills.map(name => 'skills/' + name + '/SKILL.md'),
    'skills/document-reading/references/campus-adapter.md',
    ...skills.flatMap(name => [
      'skills/' + name + '/references/tool-mapping.md',
      'skills/' + name + '/references/campus-workflows.md',
    ]),
  ].sort();
  assert.deepEqual([...entries.keys()].sort(), expected);
  assert.equal(entries.size, 19);

  for (const skill of skills) {
    const text = entries.get('skills/' + skill + '/SKILL.md').toString('utf8');
    assert.match(text, new RegExp('^---\\nname: ' + skill + '\\n'));
    assert.ok(entries.has('skills/' + skill + '/references/tool-mapping.md'));
    assert.ok(entries.has('skills/' + skill + '/references/campus-workflows.md'));
  }

  const pluginManifest = JSON.parse(entries.get('.claude-plugin/plugin.json').toString('utf8'));
  assert.equal(pluginManifest.name, manifest.name);
  assert.equal(pluginManifest.version, manifest.version);
  assert.equal(entries.get('skills/document-reading/references/campus-adapter.md').toString('utf8').length > 1000, true);

  for (const name of entries.keys()) {
    assert.doesNotMatch(name, /(?:worker\\.mjs|node_modules|evals|\\.env|hosting\\.json)/i);
  }
  for (const [name, data] of entries) {
    const text = data.toString('utf8');
    assert.doesNotMatch(text, /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/);
    assert.doesNotMatch(text, /\\bgh[pousr]_[A-Za-z0-9]{20,}\\b/);
    assert.doesNotMatch(text, /\\bsk-[A-Za-z0-9_-]{20,}\\b/);
  }

  execFileSync(process.execPath, ['scripts/package-plugin.mjs'], { cwd: root, stdio: 'pipe' });
  const second = await readFile(output);
  assert.equal(createHash('sha256').update(first).digest('hex'), createHash('sha256').update(second).digest('hex'));
  await rm(output, { force: true });
});
