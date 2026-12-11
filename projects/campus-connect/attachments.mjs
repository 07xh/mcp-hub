import {homeworkTree, homeworkNodes, homeworkText, renderedHomeworkHeading} from './homework.mjs';
import {decode, CampusError} from './shared.mjs';
import {getDocumentProxy} from 'unpdf';

const attachmentLimit = 8 * 1024 * 1024;
const attachmentPageOrigins = new Set(['https://mooc1.chaoxing.com','https://mooc2-ans.chaoxing.com','https://mooc1-1.chaoxing.com']);
const attachmentFileOrigins = new Set(['https://d0.cldisk.com','https://d1.cldisk.com','https://pan-yz.cldisk.com','https://d0.ananas.chaoxing.com','https://d1.ananas.chaoxing.com']);
const attachmentFail = message => { throw new CampusError(message); };
const attachmentExt = /\.(docx|pdf|doc|xlsx?|pptx?|txt|zip|rar|png|jpe?g|csv|py)$/i;

export function attachmentTarget(value, base) {
  try {
    if (typeof value !== 'string' || !value.trim()) return null;
    const url = new URL(decode(value),base);
    if (url.username || url.password || url.hash || /%(?:2f|5c|00)/i.test(url.pathname)) return null;
    if (attachmentPageOrigins.has(url.origin) &&
        /^\/(?:mooc-ans\/|mooc2-ans\/)?(?:ueditorupload\/(?:download|downloadFile|showFile|read)|mooc2\/work\/(?:downloadAttach|downloadAttachment))\/?$/i.test(url.pathname)) return url;
    if (attachmentFileOrigins.has(url.origin) && url.pathname !== '/' &&
        !/\b(?:login|verify|captcha|antispider)\b/i.test(url.pathname)) return url;
  } catch { /* Links outside the supported URLs are ignored. */ }
  return null;
}
export const isAttachmentPreview = url => /\/ueditorupload\/(?:showFile|read)\/?$/i.test(url.pathname);
function attachmentFilename(value) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f/\\]/g,'_').trim().slice(0,180);
}
export function attachmentDownloadTarget(value,base) {
  if (typeof value!=='string') return null;
  try {
    const url = new URL(decode(value),base);
    // The official client upgrades legacy file links when the page uses HTTPS.
    if (url.protocol==='http:' && !url.port && attachmentFileOrigins.has('https://'+url.hostname)) {
      url.protocol='https:';
    }
    return attachmentTarget(url.href);
  } catch { return null; }
}
function isOfficialCloudFrame(rawUrl, pageUrl) {
  if (typeof rawUrl!=='string' || !rawUrl.trim()) return false;
  try {
    const url = new URL(decode(rawUrl),pageUrl);
    return attachmentPageOrigins.has(url.origin) && url.origin===new URL(pageUrl).origin &&
      url.pathname==='/ananas/common-modules/attachment/insertCloud.html' &&
      !url.username && !url.password && !url.search && !url.hash;
  } catch { return false; }
}
const hasSection = (node, name) => (node.attrs.class ?? '').split(/\s+/).includes(name);
const answerSection = node => ['rightAnswerContent','referenceAnswer','teacherAnswerContent'].some(name=>hasSection(node,name));
const omitAnswerSection = node => answerSection(node) || hasSection(node,'stuAnswerContent') || hasSection(node,'stem_answer');
const omitAnswerContent = node => omitAnswerSection(node) ||
  ['answerBg','answer','analysis','rightAnswer','correctAnswer','correct'].some(name=>hasSection(node,name));
