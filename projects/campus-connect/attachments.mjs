import {homeworkTree, homeworkNodes, homeworkText, renderedHomeworkHeading} from './homework.mjs';
import {decode, CampusError} from './shared.mjs';
import {getDocumentProxy} from 'unpdf';
import {CampusPdfAssets} from './pdf-assets.mjs';
import {createOfficeZip, parsePptx, parseXlsx, decodeXml, decodeOfficeXml, xmlAttributes} from './office.mjs';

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
  return [...found.values()];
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
  const zipMagic = magic.startsWith('PK\x03\x04');
  if (['docx','xlsx','pptx'].includes(expected) && !zipMagic) attachmentFail('学习通返回的 Office 文件与附件格式不符。');
  const pngMagic = bytes.length >= 8 && bytes[0]===0x89 && bytes[1]===0x50 && bytes[2]===0x4e && bytes[3]===0x47 &&
    bytes[4]===0x0d && bytes[5]===0x0a && bytes[6]===0x1a && bytes[7]===0x0a;
  const jpegMagic = bytes.length >= 3 && bytes[0]===0xff && bytes[1]===0xd8 && bytes[2]===0xff;
  const format = magic.startsWith('%PDF-') ? 'pdf' : zipMagic && ['docx','xlsx','pptx'].includes(extension) ? extension :
    pngMagic ? 'png' : jpegMagic ? 'jpeg' : ['txt','csv','py'].includes(extension) ? extension : null;
  return {bytes,name,format};
}
function decodeAttachmentName(value) {
  try { return decodeURIComponent(value); } catch { return value; }
}
async function documentXml(data) {
  try {
    const zip = createOfficeZip(data);
    const document = await zip.read('word/document.xml');
    if (!document) attachmentFail('DOCX 正文不存在，或文件损坏、加密或超出解析限制。');
    return decodeOfficeXml(document);
  } catch (error) {
    if (error instanceof CampusError) throw error;
    attachmentFail(error instanceof Error ? error.message : 'DOCX 压缩包无效。');
  }
}
const maxDocxImageBytes = 20 * 1024;
const maxDocxImagePayloadBytes = 36 * 1024;

function safeWordMediaTarget(target) {
  if (typeof target !== 'string' || !target || target.length > 512) return null;
  let decoded;
  try { decoded = decodeURIComponent(target); } catch { return null; }
  if (/[?#\\\0:]/.test(decoded)) return null;
  const raw = decoded.startsWith('/') ? decoded.slice(1) : 'word/' + decoded;
  const parts = [];
  for (const part of raw.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(part);
  }
  const path = parts.join('/');
  return path.startsWith('word/media/') && path.length <= 512 ? path : null;
}

function embeddedImageMime(bytes) {
  if (!bytes || bytes.length < 8) return null;
  if (bytes[0]===0x89 && bytes[1]===0x50 && bytes[2]===0x4e && bytes[3]===0x47 &&
      bytes[4]===0x0d && bytes[5]===0x0a && bytes[6]===0x1a && bytes[7]===0x0a) return 'image/png';
  if (bytes[0]===0xff && bytes[1]===0xd8 && bytes[2]===0xff) return 'image/jpeg';
  if (bytes.length>=6 && (String.fromCharCode(...bytes.subarray(0,6))==='GIF87a' ||
      String.fromCharCode(...bytes.subarray(0,6))==='GIF89a')) return 'image/gif';
  if (bytes.length>=12 && String.fromCharCode(...bytes.subarray(0,4))==='RIFF' &&
      String.fromCharCode(...bytes.subarray(8,12))==='WEBP') return 'image/webp';
  return null;
}

function bytesToBase64(bytes) {
  let binary = '';
  for (let offset=0;offset<bytes.length;offset+=0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset,offset+0x8000));
  }
  return btoa(binary);
}

