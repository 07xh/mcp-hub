import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateRawSync} from 'node:zlib';
import {findHomeworkAttachments, parseAttachment,readAttachmentBytes,teacherAttachmentEvidence} from './attachments.mjs';
import {createOfficeZip} from './office.mjs';
import {getDocumentProxy,extractImages} from 'unpdf';

function crc32(bytes) {
  let crc=0xffffffff;
  for (const byte of bytes) { crc^=byte; for (let bit=0;bit<8;bit++) crc=crc&1?0xedb88320^(crc>>>1):crc>>>1; }
  return (crc^0xffffffff)>>>0;
}
function zipFixture(entries) {
  const locals=[],centrals=[]; let offset=0;
  for (const [name,value] of Object.entries(entries)) {
    const filename=Buffer.from(name),raw=Buffer.from(value),packed=deflateRawSync(raw),crc=crc32(raw);
    const local=Buffer.alloc(30); local.writeUInt32LE(0x04034b50,0); local.writeUInt16LE(20,4); local.writeUInt16LE(8,8);
    local.writeUInt32LE(crc,14); local.writeUInt32LE(packed.length,18); local.writeUInt32LE(raw.length,22); local.writeUInt16LE(filename.length,26);
    locals.push(local,filename,packed);
    const central=Buffer.alloc(46); central.writeUInt32LE(0x02014b50,0); central.writeUInt16LE(20,4); central.writeUInt16LE(20,6);
    central.writeUInt16LE(8,10); central.writeUInt32LE(crc,16); central.writeUInt32LE(packed.length,20); central.writeUInt32LE(raw.length,24);
    central.writeUInt16LE(filename.length,28); central.writeUInt32LE(offset,42);
    centrals.push(central,filename); offset+=local.length+filename.length+packed.length;
  }
  const centralBytes=Buffer.concat(centrals),localBytes=Buffer.concat(locals),end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50,0); end.writeUInt16LE(Object.keys(entries).length,8); end.writeUInt16LE(Object.keys(entries).length,10);
  end.writeUInt32LE(centralBytes.length,12); end.writeUInt32LE(localBytes.length,16);
  return new Uint8Array(Buffer.concat([localBytes,centralBytes,end]));
}

