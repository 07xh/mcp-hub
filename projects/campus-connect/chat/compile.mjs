// Node only. Production imports the resulting static string, never the compiler.
import { buildSync, transformSync } from 'esbuild';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const local = path => fileURLToPath(new URL(path, import.meta.url));
const css = transformSync(readFileSync(local('card.css'),'utf8'), {loader:'css',minify:true}).code;
const js = buildSync({entryPoints:[local('client.mjs')], target:'es2020', platform:'browser', format:'iife',
  bundle:true, write:false, minify:true, legalComments:'none'}).outputFiles[0].text;
const skelRow = '<div class="sk-row"><b></b><i></i></div>';
export const html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'+
  '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'+
  '<title>校园通</title><style>'+css+'</style></head><body>'+
  '<main id="card" aria-label="校园通"><div class="skeleton" role="status" aria-label="正在读取校园通">'+
  '<div class="sk-head"></div>'+skelRow+skelRow+skelRow+
  '<div class="sk-note">正在连接聊天窗口…</div></div></main>'+
  '<script>'+js.replace(/<\/script/gi,'<\\/script')+'</script></body></html>';
