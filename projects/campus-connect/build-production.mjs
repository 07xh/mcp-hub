import {fileURLToPath} from 'node:url';
import {pdfAssetsPlugin} from './build-pdf-assets.mjs';
import {html} from './chat/compile.mjs';
import {build} from 'esbuild';
const inlineCardPlugin = {name:'inline-static-card',setup(b){b.onLoad({filter:/[\\/]chat[\\/]compile\.mjs$/},()=>({contents:'export const html = '+JSON.stringify(html),loader:'js'}));}};
await build({entryPoints:[fileURLToPath(new URL('./production-entry.mjs',import.meta.url))],
  outfile:'dist/production-worker.mjs',plugins:[pdfAssetsPlugin,inlineCardPlugin],bundle:true,
  platform:'browser',format:'esm',external:['cloudflare:*'],minify:true,
  legalComments:'inline',target:'es2022'});
