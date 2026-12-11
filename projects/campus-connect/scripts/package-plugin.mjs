import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';

const root = path.resolve(import.meta.dirname, '..');
const outputDir = path.join(root, 'dist');
const manifestPath = path.join(root, '.claude-plugin', 'plugin.json');
const mappingPath = path.join(root, 'docs', 'SKILL_TOOL_MAPPING.md');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const mapping = await readFile(mappingPath);
const workflow = await readFile(path.join(root, 'docs', 'SKILL_WORKFLOW_POLICY.md'));

const skills = ['document-reading', 'assignment-coach', 'campus-briefing', 'course-materials-tutor', 'campus-notices'];
const files = [
  '.claude-plugin/plugin.json',
  ...skills.map(skill => 'skills/' + skill + '/SKILL.md'),
  'skills/document-reading/references/campus-adapter.md',
];

const entries = [{name: 'plugin.json', data: Buffer.from(JSON.stringify(manifest,null,2)+'\n')}];
for (const relativePath of files) {
  const data = await readFile(path.join(root, relativePath));
  entries.push({ name: relativePath.replaceAll(path.sep, '/'), data });
}
for (const skill of skills) {
  entries.push({name: 'skills/'+skill+'/references/workflow-policy.md',data:workflow});
  entries.push({
    name: 'skills/' + skill + '/references/tool-mapping.md',
    data: mapping,
  });
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zip(entriesToWrite) {
  const localParts = [];
  const centralParts = [];
  let localOffset = 0;
  const dosDate = 0x0021; // deterministic 1980-01-01
  const dosTime = 0;

  for (const entry of entriesToWrite.sort((a, b) => a.name.localeCompare(b.name))) {
    const name = Buffer.from(entry.name, 'utf8');
    const raw = Buffer.from(entry.data);
    const compressed = deflateRawSync(raw, { level: 9 });
    const checksum = crc32(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(8, 8); // DEFLATE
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
  end.writeUInt16LE(entriesToWrite.length, 8);
  end.writeUInt16LE(entriesToWrite.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(localData.length, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([localData, centralDirectory, end]);
}

if (!manifest.name || !manifest.version) throw new Error('Plugin manifest requires name and version.');
for (const skill of skills) {
  const skillPath = path.join(root, 'skills', skill, 'SKILL.md');
  const content = await readFile(skillPath, 'utf8');
  if (!content.startsWith('---\nname: ' + skill + '\n')) {
    throw new Error('Skill frontmatter name does not match directory: ' + skill);
  }
}

const archive = zip(entries);
await mkdir(outputDir, { recursive: true });
const outputPath = path.join(outputDir, manifest.name + '-' + manifest.version + '.zip');
await writeFile(outputPath, archive);
console.log('Created ' + outputPath);
console.log('Entries: ' + entries.length);
console.log('Bytes: ' + archive.length);
console.log('SHA-256: ' + createHash('sha256').update(archive).digest('hex'));
