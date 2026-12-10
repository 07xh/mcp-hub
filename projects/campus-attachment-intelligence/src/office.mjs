const maxEntries = 2048;
const maxEntryBytes = 16 * 1024 * 1024;
const maxExpandedBytes = 32 * 1024 * 1024;
const textDecoder = new TextDecoder();

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function zipFail(message) { throw new Error(message); }

export function createOfficeZip(data) {
  if (!(data instanceof Uint8Array) || data.length < 22) zipFail('Office 文档压缩包无效。');
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const min = Math.max(0, data.length - 65557);
  let end = -1;
  for (let at = data.length - 22; at >= min; at--) {
    if (view.getUint32(at, true) === 0x06054b50 && at + 22 + view.getUint16(at + 20, true) === data.length) {
      end = at;
      break;
    }
  }
  if (end < 0) zipFail('Office 文档压缩目录无效。');
  const disk = view.getUint16(end + 4, true);
  const centralDisk = view.getUint16(end + 6, true);
  const diskCount = view.getUint16(end + 8, true);
  const count = view.getUint16(end + 10, true);
  const centralSize = view.getUint32(end + 12, true);
  const centralOffset = view.getUint32(end + 16, true);
  if (disk || centralDisk || diskCount !== count || count === 0xffff || centralSize === 0xffffffff ||
      centralOffset === 0xffffffff || count > maxEntries || centralOffset + centralSize > end) {
    zipFail('Office 文档使用了不支持的压缩目录格式。');
  }
  const entries = new Map();
  let at = centralOffset;
  let expandedTotal = 0;
  for (let index = 0; index < count; index++) {
    if (at + 46 > end || view.getUint32(at, true) !== 0x02014b50) zipFail('Office 文档压缩目录损坏。');
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const checksum = view.getUint32(at + 16, true);
    const packedSize = view.getUint32(at + 20, true);
    const expandedSize = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const diskStart = view.getUint16(at + 34, true);
    const localOffset = view.getUint32(at + 42, true);
    const next = at + 46 + nameLength + extraLength + commentLength;
    if (next > end || diskStart || packedSize === 0xffffffff || expandedSize === 0xffffffff || localOffset === 0xffffffff ||
        (flags & 0x41) || ![0, 8].includes(method) || expandedSize > maxEntryBytes ||
        packedSize > data.length || expandedTotal + expandedSize > maxExpandedBytes ||
        (packedSize > 0 && expandedSize / packedSize > 1000)) {
      zipFail('Office 文档包含不支持、加密或超出安全限制的文件项。');
    }
    const nameBytes = data.subarray(at + 46, at + 46 + nameLength);
    const name = textDecoder.decode(nameBytes);
    if (!name || name.includes('\\') || name.startsWith('/') || name.includes('\0') ||
        name.split('/').some(part => part === '..')) zipFail('Office 文档包含非法文件路径。');
    if (entries.has(name)) zipFail('Office 文档包含重复文件项。');
    entries.set(name, {name, flags, method, checksum, packedSize, expandedSize, localOffset});
    expandedTotal += expandedSize;
    at = next;
  }
  if (at !== centralOffset + centralSize) zipFail('Office 文档压缩目录长度不匹配。');

  return {
    names: [...entries.keys()],
    has(name) { return entries.has(name); },
    async read(name) {
      const entry = entries.get(name);
      if (!entry) return null;
      const local = entry.localOffset;
      if (local + 30 > centralOffset || view.getUint32(local, true) !== 0x04034b50) zipFail('Office 文档本地文件头无效。');
      const localFlags = view.getUint16(local + 6, true);
      const localMethod = view.getUint16(local + 8, true);
      const localNameLength = view.getUint16(local + 26, true);
      const localExtraLength = view.getUint16(local + 28, true);
      const start = local + 30 + localNameLength + localExtraLength;
      const finish = start + entry.packedSize;
      const localName = textDecoder.decode(data.subarray(local + 30, local + 30 + localNameLength));
      if (localFlags !== entry.flags || localMethod !== entry.method || localName !== name ||
          start > centralOffset || finish > centralOffset) zipFail('Office 文档本地文件头与目录不一致。');
      const packed = data.subarray(start, finish);
      let output;
      if (entry.method === 0) {
        if (entry.packedSize !== entry.expandedSize) zipFail('Office 文档存储项长度不一致。');
        output = packed.slice();
      } else {
        try {
          const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
          const reader = stream.getReader();
          const chunks = [];
          let size = 0;
          try {
            for (;;) {
              const {done, value} = await reader.read();
              if (done) break;
              size += value.byteLength;
              if (size > entry.expandedSize || size > maxEntryBytes) {
                await reader.cancel();
                zipFail('Office 文档解压结果超过声明大小。');
              }
              chunks.push(value);
            }
          } finally { reader.releaseLock(); }
          if (size !== entry.expandedSize) zipFail('Office 文档解压长度不匹配。');
          output = new Uint8Array(size);
          let cursor = 0;
          for (const chunk of chunks) { output.set(chunk, cursor); cursor += chunk.length; }
        } catch (error) {
          if (error instanceof Error && /超过声明大小|长度不匹配/.test(error.message)) throw error;
          zipFail('Office 文档解压失败。');
        }
      }
      if (crc32(output) !== entry.checksum) zipFail('Office 文档文件校验失败。');
      return output;
    },
  };
}

