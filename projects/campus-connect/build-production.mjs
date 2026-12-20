import {pdfAssetsPlugin} from './build-pdf-assets.mjs';
import {build} from 'esbuild';
await build({entryPoints:[new URL('./production-entry.mjs',import.meta.url).pathname],
  outfile:'dist/production-worker.mjs',plugins:[pdfAssetsPlugin],bundle:true,
  platform:'browser',format:'esm',external:['cloudflare:*'],minify:true,
  legalComments:'inline',target:'es2022'});
