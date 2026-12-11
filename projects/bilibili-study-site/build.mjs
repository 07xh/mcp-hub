import {mkdir,readFile,writeFile} from 'node:fs/promises';
const sources=await Promise.all(['danmaku.mjs','bili.mjs','subtitle-import.mjs','worker.mjs'].map(file=>readFile(file,'utf8')));
const license=await readFile('LICENSE','utf8');
await mkdir('dist/server',{recursive:true});
await writeFile('dist/server/index.js','/*\n'+license+'\n*/\n'+
  sources.map(text=>text.replace(/^import .*;\r?\n/gm,'').replace(/^export (?!default)/gm,'')).join('\n'));