export function decodeOfficeXml(bytes) {
  const xml=textDecoder.decode(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('Office XML 包含不允许的文档声明。');
  return xml;
}
export function decodeXml(value) {
  return String(value ?? '').replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (whole, code) => {
    if (code === 'amp') return '&';
    if (code === 'lt') return '<';
    if (code === 'gt') return '>';
    if (code === 'quot') return '"';
    if (code === 'apos') return "'";
    const point = /^#x/i.test(code) ? Number.parseInt(code.slice(2), 16) : Number(code.slice(1));
    return Number.isInteger(point) && point >= 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff)
      ? String.fromCodePoint(point) : whole;
  });
}
export function xmlAttributes(source) {
  const attrs = Object.create(null);
  for (const match of String(source ?? '').matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    attrs[match[1]] = decodeXml(match[2] ?? match[3] ?? '');
  }
  return attrs;
}
export function xmlTagText(xml, tag) {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}\\s*>`, 'g');
  return [...String(xml).matchAll(pattern)].map(match => decodeXml(match[1].replace(/<[^>]*>/g, ''))).join('');
}

function normalizeWorkbookTarget(target) {
  if (typeof target !== 'string' || !target.trim()) return null;
  const parts = (target.startsWith('/') ? target.slice(1) : `xl/${target}`).split('/');
  const normalized = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!normalized.length) return null;
      normalized.pop();
    } else normalized.push(part);
  }
  const path = normalized.join('/');
  return path.startsWith('xl/') && !path.includes('\\') ? path : null;
}
function parseRelationships(xml) {
  const map = new Map();
  for (const match of String(xml).matchAll(/<Relationship\b([^>]*)\/?\s*>/g)) {
    const attrs = xmlAttributes(match[1]);
    if (attrs.Id && attrs.Target && attrs.TargetMode !== 'External') map.set(attrs.Id, normalizeWorkbookTarget(attrs.Target));
  }
  return map;
}
function extractTextRuns(xml, tag = 'a:t') {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}\\s*>`, 'g');
  return [...String(xml).matchAll(pattern)].map(match => decodeXml(match[1])).join('');
}

