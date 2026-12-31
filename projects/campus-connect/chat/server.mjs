import {icons} from './icon.mjs';
import {html} from './compile.mjs';

export const template = {
  icons,
  uri:'ui://campus/agenda-v6.html', name:'校园通 · 日程与通知',
  mimeType:'text/html;profile=mcp-app'
};

export const legacyUris = new Set([
  'ui://campus/agenda-v1.html',
  'ui://campus/agenda-v2.html',
  'ui://campus/agenda-v3.html',
  'ui://campus/agenda-v4.html',
  'ui://campus/agenda-v5.html',
  'ui://campus/course-card.html'
]);

const views = new Set(['list_homework','list_pending_homework','get_schedule','list_exams','list_notices',
  'list_ncwu_notices','search_ncwu_notices','list_courses','get_weekly_briefing']);
const details = new Set(['get_homework_detail','get_ncwu_notice']);
export function toolDescriptor(schema) {
  if (!views.has(schema.name) && !details.has(schema.name)) return schema;
  const ui = {visibility:['model','app']};
  const meta = {ui};
  if (views.has(schema.name)) {
    ui.resourceUri = template.uri;
    meta['openai/ui'] = {preferredModelDisplayMode:'inline'};
  }
  return {...schema,icons,_meta:meta};
}

export function widgetResource() {
  return {uri:template.uri,mimeType:template.mimeType,text:html,_meta:{
    ui:{prefersBorder:false,csp:{connectDomains:[],resourceDomains:[]}},
    'openai/ui':{availableDisplayModes:['inline','fullscreen'],preferredDisplayMode:'inline'},
    'openai/widgetDescription':'校园通只读列表。可勾选条目继续追问，点击条目查看详情。简短概括，避免重复整张列表。'
  }};
}

// Expose only validated input and data that the calling user already receives as text.
export function toolResult(name,args,data,content) {
  if (!views.has(name) && !details.has(name)) return {content};
  return {content, structuredContent:{tool:name,query:args,data}};
}