function docxFixture(content = '<w:p><w:r><w:t>第一段 &amp; 示例</w:t></w:r></w:p><w:p><w:r><w:t>第二段</w:t></w:r></w:p>') {
  const file=Buffer.from('word/document.xml');
  const xml=Buffer.from('<w:document xmlns:w="urn:test"><w:body>'+content+'</w:body></w:document>');
  const packed=deflateRawSync(xml);
  const local=Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50);
  local.writeUInt16LE(8,8);
  local.writeUInt32LE(crc32(xml),14);
  local.writeUInt32LE(packed.length,18);
  local.writeUInt32LE(xml.length,22);
  local.writeUInt16LE(file.length,26);
  const central=Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50);
  central.writeUInt16LE(8,10);
  central.writeUInt32LE(crc32(xml),16);
  central.writeUInt32LE(packed.length,20);
  central.writeUInt32LE(xml.length,24);
  central.writeUInt16LE(file.length,28);
  const end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(1,8);
  end.writeUInt16LE(1,10);
  end.writeUInt32LE(central.length+file.length,12);
  end.writeUInt32LE(local.length+file.length+packed.length,16);
  return new Uint8Array(Buffer.concat([local,file,packed,central,file,end]));
}
function pdfFixture() {
  const drawing='BT /F1 16 Tf 24 80 Td (Campus PDF sample) Tj ET';
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 180 120] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length '+drawing.length+' >>\nstream\n'+drawing+'\nendstream',
  ];
  let pdf='%PDF-1.4\n';
  const offsets=['0000000000 65535 f \n'];
  for (const [i,object] of objects.entries()) {
    offsets.push(String(pdf.length).padStart(10,'0')+' 00000 n \n');
    pdf+=(i+1)+' 0 obj\n'+object+'\nendobj\n';
  }
  return new TextEncoder().encode(pdf+'xref\n0 6\n'+offsets.join('')+
    'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+pdf.length+'\n%%EOF\n');
}
function pdfImageFixture() {
  const jpeg=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAUDBAQEAwUEBAQFBQUGBwwIBwcHBw8LCwkMEQ8SEhEPERETFhwXExQaFRERGCEYGh0dHx8fExciJCIeJBweHx7/2wBDAQUFBQcGBw4ICA4eFBEUHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh7/wAARCABkAMgDASIAAhEBAxEB/8QAGwABAAICAwAAAAAAAAAAAAAAAAUGAQMEBwj/xAAkEAABBAICAgMBAQEAAAAAAAAAAQIDBAURBhIHIRMiMRQyFf/EABQBAQAAAAAAAAAAAAAAAAAAAAD/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwD2WAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAClp5IwzIY8jboZOlgZpHRwZudsSU5FTel9SLI1ruqo17mNa71pfs3eJ/ItGphsjlclgM9j4aeInzEbbEMSPtVoWo56xo2RertOZ9JOjvum0TS6rmX8b57OePIPF+TmxkXGK8cddL8FiR1yWvCqLAxYljRrHIrI+zvkdvoukTt9ZfkGC57yXhOfwOWmwNV93j9rGxJWmkkZYsyx9GzyK6NHRNT39G9/8Aa+16psJiHm9BlfOyZjHZHCSYOk3IXYbiRPclZySKkrVhfI1yL8Mqa3vbF9e03puc8r0cBksrkOO56pJR+HVN0UT5rPzORkSRKyR0blc5euu6Ki/60mlXVj+H3MRZ5R/ybcbosrUhSpJkppr0jJ2tka5siyuVzodLGqM7/rpdI3e1ruJ8a5J+RiiuR0sLx7+mKy7EYjLWekUsUcrUdC9GxLEjnSscrGdUT+dipvu4C20eeYG7zSLi1dbDrE2DjzkVpWtSu+u+RzGoju2+/wBVdrWuvvfpdQ+D8qY7PY3DXcHxrkOQXLwX7EMEbK8cscdOwyCVXpJM1Pb5G9URVVUX2ifhVZ/EvI2pKylksdC2CnXxVB6zyq9lFkmRjVrl677trXYuvtdyQ+1RNKTuK8YyJlMY7JTo3H01z+46F+xWeqXsjHZhbuJWKrUjY5HtVddtaRye0C4cL5ZieXVLdvDLO+vXkhZ8sjEakqS1YLTHN9718diP9RF2jk16RV1cE5U7luIp5eDjuXxuPvU4rlWe66tqWORqObpsUz3IvVUXTkQjOMYPP8c5NnGY/FYNcBksjBYhc2/JFLWiZSrVuiQpArV0tdVRO6JpU/Di+F+K5ziHHMfhsvXrotPG16rp4eQW7rZHxMa1VZDNG1kLV0q6Yvr0mtJ6DsAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAH/2Q==','base64');
  const content=Buffer.from('q 200 0 0 100 0 0 cm /Im0 Do Q');
  const image=Buffer.concat([
    Buffer.from(`<< /Type /XObject /Subtype /Image /Width 200 /Height 100 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`),
    jpeg,
    Buffer.from('\nendstream'),
  ]);
  const objects=[
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>'),
    image,
    Buffer.concat([Buffer.from(`<< /Length ${content.length} >>\nstream\n`),content,Buffer.from('\nendstream')]),
  ];
  const chunks=[Buffer.from('%PDF-1.4\n')];
  const offsets=[0];
  let length=chunks[0].length;
  for (const [i,object] of objects.entries()) {
    offsets.push(length);
    const prefix=Buffer.from(`${i+1} 0 obj\n`),suffix=Buffer.from('\nendobj\n');
    chunks.push(prefix,object,suffix);
    length+=prefix.length+object.length+suffix.length;
  }
  const xref=Buffer.from(`xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(offset=>String(offset).padStart(10,'0')+' 00000 n \n').join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`);
  return new Uint8Array(Buffer.concat([...chunks,xref]));
}

