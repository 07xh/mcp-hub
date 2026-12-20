import {build} from '../campus-connect/node_modules/esbuild/lib/main.js';
await build({entryPoints:[new URL('./production-entry.mjs',import.meta.url).pathname],
  outfile:'dist/production-worker.mjs',bundle:true,platform:'browser',format:'esm',
  external:['cloudflare:*'],minify:true,legalComments:'inline',target:'es2022'});