function docxImageLocation(xml, at, blocks) {
  const prefix = xml.slice(0,at);
  const rowOpen = [...prefix.matchAll(/<w:tr(?=[\s>])(?:[^>"']|"[^"]*"|'[^']*')*>/g)].at(-1);
  const rowClose = [...prefix.matchAll(/<\/w:tr\s*>/g)].at(-1)?.index ?? -1;
  let position;
  let kind;
  if (rowOpen && rowOpen.index > rowClose) {
    position = rowOpen.index;
    kind = 'table_row';
  } else {
    const paragraphOpen = [...prefix.matchAll(/<w:p(?=[\s>])(?:[^>"']|"[^"]*"|'[^']*')*>/g)].at(-1);
    const paragraphClose = [...prefix.matchAll(/<\/w:p\s*>/g)].at(-1)?.index ?? -1;
    if (!paragraphOpen || paragraphOpen.index <= paragraphClose) return null;
    position = paragraphOpen.index;
    kind = 'paragraph';
  }
  const blockIndex = blocks.findIndex(block => block.position === position);
  if (blockIndex < 0) return null;
  const block = blocks[blockIndex];
  if (kind === 'table_row') {
    return {block_number:blockIndex+1,block_kind:kind,table:block.table,row:block.row};
  }
  const paragraphNumber = blocks.slice(0,blockIndex+1).filter(item => item.kind !== 'table_row').length;
  return {block_number:blockIndex+1,block_kind:kind,paragraph_number:paragraphNumber};
}

async function extractDocxImages(data, xml, blocks, offset, limit, includeData) {
  const zip = createOfficeZip(data);
  const relationshipBytes = await zip.read('word/_rels/document.xml.rels');
  const empty = {total:0,offset,limit,items:[],next_offset:null};
  if (!relationshipBytes) return {metadata:empty,blocks:[],blockImageNumbers:{}};
  const relationshipXml = decodeOfficeXml(relationshipBytes).replace(/<!--[\s\S]*?-->/g,'');
  const byId = new Map();
  for (const match of relationshipXml.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const attrs = xmlAttributes(match[1]);
    if (!attrs.Id || String(attrs.TargetMode ?? '').toLowerCase() === 'external' || !String(attrs.Type ?? '').endsWith('/image')) continue;
    const path = safeWordMediaTarget(attrs.Target);
    if (path && zip.has(path)) byId.set(attrs.Id,path);
  }
  const refs = [];
  const byPath = new Map();
  let occurrences=0,associationTruncated=false;
  const documentWithoutComments = xml.replace(/<!--[\s\S]*?-->/g,'');
  for (const match of documentWithoutComments.matchAll(/<(?:a:blip|v:imagedata)\b([^>]*)\/?>/g)) {
    const attrs = xmlAttributes(match[1]);
    const path = byId.get(attrs['r:embed'] || attrs['r:id']);
    if (!path) continue;
    if(++occurrences>192){associationTruncated=true;break;}
    let ref = byPath.get(path);
    if (!ref) {
      ref = {path,locations:[]};
      byPath.set(path,ref);
      refs.push(ref);
    }
    if(ref.locations.length>=32){associationTruncated=true;continue;}
    const location = docxImageLocation(documentWithoutComments,match.index,blocks);
    if (location && !ref.locations.some(item => JSON.stringify(item) === JSON.stringify(location))) {
      ref.locations.push(location);
    }
  }
  const blockImageNumbers = Object.create(null);
  refs.forEach((ref,index) => {
    for (const location of ref.locations) {
      const numbers = blockImageNumbers[location.block_number] ?? [];
      if (!numbers.includes(index+1)) numbers.push(index+1);
      blockImageNumbers[location.block_number] = numbers;
    }
  });
  const selected = refs.slice(offset,offset+limit);
  const items = [];
  const imageBlocks = [];
  let payloadBytes = 0;
  for (let index=0;index<selected.length;index++) {
    const ref = selected[index];
    const path = ref.path;
    let bytes = null;
    try { bytes = await zip.read(path); } catch {}
    const mime = embeddedImageMime(bytes);
    const size = bytes?.length ?? 0;
    const item = {
      number:offset+index+1,
      name:path.slice(path.lastIndexOf('/')+1),
      mime_type:mime,
      size_bytes:size,
      available:Boolean(mime && size>0 && size<=maxDocxImageBytes),
      locations:ref.locations,
      association_status:ref.locations.length?'mapped':'unmapped',
    };
    if (!bytes) item.omitted_reason='image_unreadable';
    else if (!mime) item.omitted_reason='unsupported_image_format';
    else if (size>maxDocxImageBytes) item.omitted_reason='image_too_large';
    else if (includeData && payloadBytes+size>maxDocxImagePayloadBytes) item.omitted_reason='response_budget';
    else if (includeData) {
      imageBlocks.push({type:'image',data:bytesToBase64(bytes),mimeType:mime});
      payloadBytes+=size;
      item.included=true;
    }
    items.push(item);
  }
  return {
    metadata:{total:refs.length,offset,limit,items,truncated:associationTruncated,next_offset:offset+limit<refs.length?offset+limit:null},
    blocks:imageBlocks,
    blockImageNumbers,
  };
}
function wordText(xml) {
  const tokens = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr)\b[^>]*\/>/g;
  return [...String(xml).matchAll(tokens)].map(token => token[1]!==undefined ? decodeXml(token[1]) : token[2]==='tab'?'\t':'\n').join('').trim();
}
function docxBlocks(xml) {
  xml=xml.replace(/<!--[\s\S]*?-->/g,'');
  const blocks = [];
  const tableRanges = [];
  let tableNumber=0;
  for (const table of xml.matchAll(/<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl\s*>/g)) {
    tableNumber++;
    let rowNumber=0;
    for (const row of table[0].matchAll(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr\s*>/g)) {
      rowNumber++;
      const cells = [...row[1].matchAll(/<w:tc\b[^>]*>([\s\S]*?)<\/w:tc\s*>/g)]
        .map(cell => [...cell[1].matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p\s*>/g)]
          .map(paragraph=>wordText(paragraph[1])).filter(Boolean).join('\n') || wordText(cell[1]));
      const hasImage=/<(?:a:blip|v:imagedata)\b/.test(row[0]);
      if (cells.some(Boolean) || hasImage) {
        let remaining=8000;
        const safeCells=cells.slice(0,200).map(cell=>{
          const shortened=cell.slice(0,Math.min(3000,remaining));remaining-=shortened.length;return shortened;
        });
        const text=safeCells.join(',');
        blocks.push({position:table.index+row.index,text:text.slice(0,12000),truncated:text.length>12000||cells.length>200||safeCells.some((cell,i)=>cell.length<cells[i].length)||cells.some(cell=>cell.length>3000),
          kind:'table_row',table:tableNumber,row:rowNumber,cells:safeCells});
        if (blocks.length>20000) attachmentFail('DOCX 内容块超过 20000 项解析上限。');
      }
    }
    tableRanges.push([table.index,table.index+table[0].length]);
  }
  const open = [];
  const tokens = /<w:p(?=[\s>])(?:[^>"']|"[^"]*"|'[^']*')*>|<\/w:p\s*>|<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr)\b[^>]*\/>/g;
  for (const token of xml.matchAll(tokens)) {
    if (tableRanges.some(([start,end])=>token.index>=start && token.index<end)) continue;
    if (token[0].startsWith('</w:p')) {
      if (!open.length) attachmentFail('DOCX 段落结构无效。');
      const paragraph = open.pop();
      const text = paragraph.parts.join('').trim();
      const hasImage=/<(?:a:blip|v:imagedata)\b/.test(xml.slice(paragraph.position,token.index));
      if (text || hasImage) {
        blocks.push({position:paragraph.position,text,...(!text?{kind:'image_anchor'}:{})});
        if (blocks.length>20000) attachmentFail('DOCX 内容块超过 20000 项解析上限。');
      }
    } else if (token[0].startsWith('<w:p')) {
      if (token[0].endsWith('/>')) continue;
      open.push({position:token.index,parts:[]});
    } else if (open.length) {
      open.at(-1).parts.push(token[1]!==undefined?decodeXml(token[1]):token[2]==='tab'?'\t':'\n');
    }
  }
  if (open.length) attachmentFail('DOCX 段落结构无效。');
  return blocks.sort((a,b)=>a.position-b.position);
}
function parseCsvRows(value) {
  const rows=[]; let row=[], cell='', quoted=false;
  for (let i=0;i<value.length;i++) {
    const ch=value[i];
    if (quoted) {
      if (ch==='"' && value[i+1]==='"') { cell+='"'; i++; }
      else if (ch==='"') quoted=false;
      else cell+=ch;
    } else if (ch==='"' && cell==='') quoted=true;
    else if (ch===',') { row.push(cell); cell=''; }
    else if (ch==='\n' || ch==='\r') {
      if (ch==='\r' && value[i+1]==='\n') i++;
      row.push(cell); cell='';
      if (row.some(item=>item!=='')) rows.push(row);
      row=[];
      if (rows.length>20000) attachmentFail('CSV 记录数超过 20000 条解析上限。');
    } else cell+=ch;
  }
  if (quoted) attachmentFail('CSV 引号未闭合，文件格式无效。');
  row.push(cell);
  if (row.some(item=>item!=='')) rows.push(row);
  if (rows.length>20000) attachmentFail('CSV 记录数超过 20000 条解析上限。');
  return rows;
}
export async function parseAttachment(file, offset, limit, options = {}) {
  if (file.format==='docx') {
    const xml = await documentXml(file.bytes);
    const blocks = docxBlocks(xml);
    const imageOffset = Number.isSafeInteger(options.imageOffset) ? Math.max(0,options.imageOffset) : 0;
    const imageLimit = Number.isSafeInteger(options.imageLimit) ? Math.min(3,Math.max(1,options.imageLimit)) : 3;
    const extracted = await extractDocxImages(file.bytes,xml,blocks,imageOffset,imageLimit,options.includeImages===true);
    const items=blocks.slice(offset,offset+limit).map((block,index)=>{
      const number=offset+index+1;
      const imageNumbers=extracted.blockImageNumbers[number];
      return {number,text:block.text.slice(0,12000),truncated:block.truncated ?? block.text.length>12000,
        ...(block.kind?{kind:block.kind}:{}),...(block.table?{table:block.table}:{}),...(block.row?{row:block.row}:{}),
        ...(block.cells?{cells:block.cells}:{}),...(imageNumbers?.length?{image_numbers:imageNumbers}:{})};
    });
    return {name:file.name,format:'docx',unit:blocks.some(block=>block.kind==='table_row')?'block':'paragraph',total:blocks.length,offset,
      items,next_offset:offset+limit<blocks.length?offset+limit:null,status:blocks.length?'ok':'no_text',
      embedded_images:extracted.metadata,...(extracted.blocks.length?{_mcp_images:extracted.blocks}:{})};
  }
  if (file.format==='xlsx') {
    try { return {...await parseXlsx(file.bytes,offset,limit),name:file.name}; }
    catch (error) { attachmentFail(error instanceof Error?error.message:'XLSX 无法解析。'); }
  }
  if (file.format==='pptx') {
    try { return {...await parsePptx(file.bytes,offset,limit),name:file.name}; }
    catch (error) { attachmentFail(error instanceof Error?error.message:'PPTX 无法解析。'); }
  }
  if (['png','jpeg'].includes(file.format)) {
    return {name:file.name,format:file.format,unit:'image',total:1,offset,items:[],next_offset:null,status:'ocr_required',ocr_required:true};
  }
  if (['txt','csv','py'].includes(file.format)) {
    const [first,second] = file.bytes;
    const encoding = first===0xff && second===0xfe ? 'utf-16le' : first===0xfe && second===0xff ? 'utf-16be' : 'utf-8';
    let value;
    try { value=new TextDecoder(encoding,{fatal:true}).decode(file.bytes); }
    catch { try { value=new TextDecoder('gb18030',{fatal:true}).decode(file.bytes); }
      catch { attachmentFail('无法识别附件的文本编码。'); } }
    if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(value)) attachmentFail('附件未返回可识别的文本内容。');
    if (file.format==='csv') {
      const rows=parseCsvRows(value);
      const items=rows.slice(offset,offset+limit).map((cells,index)=>{
        let remaining=8000;
        const safeCells=cells.slice(0,200).map(cell=>{
          const shortened=cell.slice(0,Math.min(3000,remaining));remaining-=shortened.length;return shortened;
        });
        const text=safeCells.map(cell=>/[\",\r\n]/.test(cell)?`\"${cell.replace(/\"/g,'\"\"')}\"`:cell).join(',');
        return {number:offset+index+1,cells:safeCells,text:text.slice(0,12000),truncated:text.length>12000||cells.length>200||safeCells.some((cell,i)=>cell.length<cells[i].length)};
      });
      return {name:file.name,format:'csv',unit:'record',total:rows.length,offset,items,
        next_offset:offset+limit<rows.length?offset+limit:null,status:rows.length?'ok':'no_text'};
    }
    const lines = value.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n');
    const items = lines.slice(offset,offset+limit).map((text,index)=>({number:offset+index+1,text:text.slice(0,12000),truncated:text.length>12000}));
    return {name:file.name,format:file.format,unit:'line',total:lines.length,offset,items,
      next_offset:offset+limit<lines.length&&offset+limit<=20000?offset+limit:null,capped:lines.length>20001,status:value.trim()?'ok':'no_text'};
  }
  if (file.format!=='pdf') attachmentFail('当前仅解析 DOCX、PDF、XLSX、PPTX、TXT、CSV、PY；图片和扫描版 PDF 仅标记为需要外部 OCR，MCP 不调用模型。');
  let document;
  try {
    document = await getDocumentProxy(file.bytes,{isEvalSupported:false,disableFontFace:true,
      stopAtErrors:true,maxImageSize:16_777_216,isOffscreenCanvasSupported:false,isImageDecoderSupported:false,
      cMapUrl:undefined,standardFontDataUrl:undefined,wasmUrl:undefined,cMapPacked:true,useWorkerFetch:false,BinaryDataFactory:CampusPdfAssets});
    const items=[];
    for (let i=offset+1;i<=Math.min(offset+limit,document.numPages);i++) {
      const page=await document.getPage(i);
      let text='';
      try {
        const content=await page.getTextContent();
        text=content.items.map(part => 'str' in part ? part.str+(part.hasEOL?'\n':' ') : '').join('').trim();
      } finally { page.cleanup(); }
      const needsOcr=!text;
      items.push({number:i,text:text.slice(0,12000),truncated:text.length>12000,
        status:needsOcr?'ocr_required':'ok',...(needsOcr?{ocr_required:true}:{})});
    }
    const ocrRequiredPages=items.filter(item=>item.ocr_required).map(item=>item.number);
    const status=ocrRequiredPages.length===items.length && items.length ? 'ocr_required' :
      ocrRequiredPages.length ? 'partial_ocr_required' : items.some(item=>item.text)?'ok':offset>=document.numPages?'offset_out_of_range':'no_text';
    return {name:file.name,format:'pdf',unit:'page',total:document.numPages,offset,items,
      next_offset:offset+limit<document.numPages&&offset+limit<=20000?offset+limit:null,capped:document.numPages>20001,status,
      ...(ocrRequiredPages.length?{ocr_required_pages:ocrRequiredPages}:{})};
  } catch { attachmentFail('PDF 无法解析，可能已加密、损坏或使用了当前不支持的字体。'); }
  finally { await document?.loadingTask.destroy(); }
}

