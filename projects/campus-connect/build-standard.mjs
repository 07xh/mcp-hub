import {build} from 'esbuild';
await build({entryPoints:[new URL('./standard-entry.mjs', import.meta.url).pathname],outfile:'dist/standard-worker.mjs',
  bundle:true,platform:'browser',format:'esm',external:['cloudflare:*'],minify:true,target:'es2022'});
