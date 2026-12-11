import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
const license=await readFile('LICENSE','utf8');
await build({
  entryPoints:['worker.mjs'],outfile:'dist/server/index.js',bundle:true,
  format:'esm',platform:'browser',target:'es2022',legalComments:'inline',
  banner:{js:'/*\nIncludes qrcode-generator, Copyright (c) 2009 Kazuhiko Arase (MIT).\n'+license+'\n*/'}
});
