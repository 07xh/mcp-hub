import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {deflateRawSync,deflateSync} from 'node:zlib';
import {findHomeworkAttachments, parseAttachment,readAttachmentBytes,teacherAttachmentEvidence} from './attachments.mjs';
import {listReadableMaterials,parseCourseMaterial} from './course-material-service.mjs';
import {createOfficeZip} from './office.mjs';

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
function docxImageFixture(withProperties = false) {
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC','base64');
  const paragraphProperties=withProperties?'<w:pPr><w:keepNext/></w:pPr>':'';
  const rowProperties=withProperties?'<w:trPr><w:cantSplit/></w:trPr>':'';
  const document='<w:document xmlns:w="urn:test" xmlns:r="urn:relationships" xmlns:a="urn:drawing"><w:body>'+
    '<w:p>'+paragraphProperties+'<w:r><w:t>含截图的实验报告</w:t></w:r><w:r><w:drawing><a:blip r:embed="rId1"/></w:drawing></w:r>'+
    '<w:r><w:drawing><a:blip r:embed="rId3"/></w:drawing></w:r><w:r><w:drawing><a:blip r:embed="rId4"/></w:drawing></w:r></w:p>'+
    '<w:p>'+paragraphProperties+'<w:r><w:drawing><a:blip r:embed="rId2"/></w:drawing></w:r></w:p>'+
    '<w:tbl><w:tr>'+rowProperties+'<w:tc><w:p>'+paragraphProperties+'<w:r><w:t>运行结果</w:t></w:r><w:r><w:drawing><a:blip r:embed="rId5"/></w:drawing></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>';
  const relationships='<Relationships>'+
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/>'+
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image2.png"/>'+
    '<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image2.png"/>'+
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="https://example.invalid/external.png" TargetMode="External"/>'+
    '<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../outside.png"/>'+
    '</Relationships>';
  return zipFixture({
    '[Content_Types].xml':'<Types/>',
    'word/document.xml':document,
    'word/_rels/document.xml.rels':relationships,
    'word/media/image1.png':png,
    'word/media/image2.png':png,
  });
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
  const raw=Buffer.alloc(32*16*3,255);
  for (let y=4;y<12;y++) for (let x=4;x<28;x++) {
    if ((x+y)%3!==0) {
      const at=(y*32+x)*3;
      raw[at]=raw[at+1]=raw[at+2]=0;
    }
  }
  const packed=deflateSync(raw);
  const content=Buffer.from('q 32 0 0 16 0 0 cm /Im0 Do Q');
  const image=Buffer.concat([
    Buffer.from(`<< /Type /XObject /Subtype /Image /Width 32 /Height 16 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${packed.length} >>\nstream\n`),
    packed,
    Buffer.from('\nendstream'),
  ]);
  const objects=[
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 32 16] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>'),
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

test('marks scanned PDF pages as requiring external OCR without calling a model',async()=>{
  const file=await readAttachmentBytes(new Response(pdfImageFixture()),{name:'扫描样本.pdf'});
  const result=await parseAttachment(file,0,1);
  assert.equal(result.status,'ocr_required');
  assert.deepEqual(result.ocr_required_pages,[1]);
  assert.equal(result.items[0].text,'');
  assert.equal(result.items[0].status,'ocr_required');
  assert.equal(result.items[0].ocr_required,true);
  assert.equal(result.ocr_status,undefined);
});

test('PDF smoke script reports the original byte count after parsing',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'campus-pdf-smoke-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const input=join(directory,'fixture.pdf');
  const bytes=pdfFixture();
  await writeFile(input,bytes);
  const script=fileURLToPath(new URL('./scripts/pdf-smoke.mjs',import.meta.url));
  const result=JSON.parse(execFileSync(process.execPath,[script,input],{encoding:'utf8'}));
  assert.equal(result.size_bytes,bytes.byteLength);
  assert.equal(result.pages[0].status,'ok');
});

