import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';

const root = path.resolve(import.meta.dirname, '..');
const outputDir = path.join(root, 'dist');
const manifestPath = '.claude-plugin/plugin.json';
const mappingPath = 'docs/SKILL_TOOL_MAPPING.md';
const routingPath = 'docs/SKILL_ROUTING.md';
const skills = ['document-reading', 'assignment-coach', 'campus-briefing', 'course-materials-tutor', 'campus-notices'];

async function safeRead(relativePath) {
  if (path.isAbsolute(relativePath) || relativePath.split(/[\\/]/).includes('..')) {
    throw new Error('Unsafe package path: ' + relativePath);
  }
  const absolute = path.resolve(root, relativePath);
  if (!absolute.startsWith(root + path.sep)) throw new Error('Path escapes package root: ' + relativePath);
  const info = await lstat(absolute);
  if (info.isSymbolicLink() || !info.isFile()) throw new Error('Refusing non-regular or symlink file: ' + relativePath);
  const actual = await realpath(absolute);
  if (!actual.startsWith(root + path.sep)) throw new Error('Resolved path escapes package root: ' + relativePath);
  if (info.size > 20 * 1024 * 1024) throw new Error('File exceeds 20 MiB packaging limit: ' + relativePath);
  const data = await readFile(actual);
  if (/\.(?:md|txt|json|ya?ml|mjs|js|ts)$/i.test(relativePath)) {
    const text = data.toString('utf8');
    const secrets = [
      [/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, 'private-key material'],
      [/\bsk-[A-Za-z0-9_-]{20,}\b/, 'possible API key'],
      [/\bgh[pousr]_[A-Za-z0-9]{20,}\b/, 'possible GitHub token'],
    ];
    for (const [pattern, label] of secrets) {
      if (pattern.test(text)) throw new Error('Possible ' + label + ' in ' + relativePath);
    }
  }
  return data;
}

const manifest = JSON.parse((await safeRead(manifestPath)).toString('utf8'));
const mapping = await safeRead(mappingPath);
const routing = await safeRead(routingPath);
if(typeof manifest.name!=='string'||!/^[-_a-z0-9]{1,80}$/i.test(manifest.name)||
    typeof manifest.version!=='string'||!/^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/i.test(manifest.version)||!manifest.description){
  throw new Error('Claude plugin manifest requires name, version, and description.');
}

const files = [
  manifestPath,
  'README.md',
  'LICENSE',
  ...skills.map(skill => 'skills/' + skill + '/SKILL.md'),
  'skills/document-reading/references/campus-adapter.md',
];
const entries = [];
for (const relativePath of files) {
  const data = await safeRead(relativePath);
  if (relativePath.endsWith('/SKILL.md')) {
    const skill = path.basename(path.dirname(relativePath));
    const content = data.toString('utf8');
    const frontmatter = content.match(/^---\nname: ([a-z0-9-]+)\ndescription: ([^\n]+)\n---/);
    if (!frontmatter || frontmatter[1] !== skill) {
      throw new Error('Skill frontmatter name/description does not match directory: ' + skill);
    }
    if (frontmatter[2].length > 500) throw new Error('Skill description exceeds 500 characters: ' + skill);
    if (content.split('\n').length > 500) throw new Error('SKILL.md exceeds 500 lines: ' + skill);
    for (const required of ['references/tool-mapping.md', 'references/campus-workflows.md']) {
      if (!content.includes(required)) throw new Error('Missing shared reference link in ' + skill + ': ' + required);
    }
  }
  entries.push({ name: relativePath.replaceAll(path.sep, '/'), data });
}

for (const skill of skills) {
  entries.push({ name: 'skills/' + skill + '/references/tool-mapping.md', data: mapping });
  entries.push({ name: 'skills/' + skill + '/references/campus-workflows.md', data: routing });
}
entries.sort((a, b) => a.name.localeCompare(b.name));

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zip(items) {
  const localParts = [];
  const centralParts = [];
  let localOffset = 0;
  const dosDate = 0x0021;
  const dosTime = 0;
  for (const entry of items) {
    const name = Buffer.from(entry.name, 'utf8');
    const raw = Buffer.from(entry.data);
    const compressed = deflateRawSync(raw, { level: 9 });
    const checksum = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x0314, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(localOffset, 42);
    centralParts.push(central, name);
    localOffset += local.length + name.length + compressed.length;
  }
  const centralDirectory = Buffer.concat(centralParts);
  const localData = Buffer.concat(localParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(items.length, 8);
  end.writeUInt16LE(items.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(localData.length, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([localData, centralDirectory, end]);
}

const archive = zip(entries);
await mkdir(outputDir, { recursive: true });
const outputPath = path.join(outputDir, manifest.name + '-' + manifest.version + '.zip');
await writeFile(outputPath, archive);
console.log('Created ' + outputPath);
console.log('Entries: ' + entries.length);
console.log('Bytes: ' + archive.length);
console.log('SHA-256: ' + createHash('sha256').update(archive).digest('hex'));
