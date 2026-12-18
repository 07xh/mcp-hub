import {build} from 'esbuild';
await build({entryPoints:[new URL('./muse-entry.mjs', import.meta.url).pathname],outfile:'dist/muse-worker.mjs',
  bundle:true,platform:'browser',format:'esm',external:['cloudflare:*'],minify:true,target:'es2022'});