test('attachment discovery is scoped to visible question or student answer content',()=>{
  const html='<a href="https://d0.cldisk.com/unrelated.pdf">unrelated.pdf</a>'+
    '<div class="stuAnswerContent"><a href="https://d0.cldisk.com/file.pdf?sig=private">report.pdf</a>'+
    '<a href="https://d0.cldisk.com.evil.invalid/f.pdf">fake.pdf</a>'+
    '<a href="/mooc-ans/mooc2/work/submit">submit.pdf</a></div>';
  const files=findHomeworkAttachments(html,'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/view');
  assert.deepEqual(files.map(file=>file.name),['report.pdf']);
});
test('decodes real ZIP and PDF bytes and paginates text',async()=>{
  const docx=await readAttachmentBytes(new Response(docxFixture()),{name:'报告.docx'});
  const result=await parseAttachment(docx,0,1);
  assert.deepEqual(result.items,[{number:1,text:'第一段 & 示例',truncated:false}]);
  assert.equal(result.next_offset,1);
  const file=await readAttachmentBytes(new Response(pdfFixture()),{name:'报告.pdf'});
  assert.equal((await parseAttachment(file,0,1)).items[0].text,'Campus PDF sample');
  await assert.rejects(readAttachmentBytes(new Response('<html>登录</html>',{headers:{'content-type':'text/html'}}),{name:'fake.pdf'}),/未返回附件文件/);
  await assert.rejects(readAttachmentBytes(new Response('file',{headers:{'content-length':'8388609'}}),{name:'large.pdf'}),/限制/);
});

test('extracts scanned PDF images as PNG before calling the opt-in OCR binding',async()=>{
  const file=await readAttachmentBytes(new Response(pdfImageFixture()),{name:'扫描样本.pdf'});
  const document=await getDocumentProxy(file.bytes,{isEvalSupported:false,disableFontFace:true,
    stopAtErrors:true,maxImageSize:16_777_216,isOffscreenCanvasSupported:false,isImageDecoderSupported:false,
    cMapUrl:'https://unpkg.com/pdfjs-dist@6.5.438/cmaps/',cMapPacked:true,useWorkerFetch:true});
  try {
    const images=await extractImages(document,1,{format:'png'});
    assert.equal(images.length,1);
    assert.deepEqual([...images[0].data.subarray(0,8)],[137,80,78,71,13,10,26,10]);
  } finally { await document.loadingTask.destroy(); }
  const skipped=await parseAttachment(file,0,1);
  assert.equal(skipped.status,'no_text');
  let called=false;
  const result=await parseAttachment(file,0,1,{ocr:true,ai:{run:async(model,input)=>{
    called=true;
    assert.equal(model,'@cf/meta/llama-3.2-11b-vision-instruct');
    assert.ok(input.image.startsWith('data:image/png;base64,'));
    const png=Buffer.from(input.image.slice('data:image/png;base64,'.length),'base64');
    assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10]);
    return {response:'OCR fixture text'};
  }}});
  assert.equal(called,true);
  assert.equal(result.ocr_status,'completed');
  assert.equal(result.items[0].text,'OCR fixture text');
  assert.equal(result.items[0].ocr_used,true);
});

test('reports PDF OCR as not configured without an AI binding and makes no model call',async()=>{
  const file=await readAttachmentBytes(new Response(pdfImageFixture()),{name:'扫描样本.pdf'});
  const result=await parseAttachment(file,0,1,{ocr:true});
  assert.equal(result.status,'no_text');
  assert.equal(result.ocr_status,'not_configured');
  assert.equal(result.items[0].text,'');
});

test('discovers official editor attachments by source and honors a disabled download setting',()=>{
  const frame = '<iframe class="editor-iframe attach-iframe" src="about:blank" objectid="authorized-object" filename="报告.docx"></iframe>';
  const html = '<div class="qtContent">'+frame+'</div><div class="stuAnswerContent">'+frame+'</div>';
  const base = 'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/view';
  const files = findHomeworkAttachments(html,base);
  assert.deepEqual(files.map(f=>f.source),['teacher_question','student_submission']);
  assert(files.every(f=>f.url.pathname==='/mooc-ans/ueditorupload/read'));
  const restricted = findHomeworkAttachments('<input id="allowDownloadAttachment" value="0">'+html,base);
  assert(restricted.every(f=>f.unavailable && !f.url));
  assert(restricted.every(f=>f.download_status==='disabled'));
  const [unconfirmed] = findHomeworkAttachments(html,base,false,true);
  assert.equal(unconfirmed.unavailable,true);
  const [confirmed] = findHomeworkAttachments('<input id="allowDownloadAttachment" value="1">'+html,base,false,true);
  assert.equal(confirmed.unavailable,false);
  const [preview] = findHomeworkAttachments('<input id="allowDownloadAttachment" value="0">'+
    '<a href="https://d0.cldisk.com/teacher.pdf">教师附件.pdf</a>',base,true);
  assert.equal(preview.unavailable,true);
});

