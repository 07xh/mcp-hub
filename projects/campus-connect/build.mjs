import {define} from './build-info.mjs';
import {pdfAssetsPlugin} from './build-pdf-assets.mjs';
import {mkdir,readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {gzipSync} from 'node:zlib';

const outfile = 'dist/server/index.js';
await mkdir('dist/server',{recursive:true});
await build({define,
  entryPoints:['worker.mjs'],
  outfile,
  format:'esm',
  platform:'browser',
  target:'es2022',
  plugins:[pdfAssetsPlugin],bundle:true,
  minify:true,
  legalComments:'inline',
});

const bundle = await readFile(outfile);
console.log(`${outfile}: ${bundle.length} bytes, ${gzipSync(bundle).length} bytes gzip`);