function teacherContent(tree, includeHeading) {
  const visible = [...homeworkNodes(tree,omitAnswerSection)];
  const sections = new Set(visible.filter(node=>hasSection(node,'qtContent')));
  if (includeHeading) {
    const questionContainers = visible.filter(node=>hasSection(node,'mark_table') && hasSection(node,'ans-cc') ||
      node.tag==='form' && node.attrs.id==='submitForm');
    const renderedHeadings = new Map();
    for (const container of questionContainers) {
      const rows = [...homeworkNodes(container,omitAnswerSection)].filter(node=>hasSection(node,'questionLi'));
      for (const row of rows) {
        for (const node of homeworkNodes(row,omitAnswerContent)) {
          if (node.tag==='h3' && hasSection(node,'mark_name')) sections.add(node);
        }
        // On the authorized answer page this heading is rendered for sighted
        // readers. aria-hidden only excludes it from the accessibility tree.
        for (const node of row.children) {
          const heading = renderedHomeworkHeading(node);
          if (heading && !omitAnswerContent(heading)) renderedHeadings.set(node,heading);
        }
      }
    }
    for (const heading of renderedHeadings.values()) sections.add(heading);
  }
  return [...sections];
}
function publicWorkScripts(html, pageUrl) {
  const scripts = new Set();
  for (const script of html.matchAll(/<script\b[^>]*?\ssrc\s*=\s*["']([^"']+)["']/gi)) {
    try {
      const url = new URL(decode(script[1]),pageUrl);
      if (url.protocol==='https:' && /^(?:mooc1|mooc1-api|mooc1-1|mooc2-ans)\.chaoxing\.com$/.test(url.hostname) &&
          !url.username && !url.password && !url.port && /^\/[a-z\d_./-]+\.js$/i.test(url.pathname) &&
          /work|attach|ueditor|fanyaMark/i.test(url.pathname)) scripts.add(url.origin+url.pathname);
    } catch { /* Only known public resource paths are returned. */ }
  }
  return [...scripts];
}
export function teacherAttachmentEvidence(html, pageUrl) {
  const sections = teacherContent(homeworkTree(html),true);
  const visible = new Set(sections.flatMap(node=>[...homeworkNodes(node,omitAnswerContent)]));
  const question = sections.map(node=>homeworkText(node,decode,omitAnswerContent)).join(' ').slice(0,24000);
  const names = [...new Set([...question.matchAll(/(?:^|[\s‘“"'`，。、：:；;（(])([\p{L}\d_-][\p{L}\d_.-]{0,70}\.(?:docx?|pdf|xlsx?|pptx?|txt|zip|rar|jpe?g|png|csv|py|json|log|dat|md|tsv|xml|ini|bin|pkl|pickle|html|wav|mp3))(?=$|[\s’”"'`，。、：:；;）)])/giu)].map(match=>match[1]))].slice(0,25);
  const imageCount = [...visible].filter(node=>node.tag==='img').length;
  const links = [...visible].filter(node=>node.tag==='a' && typeof node.attrs.href==='string').map(node=>{
    try {
      const url = new URL(decode(node.attrs.href),pageUrl);
      if (url.protocol==='https:' && !url.username && !url.password) {
        return {type:attachmentTarget(url.href,pageUrl)?'known_file_host':url.origin===new URL(pageUrl).origin?'site_link':'other_site',
          extension:url.pathname.match(attachmentExt)?.[1]??null};
      }
    } catch { /* Pages can contain placeholders instead of links. */ }
    return {type:'placeholder',extension:null};
  }).slice(0,20);
  return {status:sections.length ? names.length ? 'filename_reference_only' : 'no_download_link_observed' : 'teacher_content_unrecognized',
    file_names_mentioned:names,inline_image_count:imageCount,links,
    mentions_attachment:/附件|随附|下载/.test(question)};
}
export function findHomeworkAttachments(html, pageUrl, preview = false, teacherOnly = false, includeHeading = teacherOnly, submittedEditors = []) {
  html = html.replace(/<!--[\s\S]*?-->/g,'');
  const tree = homeworkTree(html);
  const teacherSections = teacherContent(tree,includeHeading);
  const studentSections = teacherOnly ? [] : [...homeworkNodes(tree,answerSection)].filter(node=>hasSection(node,'stuAnswerContent'));
  const area = preview ? [[tree,null]] : [
    ...teacherSections.map(node=>[node,'teacher_question']),
    ...studentSections.map(node=>[node,'student_submission']),
    ...submittedEditors.map(node=>[node,'student_submission'])
  ];
  // Follow the official preview-attach.js route only if the page allows downloads.
  const downloadInput = html.match(/<input\b(?=[^>]*\bid\s*=\s*['"]allowDownloadAttachment['"])[^>]*>/i)?.[0];
  const explicit = downloadInput?.match(/\bvalue\s*=\s*(?:['"]([^'"]*)['"]|([^\s>]+))/i);
  const setting = explicit?.[1] ?? explicit?.[2];
  const noDownloadPath = html.match(/\b(?:window\.)?ATTACH__NO_DOWNLOAD_PATH\s*=\s*(['"])([^'"\r\n]*)\1/)?.[2];
  const downloadPolicy = setting==='1' ? 'enabled' : setting!==undefined ? 'disabled' :
    noDownloadPath ? 'preview_only' : /ATTACH__NO_DOWNLOAD_PATH/.test(html) && noDownloadPath===undefined ? 'unconfirmed' : 'unspecified';
  const restricted = ['disabled','preview_only','unconfirmed'].includes(downloadPolicy);
  const hasOfficialViewer = publicWorkScripts(html,pageUrl).some(script=>new URL(script).pathname==='/mooc-ans/space/work/js/preview-attach.js');
  const found = new Map();
  for (const [section,source] of area) for (const node of homeworkNodes(section,source==='teacher_question'?omitAnswerContent:answerSection)) {
    const attrs = node.attrs;
    const frame = node.tag === 'iframe' && (hasSection(node,'attach-iframe') || isOfficialCloudFrame(attrs.src,pageUrl));
    const downloadButton = preview && node.tag==='a' && hasSection(node,'btnDown');
    const editor = !preview && ['attachNew','attachUrl','attachZT'].some(name=>hasSection(node,name));
    if (!frame && !editor && node.tag !== 'a') continue;
    const label = editor ? node.children.find(child=>typeof child!=='string' && child.tag==='span' &&
      !homeworkNodes(child).next().done) : null;
    const byObject = frame || editor && hasSection(node,'attachNew');
    const idHint = frame ? attrs.objectid : label?.attrs.data;
    const objectId = byObject && /^[a-z0-9_-]{6,128}$/i.test(idHint ?? '') ? idHint : null;
    const hint = attrs.filename || attrs['data-filename'] || attrs.download || attrs.title ||
      (editor ? label?.attrs.name || homeworkText(label,decode).trim() : frame ? '' : homeworkText(node,decode).trim());
    const rawUrl = frame ? attrs.src : editor ? (byObject ? null : label?.attrs.data) : attrs.href;
    let url = preview ? attachmentDownloadTarget(rawUrl,pageUrl) : attachmentTarget(rawUrl,pageUrl);
    const placeholder = !rawUrl || /^(?:about:blank|javascript:void\(0\);?)$/i.test(rawUrl);
    // insertCloud sends the authorized iframe's attachment to preview-attach.js.
    // Use the same preview request and leave the server's download policy in force.
    const officialViewer = frame && hasOfficialViewer && isOfficialCloudFrame(rawUrl,pageUrl);
    const statusUrl = officialViewer && objectId && setting==='1' ? new URL('/ananas/status/'+objectId,pageUrl).href : null;
    if (!url && objectId && attachmentExt.test(decode(hint ?? '')) && !restricted &&
        (officialViewer || placeholder && (!teacherOnly || editor || setting === '1' || frame && hasOfficialViewer))) {
      const pageOrigin = new URL(pageUrl).origin;
      if (attachmentPageOrigins.has(pageOrigin)) {
        url = new URL('/mooc-ans/ueditorupload/read',pageOrigin);
        url.search = new URLSearchParams({objectId,fileOriName:decode(hint)});
      }
    }
    const fromPath = url?.pathname.split('/').at(-1) ?? '';
    const name = attachmentFilename(decode(hint || (attachmentExt.test(fromPath) ? fromPath : '')));
    if (!url && !objectId || !frame && !downloadButton && !attachmentExt.test(name) && !Object.hasOwn(attrs,'download') &&
        !/^下载(?:附件|文件)?$/.test(name) && !attachmentExt.test(fromPath)) continue;
    const key = (url?.href ?? objectId)+'|'+source;
    found.set(key,{url,name:name || '作业附件',format:name.match(attachmentExt)?.[1]?.toLowerCase() ?? null,
      source,statusUrl,downloadButton,unavailable:restricted || !url && !statusUrl,
      download_status:restricted ? downloadPolicy : url || statusUrl ? 'available' : 'no_download_url'});
  }
  return [...found.values()].slice(0,40);
}
export async function readAttachmentBytes(response, file) {
  if (Number(response.headers.get('content-length')) > attachmentLimit) attachmentFail('附件超过 8 MiB 限制。');
  if (!response.body || /text\/html|application\/json/i.test(response.headers.get('content-type') ?? '')) {
    attachmentFail('学习通未返回附件文件，可能需要重新登录或在官方页面查看。');
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const {value,done} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > attachmentLimit) {
        await reader.cancel();
        attachmentFail('附件超过 8 MiB 限制。');
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  if (!size) attachmentFail('学习通返回了空附件。');
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk,offset); offset += chunk.length; }
  const header = response.headers.get('content-disposition') ?? '';
  const encodedName = header.match(/filename\*\s*=\s*UTF-8''([^;]+)/i)?.[1];
  const normalName = header.match(/filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;]+)/i)?.slice(1).find(Boolean);
  const name = attachmentFilename(encodedName ? decodeAttachmentName(encodedName) : normalName ?? file.name) || file.name;
  const magic = new TextDecoder().decode(bytes.subarray(0,8));
  const prefix = new TextDecoder().decode(bytes.subarray(0,1024));
  if (/antispiderShowVerify\.ac|processVerifyPng\.ac/.test(prefix)) attachmentFail('学习通要求人工验证。');
  if (/^\s*(?:<!doctype\s+html|<(?:html|head|body|script|form|title)[\s>])/i.test(prefix)) attachmentFail('学习通返回了网页，请在学习通中确认附件权限。');
  const extension = name.match(attachmentExt)?.[1]?.toLowerCase();
  const expected = file.format ?? file.name.match(attachmentExt)?.[1]?.toLowerCase();
  if ((expected==='pdf' && !magic.startsWith('%PDF-')) || (expected==='docx' && !magic.startsWith('PK\x03\x04'))) {
    attachmentFail('学习通返回的文件与附件格式不符。');
  }
  const format = magic.startsWith('%PDF-') ? 'pdf' : extension==='docx' && magic.startsWith('PK\x03\x04') ? 'docx' :
    ['txt','csv','py'].includes(extension) ? extension : null;
  return {bytes,name,format};
}
function decodeAttachmentName(value) {
  try { return decodeURIComponent(value); } catch { return value; }
}
function zipDirectory(data) {
  const view = new DataView(data.buffer,data.byteOffset,data.byteLength);
  let trailer = data.length-22;
  const min = Math.max(0,data.length-65557);
  while (trailer>=min && !(view.getUint32(trailer,true)===0x06054b50 &&
      view.getUint16(trailer+20,true)===data.length-trailer-22)) trailer--;
  if (trailer<min || view.getUint16(trailer+4,true)!==0 || view.getUint16(trailer+6,true)!==0) {
    attachmentFail('DOCX 压缩目录无效。');
  }
  const diskCount=view.getUint16(trailer+8,true);
  const count=view.getUint16(trailer+10,true);
  const directorySize=view.getUint32(trailer+12,true);
  const directoryOffset=view.getUint32(trailer+16,true);
  if (diskCount!==count || count===0xffff || directorySize===0xffffffff ||
      directoryOffset===0xffffffff || count>2048 ||
      directoryOffset+directorySize>trailer) attachmentFail('DOCX 压缩目录超出解析限制。');
  const entries=new Map();
  let at=directoryOffset;
  for (let i=0;i<count;i++) {
    if (at+46>directoryOffset+directorySize || view.getUint32(at,true)!==0x02014b50) {
      attachmentFail('DOCX 压缩目录条目无效。');
    }
    const nameLength=view.getUint16(at+28,true);
    const extra=view.getUint16(at+30,true);
    const comment=view.getUint16(at+32,true);
    const end=at+46+nameLength+extra+comment;
    if (end>directoryOffset+directorySize) attachmentFail('DOCX 压缩目录条目越界。');
    const name=new TextDecoder().decode(data.subarray(at+46,at+46+nameLength));
    if (!name || name.includes('\0') || name.startsWith('/') || name.includes('\\') || entries.has(name)) {
      attachmentFail('DOCX 文件路径无效或重复。');
    }
    entries.set(name,{
      flags:view.getUint16(at+8,true),
      method:view.getUint16(at+10,true),
      packed:view.getUint32(at+20,true),
      expanded:view.getUint32(at+24,true),
      local:view.getUint32(at+42,true),
    });
    at=end;
  }
  return {entries,centralOffset:directoryOffset};
}
async function zipEntry(data,directory,name,maxExpanded) {
  const entry=directory.entries.get(name);
  if (!entry) return null;
  if ((entry.flags&1) || ![0,8].includes(entry.method)) attachmentFail('DOCX 内含加密或不支持的压缩条目。');
  if (entry.expanded>maxExpanded) return {tooLarge:true,size:entry.expanded};
  const view=new DataView(data.buffer,data.byteOffset,data.byteLength);
  if (entry.local+30>directory.centralOffset || view.getUint32(entry.local,true)!==0x04034b50) {
    attachmentFail('DOCX 本地文件头无效。');
  }
  const localNameLength=view.getUint16(entry.local+26,true);
  const localExtraLength=view.getUint16(entry.local+28,true);
  const localName=new TextDecoder().decode(data.subarray(entry.local+30,entry.local+30+localNameLength));
  const start=entry.local+30+localNameLength+localExtraLength;
  if (localName!==name || start+entry.packed>directory.centralOffset) attachmentFail('DOCX 文件数据越界。');
  const input=data.subarray(start,start+entry.packed);
  if (entry.method===0) {
    if (entry.packed!==entry.expanded) attachmentFail('DOCX 存储条目长度不一致。');
    return input.slice();
  }
  const stream=new Blob([input]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader=stream.getReader(),chunks=[];
  let size=0;
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if (done) break;
      size+=value.length;
      if (size>maxExpanded || size>entry.expanded) {
        await reader.cancel();
        attachmentFail('DOCX 解压超过声明大小或安全限制。');
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  if (size!==entry.expanded) attachmentFail('DOCX 解压长度与压缩目录不一致。');
  const output=new Uint8Array(size);
  let offset=0;
  for (const chunk of chunks) { output.set(chunk,offset); offset+=chunk.length; }
  return output;
}
async function documentXml(data) {
  const directory=zipDirectory(data);
  const bytes=await zipEntry(data,directory,'word/document.xml',4*1024*1024);
  if (!(bytes instanceof Uint8Array)) attachmentFail('DOCX 正文不存在或超过解析限制。');
  try { return new TextDecoder('utf-8',{fatal:true}).decode(bytes); }
  catch { attachmentFail('DOCX 正文编码无效。'); }
}
function xmlAttributes(tag) {
  const attributes={};
  for (const match of tag.matchAll(/([A-Za-z_][\w:.-]*)\s*=\s*(["'])(.*?)\2/g)) {
    attributes[match[1]]=decode(match[3]);
  }
  return attributes;
}
function docxMediaPath(target) {
  if (typeof target!=='string' || !target.trim() || target.startsWith('/') ||
      /^[a-z][a-z\d+.-]*:/i.test(target) || target.includes('\0')) return null;
  const parts=['word'];
  for (const part of target.replace(/\\/g,'/').split('/')) {
    if (!part || part==='.') continue;
    if (part==='..') {
      if (parts.length<=1) return null;
      parts.pop();
    } else {
      if (part==='.' || part==='..' || part.includes('\0')) return null;
      parts.push(part);
    }
  }
  const path=parts.join('/');
  return /^word\/media\/[^/]+$/i.test(path) ? path : null;
}
function imageMimeType(bytes) {
  if (bytes.length>=8 && bytes[0]===0x89 && bytes[1]===0x50 && bytes[2]===0x4e && bytes[3]===0x47 &&
      bytes[4]===0x0d && bytes[5]===0x0a && bytes[6]===0x1a && bytes[7]===0x0a) return 'image/png';
  if (bytes.length>=3 && bytes[0]===0xff && bytes[1]===0xd8 && bytes[2]===0xff) return 'image/jpeg';
  if (bytes.length>=6 && ['GIF87a','GIF89a'].includes(new TextDecoder().decode(bytes.subarray(0,6)))) return 'image/gif';
  if (bytes.length>=12 && new TextDecoder().decode(bytes.subarray(0,4))==='RIFF' &&
      new TextDecoder().decode(bytes.subarray(8,12))==='WEBP') return 'image/webp';
  return null;
}
function docxImageOccurrences(xml) {
  const paragraphs=[],stack=[];
  const tokens=/<w:p(?=[\s>])(?:[^>"']|"[^"]*"|'[^']*')*>|<\/w:p\s*>|<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:(tab|br|cr)\b[^>]*\/>|<(?:a:blip|v:imagedata)\b[^>]*>/g;
  for (const token of xml.replace(/<!--[\s\S]*?-->/g,'').matchAll(tokens)) {
    if (token[0].startsWith('</w:p')) {
      if (!stack.length) attachmentFail('DOCX 段落结构无效。');
      stack.pop();
    } else if (token[0].startsWith('<w:p')) {
      if (token[0].endsWith('/>')) continue;
      if (paragraphs.length>=50000) attachmentFail('DOCX 段落数量超过图片提取安全限制。');
      const paragraph={index:paragraphs.length+1,textParts:[],relationshipIds:[]};
      paragraphs.push(paragraph);
      stack.push(paragraph);
    } else if (token[1]!==undefined && stack.length) {
      stack.at(-1).textParts.push(decode(token[1]));
    } else if (token[2] && stack.length) {
      stack.at(-1).textParts.push(token[2]==='tab'?'\t':'\n');
    } else if (stack.length) {
      const relId=token[0].match(/(?:r:embed|r:id)\s*=\s*(["'])(.*?)\1/);
      if (relId) stack.at(-1).relationshipIds.push(decode(relId[2]));
    }
  }
  if (stack.length) attachmentFail('DOCX 段落结构无效。');
  let textParagraphNumber=0;
  for (const paragraph of paragraphs) {
    paragraph.text=paragraph.textParts.join('').trim();
    delete paragraph.textParts;
    paragraph.textParagraphNumber=paragraph.text?++textParagraphNumber:null;
  }
  const previousText=new Array(paragraphs.length).fill(null);
  const nextText=new Array(paragraphs.length).fill(null);
  let nearest=null;
  for (let i=0;i<paragraphs.length;i++) {
    previousText[i]=nearest;
    if (paragraphs[i].text) nearest=paragraphs[i].text;
  }
  nearest=null;
  for (let i=paragraphs.length-1;i>=0;i--) {
    nextText[i]=nearest;
    if (paragraphs[i].text) nearest=paragraphs[i].text;
  }
  const occurrences=[];
  for (const paragraph of paragraphs) {
    for (const relationshipId of paragraph.relationshipIds) {
      if (occurrences.length>=512) attachmentFail('DOCX 图片数量超过当前提取安全限制。');
      const before=previousText[paragraph.index-1];
      const after=nextText[paragraph.index-1];
      occurrences.push({
        image_index:occurrences.length+1,
        relationship_id:relationshipId,
        paragraph_index:paragraph.index,
        text_paragraph_number:paragraph.textParagraphNumber,
        context:paragraph.text||null,
        context_before:before,
        context_after:after,
      });
    }
  }
  return occurrences;
}
export async function extractDocxImages(file,offset=0,limit=2) {
  if (file?.format!=='docx' || !(file.bytes instanceof Uint8Array)) attachmentFail('图片提取仅支持 DOCX 附件。');
  if (!Number.isInteger(offset) || offset<0 || offset>10000 ||
      !Number.isInteger(limit) || limit<1 || limit>2) attachmentFail('图片分页参数无效。');
  const directory=zipDirectory(file.bytes);
  const documentBytes=await zipEntry(file.bytes,directory,'word/document.xml',4*1024*1024);
  if (!(documentBytes instanceof Uint8Array)) attachmentFail('DOCX 正文不存在或超过解析限制。');
  const relsBytes=await zipEntry(file.bytes,directory,'word/_rels/document.xml.rels',1024*1024);
  let document,relationshipsXml='';
  try {
    document=new TextDecoder('utf-8',{fatal:true}).decode(documentBytes);
    if (relsBytes instanceof Uint8Array) relationshipsXml=new TextDecoder('utf-8',{fatal:true}).decode(relsBytes);
  } catch { attachmentFail('DOCX XML 编码无效。'); }
  const relationships=new Map();
  for (const match of relationshipsXml.matchAll(/<Relationship\b[^>]*\/?>/g)) {
    const attributes=xmlAttributes(match[0]);
    if (!attributes.Id || !/\/image$/i.test(attributes.Type??'')) continue;
    relationships.set(attributes.Id,{
      path:attributes.TargetMode==='External'?null:docxMediaPath(attributes.Target),
      external:attributes.TargetMode==='External',
    });
  }
  const occurrences=docxImageOccurrences(document);
  const selected=occurrences.slice(offset,offset+limit);
  const items=[],images=[];
  const mediaCache=new Map();
  let totalImageBytes=0;
  for (const occurrence of selected) {
    const relationship=relationships.get(occurrence.relationship_id);
    let status='ok',filename=null,mimeType=null,bytes=null;
    if (!relationship) status='missing_relationship';
    else if (relationship.external || !relationship.path) status='external_or_outside_media';
    else {
      filename=relationship.path.split('/').at(-1);
      const entry=directory.entries.get(relationship.path);
      if (!entry) status='missing_media';
      else if (entry.expanded>2*1024*1024) status='image_too_large';
      else if (totalImageBytes+entry.expanded>3*1024*1024) status='response_size_limit';
      else {
        bytes=mediaCache.get(relationship.path);
        if (!bytes) {
          bytes=await zipEntry(file.bytes,directory,relationship.path,2*1024*1024);
          if (!(bytes instanceof Uint8Array)) status='image_too_large';
          else mediaCache.set(relationship.path,bytes);
        }
        if (bytes instanceof Uint8Array) {
          mimeType=imageMimeType(bytes);
          if (!mimeType) status='unsupported_image_format';
          else {
            totalImageBytes+=bytes.length;
            images.push({...occurrence,filename,mimeType,bytes});
          }
        }
      }
    }
    items.push({...occurrence,filename,mimeType,status});
  }
  return {
    name:file.name,format:'docx',unit:'image',total:occurrences.length,offset,
    items,next_offset:offset+limit<occurrences.length?offset+limit:null,
    status:occurrences.length?'ok':'no_images',images,
  };
}
export async function parseAttachment(file, offset, limit) {
  if (file.format==='docx') {
    const xml = await documentXml(file.bytes);
    const paragraphs = [];
    const open = [];
    // Assign each text run to its innermost paragraph and preserve start order.
    const tokens = /<w:p(?=[\s>])(?:[^>"']|"[^"]*"|'[^']*')*>|<\/w:p\s*>|<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr)\b[^>]*\/>/g;
    for (const token of xml.replace(/<!--[\s\S]*?-->/g,'').matchAll(tokens)) {
      if (token[0].startsWith('</w:p')) {
        if (!open.length) attachmentFail('DOCX 段落结构无效。');
        open.pop();
      } else if (token[0].startsWith('<w:p')) {
        if (token[0].endsWith('/>')) continue;
        const paragraph = [];
        paragraphs.push(paragraph);
        open.push(paragraph);
      } else if (open.length) {
        open.at(-1).push(token[1]!==undefined?decode(token[1]):token[2]==='tab'?'\t':'\n');
      }
    }
    if (open.length) attachmentFail('DOCX 段落结构无效。');
    const items = paragraphs.map(paragraph=>paragraph.join('').trim()).filter(Boolean);
    return {name:file.name,format:'docx',unit:'paragraph',total:items.length,offset,
      items:items.slice(offset,offset+limit).map((text,i)=>({number:offset+i+1,text:text.slice(0,12000),truncated:text.length>12000})),
      next_offset:offset+limit<items.length?offset+limit:null,status:items.length?'ok':'no_text'};
  }
  if (['txt','csv','py'].includes(file.format)) {
    const [first,second] = file.bytes;
    const encoding = first===0xff && second===0xfe ? 'utf-16le' : first===0xfe && second===0xff ? 'utf-16be' : 'utf-8';
    let value;
    try { value=new TextDecoder(encoding,{fatal:true}).decode(file.bytes); }
    catch { try { value=new TextDecoder('gb18030',{fatal:true}).decode(file.bytes); }
      catch { attachmentFail('无法识别附件的文本编码。'); } }
    if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(value)) attachmentFail('附件未返回可识别的文本内容。');
    const lines = value.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n');
    const items = lines.slice(offset,offset+limit).map((text,index)=>({number:offset+index+1,text:text.slice(0,12000),truncated:text.length>12000}));
    return {name:file.name,format:file.format,unit:'line',total:lines.length,offset,items,
      next_offset:offset+limit<lines.length?offset+limit:null,status:value.trim()?'ok':'no_text'};
  }
  if (file.format!=='pdf') attachmentFail('当前仅解析 DOCX、含文本层的 PDF 及 TXT、CSV、PY。');
  let document;
  try {
    document = await getDocumentProxy(file.bytes,{isEvalSupported:false,disableFontFace:true,
      useSystemFonts:false,stopAtErrors:true});
    const items=[];
    for (let i=offset+1;i<=Math.min(offset+limit,document.numPages);i++) {
      const page=await document.getPage(i);
      try {
        const content=await page.getTextContent();
        const text=content.items.map(part => 'str' in part ? part.str+(part.hasEOL?'\n':' ') : '').join('').trim();
        items.push({number:i,text:text.slice(0,12000),truncated:text.length>12000});
      } finally { page.cleanup(); }
    }
    return {name:file.name,format:'pdf',unit:'page',total:document.numPages,offset,items,
      next_offset:offset+limit<document.numPages?offset+limit:null,status:items.some(item=>item.text)?'ok':'no_text'};
  } catch { attachmentFail('PDF 无法解析，可能已加密、损坏或使用了当前不支持的字体。'); }
  finally { await document?.loadingTask.destroy(); }
}