test('probes only an official viewer and continues to honor preview-only rules',()=>{
  const frame = '<div class="qtContent"><iframe class="attach-iframe" src="about:blank" objectid="fixture-file" filename="example.py"></iframe></div>';
  const viewer = '<script src="/mooc-ans/space/work/js/preview-attach.js?v=test"></script>';
  const base = 'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/dowork';
  const [open] = findHomeworkAttachments(frame+viewer,base,false,true);
  assert.equal(open.download_status,'available');
  assert.equal(open.format,'py');
  const [closed] = findHomeworkAttachments(frame+viewer+`<script>window.ATTACH__NO_DOWNLOAD_PATH = '/official-preview';</script>`,base,false,true);
  assert.equal(closed.download_status,'preview_only');
  assert.equal(closed.url,null);
  const [external] = findHomeworkAttachments(frame+viewer.replace('src="','src="https://example.org'),base,false,true);
  assert.equal(external.download_status,'no_download_url');
  const cloudFrame = frame.replace('about:blank','/ananas/common-modules/attachment/insertCloud.html');
  const [cloud] = findHomeworkAttachments(cloudFrame+viewer,base,false,true);
  assert.equal(cloud.download_status,'available');
  assert.equal(cloud.statusUrl,null);
  assert.equal(cloud.url.pathname,'/mooc-ans/ueditorupload/read');
  assert.equal(cloud.url.searchParams.get('objectId'),'fixture-file');
  const [permitted] = findHomeworkAttachments(cloudFrame+viewer+'<input id="allowDownloadAttachment" value="1">',base,false,true);
  assert.equal(permitted.statusUrl,'https://mooc1.chaoxing.com/ananas/status/fixture-file');
  const [crossOrigin] = findHomeworkAttachments(cloudFrame.replace('src="','src="https://mooc1-1.chaoxing.com')+viewer,base,false,true);
  assert.equal(crossOrigin.download_status,'no_download_url');
  const [disabled] = findHomeworkAttachments(cloudFrame+viewer+'<input id="allowDownloadAttachment" value="0">',base,false,true);
  assert.equal(disabled.download_status,'disabled');
  assert.equal(disabled.statusUrl,null);
  const [button] = findHomeworkAttachments('<a class="btnDown" href="http://d0.cldisk.com/download/fixture">下载原件</a>',base,true);
  assert.equal(button.downloadButton,true);
  assert.equal(button.url.href,'https://d0.cldisk.com/download/fixture');
});

test('parses text sources by line without running code or losing whitespace',async()=>{
  const file = await readAttachmentBytes(new Response('# 中文\r\n    example()\r\n'),{name:'example.py'});
  assert.equal(file.format,'py');
  const result = await parseAttachment(file,1,1);
  assert.deepEqual(result.items,[{number:2,text:'    example()',truncated:false}]);
  assert.equal(result.next_offset,null);
});

test('reads teacher heading attachment widgets without exposing answer widgets',()=>{
  const html = `<input id="allowDownloadAttachment" value="1"><form id="submitForm">
    <div class="questionLi"><h3 class="mark_name">
      <div class="attachNew"><span data="mock-doc-id" name="练习.docx"></span></div>
      <div class="attachUrl"><span data="https://d0.cldisk.com/lesson.pdf">讲义.pdf</span></div>
      <div class="answerBg"><div class="attachNew"><span data="mock-answer-id" name="答案.docx"></span></div></div>
    </h3></div></form>`;
  const files = findHomeworkAttachments(html,'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/dowork',false,true);
  assert.deepEqual(files.map(f=>f.name),['练习.docx','讲义.pdf']);
  assert.ok(files.every(f=>f.source==='teacher_question' && !f.unavailable));
  assert.equal(files[0].url.searchParams.get('objectId'),'mock-doc-id');
});