export async function parseXlsx(data, offset = 0, limit = 20) {
  const zip = createOfficeZip(data);
  if (!zip.has('xl/workbook.xml') || !zip.has('[Content_Types].xml')) throw new Error('XLSX 工作簿结构无效。');
  const workbook = decodeOfficeXml(await zip.read('xl/workbook.xml'));
  const relBytes=await zip.read('xl/_rels/workbook.xml.rels');
  const rels = parseRelationships(relBytes?decodeOfficeXml(relBytes):'');
  const sheets = [];
  for (const match of workbook.matchAll(/<sheet\b([^>]*)\/?\s*>/g)) {
    const attrs = xmlAttributes(match[1]);
    const target = rels.get(attrs['r:id']);
    if (attrs.name && target && /^xl\/worksheets\/[^/]+\.xml$/i.test(target)) sheets.push({name: attrs.name, path: target});
  }
  if (!sheets.length) {
    for (const name of zip.names.filter(name => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name)).sort((a,b) =>
      Number(a.match(/sheet(\d+)/i)[1]) - Number(b.match(/sheet(\d+)/i)[1]))) sheets.push({name: name.split('/').at(-1).replace(/\.xml$/i,''),path:name});
  }
  if (!sheets.length) throw new Error('XLSX 中没有可读取的工作表。');
  const shared = [];
  if (zip.has('xl/sharedStrings.xml')) {
    const xml = decodeOfficeXml(await zip.read('xl/sharedStrings.xml'));
    for (const match of xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) shared.push(extractTextRuns(match[1], 't'));
  }
  const rows = [];
  for (const sheet of sheets.slice(0, 40)) {
    const bytes = await zip.read(sheet.path);
    if (!bytes) continue;
    const xml = decodeOfficeXml(bytes);
    for (const rowMatch of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
      const rowAttrs = xmlAttributes(rowMatch[1]);
      const cells = [];
      for (const cellMatch of rowMatch[2].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>|<c\b([^>]*)\/>/g)) {
        const attrs = xmlAttributes(cellMatch[1] ?? cellMatch[3]);
        const body = cellMatch[2] ?? '';
        const value = xmlTagText(body, 'v') || (attrs.t === 'inlineStr' ? extractTextRuns(body,'t') : '');
        const formula = xmlTagText(body, 'f');
        let display = value;
        if (attrs.t === 's' && value !== '') display = shared[Number(value)] ?? value;
        else if (attrs.t === 'b') display = value === '1' ? 'TRUE' : value === '0' ? 'FALSE' : value;
        else if (attrs.t === 'e') display = `错误:${value}`;
        if (display !== '' || formula) {
          const cell = {ref: attrs.r ?? '', value: String(display).slice(0, 3000)};
          if (formula) cell.formula = `=${formula}`.slice(0, 3000);
          cells.push(cell);
        }
      }
      if (!cells.length) continue;
      const rowNumber = Number(rowAttrs.r) || Number(cells[0].ref.match(/\d+$/)?.[0]) || rows.length + 1;
      const text = cells.map(cell => `${cell.ref ? `${cell.ref}=` : ''}${cell.value}${cell.formula ? ` (${cell.formula})` : ''}`).join(' | ');
      rows.push({sheet:sheet.name,row:rowNumber,cells,text:text.slice(0,12000),truncated:text.length>12000});
      if (rows.length > 20000) throw new Error('XLSX 工作表行数超过 20000 行解析上限。');
    }
  }
  return {format:'xlsx',unit:'row',total:rows.length,offset,
    items:rows.slice(offset,offset+limit).map((item,index)=>({number:offset+index+1,...item})),
    next_offset:offset+limit<rows.length?offset+limit:null,status:rows.length?'ok':'no_text'};
}

export async function parsePptx(data, offset = 0, limit = 20) {
  const zip = createOfficeZip(data);
  if (!zip.has('[Content_Types].xml')) throw new Error('PPTX 文件结构无效。');
  const slides = zip.names.map(name => ({name,match:name.match(/^ppt\/slides\/slide(\d+)\.xml$/i)}))
    .filter(item => item.match).sort((a,b)=>Number(a.match[1])-Number(b.match[1])).slice(0,500);
  if (!slides.length) throw new Error('PPTX 中没有可读取的幻灯片。');
  const items = [];
  for (const slide of slides) {
    const xml = decodeOfficeXml(await zip.read(slide.name));
    const tableRanges = [...xml.matchAll(/<a:tbl\b[^>]*>[\s\S]*?<\/a:tbl>/g)]
      .map(match => [match.index,match.index+match[0].length]);
    const paragraphs = [...xml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)]
      .filter(match=>!tableRanges.some(([start,end])=>match.index>=start && match.index<end))
      .map(match => extractTextRuns(match[1], 'a:t').trim()).filter(Boolean);
    const tables = [];
    for (const table of xml.matchAll(/<a:tbl\b[^>]*>([\s\S]*?)<\/a:tbl>/g)) {
      const lines = [];
      for (const row of table[1].matchAll(/<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/g)) {
        const cells = [...row[1].matchAll(/<a:tc\b[^>]*>([\s\S]*?)<\/a:tc>/g)]
          .map(cell => extractTextRuns(cell[1], 'a:t').trim());
        if (cells.some(Boolean)) lines.push(cells.join(' | '));
      }
      if (lines.length) tables.push(lines.join('\n'));
    }
    const body = [...paragraphs];
    if (tables.length) body.push(...tables.map(table => `表格:\n${table}`));
    const text = body.join('\n').slice(0,12000);
    items.push({number:Number(slide.match[1]),text,truncated:body.join('\n').length>12000,
      ...(tables.length?{table_count:tables.length}:{}),image_count:(xml.match(/<p:pic\b/g)||[]).length});
  }
  return {format:'pptx',unit:'slide',total:items.length,offset,
    items:items.slice(offset,offset+limit).map((item,index)=>({...item,number:offset+index+1})),
    next_offset:offset+limit<items.length?offset+limit:null,status:items.some(item=>item.text)?'ok':'no_text'};
}

