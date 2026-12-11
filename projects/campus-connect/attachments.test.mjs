import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateRawSync} from 'node:zlib';
import {findHomeworkAttachments, parseAttachment,extractDocxImages,readAttachmentBytes,teacherAttachmentEvidence} from './attachments.mjs';

function docxFixture(content = '<w:p><w:r><w:t>第一段 &amp; 示例</w:t></w:r></w:p><w:p><w:r><w:t>第二段</w:t></w:r></w:p>') {
  const file=Buffer.from('word/document.xml');
  const xml=Buffer.from('<w:document xmlns:w="urn:test"><w:body>'+content+'</w:body></w:document>');
  const packed=deflateRawSync(xml);
  const local=Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50);
  local.writeUInt16LE(8,8);
  local.writeUInt32LE(packed.length,18);
  local.writeUInt32LE(xml.length,22);
  local.writeUInt16LE(file.length,26);
  const central=Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50);
  central.writeUInt16LE(8,10);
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

function zipFixture(entries) {
  const localParts=[],centralParts=[];
  let localOffset=0;
  for (const [name,value] of Object.entries(entries)) {
    const filename=Buffer.from(name);
    const raw=Buffer.from(value);
    const packed=deflateRawSync(raw);
    const local=Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50,0);
    local.writeUInt16LE(20,4);
    local.writeUInt16LE(8,8);
    local.writeUInt32LE(packed.length,18);
    local.writeUInt32LE(raw.length,22);
    local.writeUInt16LE(filename.length,26);
    localParts.push(local,filename,packed);
    const central=Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50,0);
    central.writeUInt16LE(20,4);
    central.writeUInt16LE(20,6);
    central.writeUInt16LE(8,10);
    central.writeUInt32LE(packed.length,20);
    central.writeUInt32LE(raw.length,24);
    central.writeUInt16LE(filename.length,28);
    central.writeUInt32LE(localOffset,42);
    centralParts.push(central,filename);
    localOffset+=local.length+filename.length+packed.length;
  }
  const centralBytes=Buffer.concat(centralParts);
  const end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50,0);
  end.writeUInt16LE(Object.keys(entries).length,8);
  end.writeUInt16LE(Object.keys(entries).length,10);
  end.writeUInt32LE(centralBytes.length,12);
  end.writeUInt32LE(localOffset,16);
  return new Uint8Array(Buffer.concat([...localParts,centralBytes,end]));
}
function docxImageFixture() {
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/7XcAAAAASUVORK5CYII=','base64');
  const document='<w:document xmlns:w="urn:w" xmlns:a="urn:a" xmlns:r="urn:r"><w:body>'+
    '<w:p><w:r><w:t>实验六：函数</w:t></w:r></w:p>'+
    '<w:p><w:r><w:t>运行结果截图</w:t></w:r><w:r><w:drawing><a:blip r:embed="rId1"/></w:drawing></w:r></w:p>'+
    '</w:body></w:document>';
  const rels='<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/></Relationships>';
  return {bytes:zipFixture({
    'word/document.xml':document,
    'word/_rels/document.xml.rels':rels,
    'word/media/image1.png':png,
  }),png};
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
test('attachment discovery is scoped to visible question or student answer content',()=>{
  const html='<a href="https://d0.cldisk.com/unrelated.pdf">unrelated.pdf</a>'+
    '<div class="stuAnswerContent"><a href="https://d0.cldisk.com/file.pdf?sig=private">report.pdf</a>'+
    '<a href="https://d0.cldisk.com.evil.invalid/f.pdf">fake.pdf</a>'+
    '<a href="/mooc-ans/mooc2/work/submit">submit.pdf</a></div>';
  const files=findHomeworkAttachments(html,'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/view');
  assert.deepEqual(files.map(file=>file.name),['report.pdf']);
});
test('extracts DOCX embedded images as safe media with paragraph context',async()=>{
  const fixture=docxImageFixture();
  const file=await readAttachmentBytes(new Response(fixture.bytes),{name:'实验六.docx'});
  const result=await extractDocxImages(file,0,2);
  assert.equal(result.status,'ok');
  assert.equal(result.total,1);
  assert.equal(result.next_offset,null);
  assert.equal(result.items[0].paragraph_index,2);
  assert.equal(result.items[0].text_paragraph_number,2);
  assert.equal(result.items[0].context,'运行结果截图');
  assert.equal(result.items[0].status,'ok');
  assert.equal(result.images[0].mimeType,'image/png');
  assert.ok(Buffer.from(result.images[0].bytes).equals(fixture.png));
});
test('does not fetch external DOCX image relationships or expose SVG as an image block',async()=>{
  const fixture=docxImageFixture();
  const xml='<w:document xmlns:w="urn:w" xmlns:a="urn:a" xmlns:r="urn:r"><w:body>'+
    '<w:p><w:r><w:t>外部图片</w:t></w:r><a:blip r:embed="rIdExternal"/></w:p>'+
    '<w:p><w:r><w:t>SVG 图片</w:t></w:r><a:blip r:embed="rIdSvg"/></w:p>'+
    '</w:body></w:document>';
  const rels='<Relationships>'+
    '<Relationship Id="rIdExternal" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="https://example.invalid/image.png" TargetMode="External"/>'+
    '<Relationship Id="rIdSvg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image.svg"/>'+
    '</Relationships>';
  const bytes=zipFixture({
    'word/document.xml':xml,
    'word/_rels/document.xml.rels':rels,
    'word/media/image.svg':'<svg xmlns="http://www.w3.org/2000/svg"></svg>',
  });
  const file=await readAttachmentBytes(new Response(bytes),{name:'安全边界.docx'});
  const result=await extractDocxImages(file,0,2);
  assert.deepEqual(result.items.map(item=>item.status),['external_or_outside_media','unsupported_image_format']);
  assert.equal(result.images.length,0);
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