test('reports plain filename mentions without treating them as downloadable attachments',()=>{
  const html = `<form id="submitForm"><div class="questionLi"><h3 class="mark_name">
    打开 data.csv，输出 report.txt。<img src="image.png">
    <span class="answerBg">隐藏答案 secret.txt</span><span hidden>hidden.txt</span>
    </h3></div></form>`;
  const base = 'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/dowork';
  assert.deepEqual(findHomeworkAttachments(html,base,false,true),[]);
  assert.deepEqual(teacherAttachmentEvidence(html,base),{
    status:'filename_reference_only',file_names_mentioned:['data.csv','report.txt'],
    inline_image_count:1,links:[],mentions_attachment:false,
  });
});

test('reads the official question table when the submission form has a different structure',()=>{
  const html = `<form id="submitForm"></form><div class="mark_table ans-cc"><form>
    <div class="whiteDiv"><div class="questionLi fontLabel singleQuesId"><h3 aria-hidden="true" class="mark_name colorDeep fontLabel workTextWrap">
      打开 input.txt。<a href="https://d0.cldisk.com/example.pdf">教师讲义.pdf</a>
      <span class="correctAnswer"><a href="https://d0.cldisk.com/answer.pdf">答案.pdf</a></span>
    </h3><h3 aria-hidden="true" style="display: none" class="mark_name workTextWrap">
      <a href="https://d0.cldisk.com/hidden.pdf">隐藏.pdf</a>
    </h3></div></div></form></div>`;
  const base = 'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/dowork';
  assert.deepEqual(findHomeworkAttachments(html,base,false,true).map(f=>f.name),['教师讲义.pdf']);
  assert.deepEqual(teacherAttachmentEvidence(html,base).file_names_mentioned,['input.txt','教师讲义.pdf']);
});

test('keeps outer DOCX paragraph text and emits nested text box once',async()=>{
  const nested = '<w:p><w:r><w:t>前</w:t></w:r><w:txbxContent>'+
    '<w:p><w:r><w:t>框内</w:t></w:r></w:p></w:txbxContent><w:r><w:t>后</w:t></w:r></w:p>';
  const file = await readAttachmentBytes(new Response(docxFixture(nested)),{name:'嵌套.docx'});
  const parsed = await parseAttachment(file,0,2);
  assert.deepEqual(parsed.items.map(item=>item.text),['前后','框内']);
});

test('ignores commented download controls and preserves actual download restrictions',()=>{
  const page = '<div class="qtContent"><a href="https://d0.cldisk.com/fixture.pdf">资料.pdf</a></div>';
  const base = 'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/view';
  const [available] = findHomeworkAttachments('<!-- <input id="allowDownloadAttachment" value="0"> -->'+page,base);
  assert.equal(available.download_status,'available');
  const [blocked] = findHomeworkAttachments('<!-- <input id="allowDownloadAttachment" value="1"> -->'+
    '<input id="allowDownloadAttachment" value="0">'+page,base);
  assert.equal(blocked.download_status,'disabled');
});


test('parses XLSX shared strings, inline strings, formulas and paginates rows',async()=>{
  const bytes=zipFixture({
    '[Content_Types].xml':'<Types><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>',
    'xl/workbook.xml':'<workbook xmlns:r="urn:r"><sheets><sheet name="成绩表" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/sharedStrings.xml':'<sst><si><t>姓名</t></si><si><r><t>课程</t></r><r><t>名称</t></r></si></sst>',
    'xl/worksheets/sheet1.xml':'<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>张三</t></is></c><c r="B2"><f>1+2</f><v>3</v></c></row></sheetData></worksheet>',
  });
  const file=await readAttachmentBytes(new Response(bytes),{name:'成绩.xlsx'});
  assert.equal(file.format,'xlsx');
  const result=await parseAttachment(file,0,1);
  assert.equal(result.unit,'row');
  assert.equal(result.total,2);
  assert.equal(result.items[0].sheet,'成绩表');
  assert.deepEqual(result.items[0].cells.map(cell=>cell.value),['姓名','课程名称']);
  const next=await parseAttachment(file,1,1);
  assert.equal(next.items[0].cells[0].value,'张三');
  assert.equal(next.items[0].cells[1].formula,'=1+2');
});

