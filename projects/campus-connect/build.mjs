import {pdfAssetsPlugin} from './build-pdf-assets.mjs';
import {mkdir,readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {gzipSync} from 'node:zlib';
import {html} from './chat/compile.mjs';

export const inlineCardPlugin = {
  name:'inline-static-card',
  setup(builder){
    builder.onLoad({filter:/[\\/]chat[\\/]compile\.mjs$/},()=>({
      contents:'export const html = '+JSON.stringify(html),loader:'js'
    }));
  }
};

const outfile = 'dist/server/index.js';
await mkdir('dist/server',{recursive:true});
await build({
  entryPoints:['worker.mjs'],
  outfile,
  format:'esm',
  platform:'browser',
  target:'es2022',
  plugins:[pdfAssetsPlugin,inlineCardPlugin],bundle:true,
  minify:true,
  legalComments:'inline',
});

const bundle = await readFile(outfile);
console.log('Campus card:',Buffer.byteLength(html),'bytes,',gzipSync(html).length,'bytes gzip');
console.log(`${outfile}: ${bundle.length} bytes, ${gzipSync(bundle).length} bytes gzip`);
