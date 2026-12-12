import {attachmentDownloadTarget,parseAttachment,readAttachmentBytes} from './attachments.mjs';
import {homeworkNodes,homeworkTree} from './homework.mjs';
import {CampusError,decode,safeDecodeURIComponent} from './shared.mjs';

const dirEndpoint='https://mooc2-ans.chaoxing.com/mooc2-ans/coursedata/stu-datalist';
const fileOrigins=new Set(['https://d0.cldisk.com','https://d1.cldisk.com','https://pan-yz.cldisk.com',
  'https://d0.ananas.chaoxing.com','https://d1.ananas.chaoxing.com']);
export function approvedMaterialTarget(value){
  const url=attachmentDownloadTarget(value,dirEndpoint);
  return url&&fileOrigins.has(url.origin)?url:null;
}
const rowPattern=/^toOpen\('([^']*)','([^']*)',(\d+),'([^']*)',\s*'([^']*)','([^']*)',([^,]+),([^,]+),'([^']*)','([^']*)'/;
const encoder=new TextEncoder();
const disabled=node=>Object.hasOwn(node.attrs,'disabled')||Object.hasOwn(node.attrs,'inert')||
  node.attrs['aria-disabled']==='true'||/(?:^|\s)(?:disabled|preview-only)(?:\s|$)/i.test(node.attrs.class??'');
async function publicId(key){
  const sha=new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(JSON.stringify(key))));
  return Array.from(sha.subarray(0,12),x=>x.toString(16).padStart(2,'0')).join('');
}
async function eligible(client,course,folder){
  let page=await client.materialsPage(course);
  for(const part of folder){
    const candidates=[...homeworkNodes(homeworkTree(page),disabled)].filter(x=>x.tag==='dt').map(x=>rowPattern.exec(x.attrs.onclick??'')).filter(x=>x&&x[2]==='afolder'&&safeDecodeURIComponent(decode(x[1]))===part);
    if(candidates.length!==1)throw new CampusError('资料文件夹不存在、不可见或名称重复。');
    page=await client.materialsPage(course,candidates[0][3],decode(candidates[0][10]));
  }
  const picked=[];
  for(const node of homeworkNodes(homeworkTree(page),disabled)){
    if(node.tag!=='dt')continue;
    const row=rowPattern.exec(node.attrs.onclick??'');
    if(!row||row[2]==='afolder')continue;
    const name=safeDecodeURIComponent(decode(row[1])).trim();
    const format=/\.(pdf|docx|txt)$/i.exec(name)?.[1].toLowerCase();
    if(!format||name.length>180||/[\u0000-\u001f/\\]/.test(name))continue;
    const urls=new Set();
    for(const a of homeworkNodes(node,x=>disabled(x)||x!==node&&x.tag==='dt')){
      if(a.tag!=='a'||!Object.hasOwn(a.attrs,'download')||Object.hasOwn(a.attrs,'disabled')||a.attrs['aria-disabled']==='true')continue;
      const target=approvedMaterialTarget(a.attrs.href);
      if(target)urls.add(target.href);
    }
    if(urls.size!==1)continue;
    picked.push({material_id:await publicId([course.id,folder,row[3],name]),name,format,url:[...urls][0]});
  }
  const duplicates=new Set();
  const first=new Map();
  for(const f of picked){if(first.has(f.material_id))duplicates.add(f.material_id);else first.set(f.material_id,f);}
  return [...first.values()].filter(f=>!duplicates.has(f.material_id));
}
async function scope(client,args){
  const folder=args.folder?args.folder.split('/').filter(Boolean):[];
  if(folder.length>6||folder.some(p=>p==='.'||p==='..'))throw new CampusError('资料文件夹路径无效或超过六层。','invalid_argument');
  return eligible(client,await client.course(args.course),folder);
}
export async function listReadableMaterials(client,args){
  const all=await scope(client,args);
  const offset=args.offset??0;
  const items=all.slice(offset,offset+(args.limit??20)).map(({url,...rest})=>rest);
  return {items,total:all.length,next_offset:offset+items.length<all.length?offset+items.length:null,
    scope:'explicit_visible_download_only'};
}
export async function parseCourseMaterial(client,args){
  if(!/^[a-f0-9]{24}$/.test(args.material_id))throw new CampusError('资料标识无效。','invalid_argument');
  const file=(await scope(client,args)).find(f=>f.material_id===args.material_id);
  if(!file)throw new CampusError('在这个课程和文件夹中找不到仍开放读取的资料。','invalid_argument');
  const actual=await readAttachmentBytes(await client.request('courseMaterialFile',{},file.url),file);
  if(actual.format!==file.format)throw new CampusError('返回文件格式与课程资料不匹配。');
  return {...await parseAttachment({...actual,name:file.name},args.offset??0,args.limit??3),source:'course_material'};
}