test('preserves XLSX cell coordinates after blank self-closing cells',async()=>{
  const bytes=zipFixture({
    '[Content_Types].xml':'<Types/>',
    'xl/workbook.xml':'<workbook xmlns:r="urn:r"><sheets><sheet name="空单元格" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml':'<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>左列</t></is></c><c r="B1" s="1" t="inlineStr"/><c r="C1" t="inlineStr"><is><t>右列</t></is></c></row></sheetData></worksheet>',
  });
  const file=await readAttachmentBytes(new Response(bytes),{name:'空单元格.xlsx'});
  const result=await parseAttachment(file,0,5);
  assert.deepEqual(result.items[0].cells.map(cell=>[cell.ref,cell.value]),[['A1','左列'],['C1','右列']]);
});

test('parses PPTX slide text and table structure',async()=>{
  const bytes=zipFixture({
    '[Content_Types].xml':'<Types/>',
    'ppt/slides/slide1.xml':'<p:sld><a:p><a:r><a:t>实验报告</a:t></a:r></a:p><a:tbl><a:tr><a:tc><a:p><a:r><a:t>项目</a:t></a:r></a:p></a:tc><a:tc><a:p><a:r><a:t>结果</a:t></a:r></a:p></a:tc></a:tr></a:tbl></p:sld>',
    'ppt/slides/slide2.xml':'<p:sld><a:p><a:r><a:t>结论</a:t></a:r></a:p></p:sld>',
  });
  const file=await readAttachmentBytes(new Response(bytes),{name:'实验汇报.pptx'});
  const result=await parseAttachment(file,0,1);
  assert.equal(result.unit,'slide');
  assert.equal(result.total,2);
  assert.match(result.items[0].text,/实验报告/);
  assert.match(result.items[0].text,/项目 \| 结果/);
  assert.equal(result.items[0].table_count,1);
});

test('preserves DOCX table rows as structured blocks',async()=>{
  const table='<w:tbl><w:tr><w:tc><w:p><w:r><w:t>项目</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>结果</w:t></w:r></w:p></w:tc></w:tr></w:tbl>';
  const file=await readAttachmentBytes(new Response(docxFixture('<w:p><w:r><w:t>实验记录</w:t></w:r></w:p>'+table)),{name:'表格.docx'});
  const result=await parseAttachment(file,0,5);
  assert.equal(result.unit,'block');
  assert.equal(result.items.length,2);
  assert.equal(result.items[1].kind,'table_row');
  assert.equal(result.items[1].text,'项目,结果');
  assert.deepEqual(result.items[1].cells,['项目','结果']);
  assert.equal(result.items[1].table,1);
  assert.equal(result.items[1].row,1);
});

test('parses CSV quoted commas and embedded newlines as records',async()=>{
  const file=await readAttachmentBytes(new Response('姓名,备注\r\n张三,"第一行,内容\n第二行"\r\n李四,通过\r\n'),{name:'名单.csv'});
  const result=await parseAttachment(file,0,5);
  assert.equal(result.unit,'record');
  assert.equal(result.total,3);
  assert.deepEqual(result.items[1].cells,['张三','第一行,内容\n第二行']);
});

test('image OCR is opt-in and uses only an explicitly supplied AI binding',async()=>{
  const png=Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0,0,0,0]);
  const file=await readAttachmentBytes(new Response(png),{name:'截图.png'});
  const skipped=await parseAttachment(file,0,5);
  assert.equal(skipped.status,'ocr_not_requested');
  let called=false;
  const result=await parseAttachment(file,0,5,{ocr:true,ai:{run:async(model,input)=>{
    called=true; assert.equal(model,'@cf/meta/llama-3.2-11b-vision-instruct');
    assert.match(input.image,/^data:image\/png;base64,/);
    return {response:'实验报告截图'};
  }}});
  assert.equal(called,true);
  assert.equal(result.items[0].text,'实验报告截图');
  assert.equal(result.ocr_used,true);
});


test('rejects Office ZIP path traversal and XML entity declarations',async()=>{
  assert.throws(()=>createOfficeZip(zipFixture({'../outside.xml':'x'})),/非法文件路径/);
  const bytes=zipFixture({
    '[Content_Types].xml':'<Types/>',
    'xl/workbook.xml':'<!DOCTYPE workbook [<!ENTITY secret SYSTEM "file:///etc/passwd">]><workbook>&secret;</workbook>',
  });
  const file=await readAttachmentBytes(new Response(bytes),{name:'unsafe.xlsx'});
  await assert.rejects(parseAttachment(file,0,5),/不允许的文档声明/);
});
