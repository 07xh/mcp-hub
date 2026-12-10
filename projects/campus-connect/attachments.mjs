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
async function documentXml(data) {
  const view = new DataView(data.buffer,data.byteOffset,data.byteLength);
  let trailer = data.length-22;
  const min = Math.max(0,data.length-65557);
  while (trailer>=min && !(view.getUint32(trailer,true)===0x06054b50 &&
      view.getUint16(trailer+20,true)===data.length-trailer-22)) trailer--;
  if (trailer<min || view.getUint16(trailer+4,true) || view.getUint16(trailer+6,true)) attachmentFail('DOCX 压缩目录无效。');
  const count = view.getUint16(trailer+10,true);
  let at = view.getUint32(trailer+16,true);
  for (let i=0;i<count;i++) {
    if (at+46>trailer || view.getUint32(at,true)!==0x02014b50) break;
    const nameLength=view.getUint16(at+28,true), extra=view.getUint16(at+30,true), comment=view.getUint16(at+32,true);
    if (at+46+nameLength+extra+comment>trailer) break;
    const name = new TextDecoder().decode(data.subarray(at+46,at+46+nameLength));
    if (name==='word/document.xml') {
      const method=view.getUint16(at+10,true), flags=view.getUint16(at+8,true);
      const packed=view.getUint32(at+20,true), expanded=view.getUint32(at+24,true), local=view.getUint32(at+42,true);
      if ((flags&1) || expanded>4*1024*1024 || local+30>at || view.getUint32(local,true)!==0x04034b50) break;
      const start=local+30+view.getUint16(local+26,true)+view.getUint16(local+28,true);
      if (start+packed>at || ![0,8].includes(method)) break;
      const input=data.subarray(start,start+packed);
      if (!method && packed===expanded) return new TextDecoder().decode(input);
      if (method===8) {
        const stream = new Blob([input]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        const reader=stream.getReader(), decoder=new TextDecoder();
        let result='', size=0;
        try {
          for (;;) {
            const {done,value}=await reader.read();
            if (done) break;
            size+=value.length;
            if (size>expanded) { await reader.cancel(); attachmentFail('DOCX 解压超过声明大小。'); }
            result+=decoder.decode(value,{stream:true});
          }
          if (size===expanded) return result+decoder.decode();
        } finally { reader.releaseLock(); }
      }
      break;
    }
    at+=46+nameLength+extra+comment;
  }
  attachmentFail('DOCX 正文不存在，或文件损坏、加密或超出解析限制。');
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
