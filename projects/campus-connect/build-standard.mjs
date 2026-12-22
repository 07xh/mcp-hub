import {define} from './build-info.mjs';
import {pdfAssetsPlugin} from './build-pdf-assets.mjs';
import {build} from 'esbuild';
await build({define,entryPoints:[new URL('./standard-entry.mjs', import.meta.url).pathname],outfile:'dist/standard-worker.mjs',
  plugins:[pdfAssetsPlugin],bundle:true,platform:'browser',format:'esm',external:['cloudflare:*'],minify:true,legalComments:'inline',target:'es2022'});