test('keeps text PDF pages on native extraction without OCR markers',async()=>{
  const file=await readAttachmentBytes(new Response(pdfFixture()),{name:'文本样本.pdf'});
  const result=await parseAttachment(file,0,1);
  assert.equal(result.status,'ok');
  assert.equal(result.items[0].status,'ok');
  assert.equal(result.items[0].text,'Campus PDF sample');
  assert.equal(result.ocr_required_pages,undefined);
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

test('extracts DOCX embedded raster images as paginated MCP image payloads',async()=>{
  const file=await readAttachmentBytes(new Response(docxImageFixture()),{name:'含截图的实验报告.docx'});
  const first=await parseAttachment(file,0,5,{includeImages:true,imageOffset:0,imageLimit:1});
  assert.equal(first.embedded_images.total,2);
  assert.equal(first.embedded_images.items[0].number,1);
  assert.equal(first.embedded_images.items[0].mime_type,'image/png');
  assert.equal(first.embedded_images.items[0].available,true);
  assert.equal(first.embedded_images.next_offset,1);
  assert.equal(first._mcp_images.length,1);
  assert.equal(first._mcp_images[0].type,'image');
  assert.equal(first._mcp_images[0].mimeType,'image/png');
  assert.equal(Buffer.from(first._mcp_images[0].data,'base64').length,69);
  const second=await parseAttachment(file,0,5,{includeImages:true,imageOffset:1,imageLimit:3});
  assert.equal(second.embedded_images.items[0].number,2);
  assert.equal(second._mcp_images.length,1);
  assert.equal(second.embedded_images.next_offset,null);
});


test('maps embedded DOCX images to their source paragraphs and table rows',async()=>{
  const file=await readAttachmentBytes(new Response(docxImageFixture()),{name:'含截图的实验报告.docx'});
  const result=await parseAttachment(file,0,10,{includeImages:true,imageOffset:0,imageLimit:3});
  assert.deepEqual(result.embedded_images.items.map(item=>item.locations),[
    [{block_number:1,block_kind:'paragraph',paragraph_number:1}],
    [
      {block_number:2,block_kind:'paragraph',paragraph_number:2},
      {block_number:3,block_kind:'table_row',table:1,row:1},
    ],
  ]);
  assert.deepEqual(result.items.map(item=>item.image_numbers??[]),[[1],[2],[2]]);
});

test('DOCX properties do not close a source paragraph or table row',async()=>{
  const file=await readAttachmentBytes(new Response(docxImageFixture(true)),{name:'Office properties.docx'});
  const result=await parseAttachment(file,0,10,{includeImages:true});
  assert.deepEqual(result.embedded_images.items.map(item=>item.association_status),['mapped','mapped']);
  assert.deepEqual(result.embedded_images.items.map(item=>item.locations),[
    [{block_number:1,block_kind:'paragraph',paragraph_number:1}],
    [
      {block_number:2,block_kind:'paragraph',paragraph_number:2},
      {block_number:3,block_kind:'table_row',table:1,row:1},
    ],
  ]);
  assert.deepEqual(result.items.map(item=>item.image_numbers??[]),[[1],[2],[2]]);
  assert.equal(result._mcp_images.length,2);
});

test('reports DOCX image metadata without returning image bytes by default',async()=>{
  const file=await readAttachmentBytes(new Response(docxImageFixture()),{name:'含截图的实验报告.docx'});
  const result=await parseAttachment(file,0,5);
  assert.equal(result.embedded_images.total,2);
  assert.equal(result._mcp_images,undefined);
  assert.equal(result.embedded_images.items.length,2);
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

test('marks standalone images as requiring external OCR without model access',async()=>{
  const png=Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0,0,0,0]);
  const file=await readAttachmentBytes(new Response(png),{name:'截图.png'});
  const result=await parseAttachment(file,0,5);
  assert.equal(result.status,'ocr_required');
  assert.equal(result.ocr_required,true);
  assert.deepEqual(result.items,[]);
  assert.equal(result.ocr_used,undefined);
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

test('legacy clients paginate issued DOCX image handles without new arguments or cross-assignment access', async()=>{
  const {createWorker}=await import('./worker.mjs');
  const origin='https://campus.example';
  const env={ALLOWED_USER_IDS:'mock-owner',CHAOXING_PHONE:'mock-phone',CHAOXING_PASSWORD:'mock-password'};
  const detail='https://mooc1.chaoxing.com/mooc-ans/mooc2/work/view';
  const items=[1,2].map(i=>'<li onclick="goTask(this);" data="'+detail+'?enc=work'+i+'"><p class="overHidden2">模拟 '+i+'</p><p class="status">已完成</p></li>').join('');
  const fixture=docxImageFixture();
  let downloads=0;
  const worker=createWorker(async(target,init)=>{
    const u=new URL(target);
    if(u.pathname==='/login')return new Response('登录');
    if(u.pathname==='/fanyalogin')return Response.json({status:true},{headers:{'set-cookie':'session=mock; Domain=.chaoxing.com; Path=/'}});
    if(u.pathname==='/base')return new Response("var uid = '1'; var fid = '42'");
    if(u.pathname.endsWith('/courselistdata'))return new Response('<a href="stucoursemiddle?courseid=1&clazzid=2&cpi=3"></a><span class="course-name" title="示例课程"></span>');
    if(u.pathname.endsWith('/stucoursemiddle'))return new Response('<input id="workEnc" value="fixture">');
    if(u.pathname.endsWith('/work/list'))return new Response(items);
    if(u.pathname.endsWith('/work/view'))return new Response('<div class="stuAnswerContent"><a href="https://d0.cldisk.com/'+u.searchParams.get('enc')+'.docx?sig=fixture">报告.docx</a></div>');
    if(u.hostname==='d0.cldisk.com'){downloads++;assert.equal(init.headers.has('cookie'),false);return new Response(fixture);}
    return new Response('unhandled',{status:404});
  });
  const call=async(name,args,user='mock-owner')=>{
    const res=await worker.fetch(new Request(origin+'/mcp',{method:'POST',headers:{'oai-authenticated-user-id':user,'content-type':'application/json'},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:{course:'1-2-3',...args}}})}),env);
    return res.json();
  };
  const parse=result=>JSON.parse(result.content.find(x=>x.type==='text').text);
  const discovery=(await call('list_homework_attachments',{index:1})).result;
  assert.equal(discovery.isError,undefined);
  const f=parse(discovery).items.find(x=>x.format==='docx');
  assert.match(f.image_attachment_id,/^img_/);
  assert.doesNotMatch(discovery.content[0].text,/sig=|cldisk/);
  const first=(await call('parse_homework_attachment',{index:1,attachment_id:f.image_attachment_id})).result;
  assert.equal(first.isError,undefined,first.content[0].text);
  const a=parse(first);
  assert.equal(a.mode,'embedded_image_page');
  assert.equal(a.items,undefined);
  assert.equal(a.next_offset,null);
  assert.equal(a.embedded_images.items[0].number,1);
  assert.equal(first.content.filter(x=>x.type==='image').length,1);
  assert.match(a.embedded_images.next_image_attachment_id,/^img_/);
  const second=(await call('parse_homework_attachment',{index:1,attachment_id:a.embedded_images.next_image_attachment_id})).result;
  assert.equal(parse(second).embedded_images.items[0].number,2);
  assert.equal(parse(second).embedded_images.next_image_attachment_id,null);
  assert.equal(second.content.filter(x=>x.type==='image').length,1);
  assert.equal((await call('parse_homework_attachment',{index:2,attachment_id:f.image_attachment_id})).result.isError,true);
  assert.equal((await call('parse_homework_attachment',{index:1,attachment_id:f.image_attachment_id},'other')).error.code,-32001);
  assert.equal(downloads,2);
});

test('course material path returns PDF pages, DOCX blocks, and scan evidence without OCR',async()=>{
  const docs=[
    {name:'讲义.pdf',data:pdfFixture(),mime:'application/pdf'},
    {name:'实验.docx',data:docxFixture(),mime:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'},
    {name:'扫描.pdf',data:pdfImageFixture(),mime:'application/pdf'},
  ];
  const client={
    course:async name=>({id:name}),
    materialsPage:async()=>docs.map((d,i)=>`<dt onclick="toOpen('${d.name}','file',${i+1},'','','',0,0,'','sign')"><a download href="https://d0.cldisk.com/download/${i}">下载</a></dt>`).join(''),
    request:async (method,_,url)=>{
      assert.equal(method,'courseMaterialFile');
      const d=docs[Number(new URL(url).pathname.split('/').at(-1))];
      return new Response(d.data,{headers:{'content-type':d.mime}});
    },
  };
  const {items}=await listReadableMaterials(client,{course:'课程一'});
  assert.equal(items.length,3);
  await assert.rejects(parseCourseMaterial(client,{course:'其他课程',material_id:items[0].material_id}),/找不到/);
  const results=await Promise.all(items.map(x=>parseCourseMaterial(client,{course:'课程一',material_id:x.material_id})));
  assert.equal(results[0].unit,'page');
  assert.match(results[0].items[0].text,/Campus PDF sample/);
  assert.match(results[1].items[0].text,/第一段/);
  assert.equal(results[2].status,'ocr_required');
});
