import { createHash } from 'node:crypto';
import { open } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { parseAttachment } from '../attachments.mjs';

const [inputPath, offsetText = '0', limitText = '20'] = process.argv.slice(2);
if (!inputPath) {
  console.error('用法：npm run test:pdf -- <本地PDF路径> [offset] [limit]');
  process.exit(2);
}

const offset = Number(offsetText);
const limit = Number(limitText);
if (!Number.isSafeInteger(offset) || offset < 0 ||
    !Number.isSafeInteger(limit) || limit < 1 || limit > 20) {
  console.error('offset 必须是非负整数；limit 必须是 1–20 的整数。');
  process.exit(2);
}

try {
  const path = resolve(inputPath);
  const file=await open(path,'r');
  const max=8*1024*1024;
  let bytes;
  try {
    const info=await file.stat();
    if(!info.isFile()||info.size>max)throw new Error('测试文件不是普通文件或超过 8 MiB 上限。');
    const buffer=new Uint8Array(max+1);
    let length=0;
    while(length<buffer.length){
      const {bytesRead}=await file.read(buffer,length,buffer.length-length,length);
      if(bytesRead===0)break;
      length+=bytesRead;
    }
    if(length>max)throw new Error('测试文件超过生产附件的 8 MiB 上限。');
    bytes=buffer.slice(0,length);
  }finally{await file.close();}
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') {
    throw new Error('输入文件不是有效的 PDF 文件头。');
  }

  // PDF.js can transfer and detach the input buffer during parsing.
  const sizeBytes = bytes.byteLength;
  const result = await parseAttachment({
    name: basename(path),
    format: 'pdf',
    bytes,
  }, offset, limit);

  const pages = result.items.map(item => ({
    page: item.number,
    characters: item.text.length,
    status: item.status,
    ocr_required: item.ocr_required === true,
    truncated: item.truncated,
    text_sha256: createHash('sha256').update(item.text, 'utf8').digest('hex'),
  }));

  console.log(JSON.stringify({
    file: basename(path),
    size_bytes: sizeBytes,
    total_pages: result.total,
    offset: result.offset,
    next_offset: result.next_offset,
    status: result.status,
    ocr_required_pages: result.ocr_required_pages ?? [],
    pages,
  }, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