function wordText(xml) {
  const tokens = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr)\b[^>]*\/>/g;
  return [...String(xml).matchAll(tokens)].map(token => token[1] !== undefined ? decodeXml(token[1]) : token[2] === "tab" ? "\t" : "\n").join("").trim();
}

function docxBlocks(xml) {
  xml = xml.replace(/<!--[\s\S]*?-->/g, "");
  const blocks = [];
  const tableRanges = [];
  let tableNumber = 0;
  for (const table of xml.matchAll(/<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl\s*>/g)) {
    tableNumber += 1;
    let rowNumber = 0;
    for (const row of table[0].matchAll(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr\s*>/g)) {
      rowNumber += 1;
      const cells = [...row[1].matchAll(/<w:tc\b[^>]*>([\s\S]*?)<\/w:tc\s*>/g)]
        .map(cell => [...cell[1].matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p\s*>/g)]
          .map(paragraph => wordText(paragraph[1])).filter(Boolean).join("\n") || wordText(cell[1]));
      if (cells.some(Boolean)) {
        const safeCells = cells.slice(0, 200).map(cell => cell.slice(0, 3000));
        const text = safeCells.join(",");
        blocks.push({position: table.index + row.index, text: text.slice(0, 12000),
          truncated: text.length > 12000 || cells.length > 200 || cells.some(cell => cell.length > 3000),
          kind: "table_row", table: tableNumber, row: rowNumber, cells: safeCells});
        if (blocks.length > 20000) throw new Error("DOCX 内容块超过 20000 项解析上限。");
      }
    }
    tableRanges.push([table.index, table.index + table[0].length]);
  }
  const open = [];
  const tokens = /<w:p(?=[\s>])(?:[^>"']|"[^"]*"|'[^']*')*>|<\/w:p\s*>|<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr)\b[^>]*\/>/g;
  for (const token of xml.matchAll(tokens)) {
    if (tableRanges.some(([start, end]) => token.index >= start && token.index < end)) continue;
    if (token[0].startsWith("</w:p")) {
      if (!open.length) throw new Error("DOCX 段落结构无效。");
      const paragraph = open.pop();
      const text = paragraph.parts.join("").trim();
      if (text) {
        blocks.push({position: paragraph.position, kind: "paragraph", text: text.slice(0, 12000), truncated: text.length > 12000});
        if (blocks.length > 20000) throw new Error("DOCX 内容块超过 20000 项解析上限。");
      }
    } else if (token[0].startsWith("<w:p")) {
      if (!token[0].endsWith("/>")) open.push({position: token.index, parts: []});
    } else if (open.length) {
      open.at(-1).parts.push(token[1] !== undefined ? decodeXml(token[1]) : token[2] === "tab" ? "\t" : "\n");
    }
  }
  if (open.length) throw new Error("DOCX 段落结构无效。");
  return blocks.sort((a, b) => a.position - b.position);
}

export async function parseDocx(data, offset = 0, limit = 20) {
  if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error("DOCX 分页参数无效。");
  }
  const zip = createOfficeZip(data);
  const document = await zip.read("word/document.xml");
  if (!document) throw new Error("DOCX 正文不存在，或文件损坏、加密或超出解析限制。");
  const blocks = docxBlocks(decodeOfficeXml(document));
  const items = blocks.slice(offset, offset + limit).map((block, index) => ({number: offset + index + 1, ...block}));
  return {format: "docx", unit: blocks.some(block => block.kind === "table_row") ? "block" : "paragraph",
    total: blocks.length, offset, items, next_offset: offset + limit < blocks.length ? offset + limit : null,
    status: blocks.length ? "ok" : "no_text"};
}
