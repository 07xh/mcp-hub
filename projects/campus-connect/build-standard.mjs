import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';

const target=process.argv[2]??'standard';
if(!['standard','muse'].includes(target))throw new Error('Expected standard or muse');
await build({
  entryPoints:[fileURLToPath(new URL('./'+target+'-entry.mjs',import.meta.url))],
  outfile:'dist/'+target+'-worker.mjs',
  bundle:true,platform:'browser',format:'esm',external:['cloudflare:*'],minify:true,target:'es2022'
});
