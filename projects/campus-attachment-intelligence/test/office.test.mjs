import test from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { createOfficeZip, decodeOfficeXml, parseDocx, parsePptx, parseXlsx } from "../src/office.mjs";
import { normalizeAttachment } from "../src/index.mjs";
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) { crc ^= byte; for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1; }
  return (crc ^ 0xffffffff) >>> 0;
}
function zipFixture(entries) {
  const locals = [], centrals = []; let offset = 0;
  for (const [name, value] of Object.entries(entries)) {
    const filename = Buffer.from(name), raw = Buffer.from(value), packed = deflateRawSync(raw), crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(filename.length, 26);
    locals.push(local, filename, packed);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(packed.length, 20); central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(filename.length, 28); central.writeUInt32LE(offset, 42);
    centrals.push(central, filename); offset += local.length + filename.length + packed.length;
  }
  const centralBytes = Buffer.concat(centrals), localBytes = Buffer.concat(locals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(entries).length, 8); end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(centralBytes.length, 12); end.writeUInt32LE(localBytes.length, 16);
  return new Uint8Array(Buffer.concat([localBytes, centralBytes, end]));
}
test("DOCX preserves paragraph/table order and paginates", async () => {
  const bytes = zipFixture({"word/document.xml":"<w:document><w:body><w:p><w:r><w:t>前言</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>项目</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>结果</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p><w:r><w:t>结论</w:t></w:r></w:p></w:body></w:document>"});
  const first = await parseDocx(bytes, 0, 2);
  assert.equal(first.total, 3); assert.equal(first.items[0].text, "前言");
  assert.equal(first.items[1].kind, "table_row"); assert.deepEqual(first.items[1].cells, ["项目", "结果"]);
  assert.equal((await parseDocx(bytes, 2, 2)).items[0].text, "结论");
});
test("XLSX resolves shared/inline strings, formulas and worksheet names", async () => {
  const bytes = zipFixture({
    "[Content_Types].xml":"<Types/>",
    "xl/workbook.xml":'<workbook xmlns:r="urn:r"><sheets><sheet name="成绩表" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels":'<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/sharedStrings.xml":"<sst><si><t>姓名</t></si><si><r><t>课程</t></r><r><t>名称</t></r></si></sst>",
    "xl/worksheets/sheet1.xml":'<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>张三</t></is></c><c r="B2"><f>1+2</f><v>3</v></c></row></sheetData></worksheet>'
  });
  const result = await parseXlsx(bytes, 0, 1);
  assert.equal(result.total, 2); assert.equal(result.items[0].sheet, "成绩表");
  assert.deepEqual(result.items[0].cells.map(cell => cell.value), ["姓名", "课程名称"]);
  const next = await parseXlsx(bytes, 1, 1);
  assert.equal(next.items[0].cells[0].value, "张三"); assert.equal(next.items[0].cells[1].formula, "=1+2");
});
test("PPTX extracts slide text and table content", async () => {
  const bytes = zipFixture({
    "[Content_Types].xml":"<Types/>",
    "ppt/slides/slide1.xml":"<p:sld><a:p><a:r><a:t>实验报告</a:t></a:r></a:p><a:tbl><a:tr><a:tc><a:p><a:r><a:t>项目</a:t></a:r></a:p></a:tc><a:tc><a:p><a:r><a:t>结果</a:t></a:r></a:p></a:tc></a:tr></a:tbl></p:sld>",
    "ppt/slides/slide2.xml":"<p:sld><a:p><a:r><a:t>结论</a:t></a:r></a:p></p:sld>"
  });
  const result = await parsePptx(bytes, 0, 1);
  assert.equal(result.total, 2); assert.match(result.items[0].text, /实验报告/);
  assert.match(result.items[0].text, /项目 \| 结果/); assert.equal(result.items[0].table_count, 1);
});
test("normalizer retains Office parser source locators", () => {
  const docx = normalizeAttachment({fileName:"report.docx",items:[
    {number:1,kind:"paragraph",text:"前言"},{number:2,kind:"table_row",table:1,row:1,cells:["项目","结果"]}
  ]});
  assert.equal(docx.structure,"parsed-blocks"); assert.equal(docx.blocks[1].type,"TABLE");
  assert.equal(docx.blocks[1].source.kind,"table-row");
  const xlsx = normalizeAttachment({fileName:"scores.xlsx",items:[
    {number:1,sheet:"成绩",row:3,cells:[{ref:"A3",value:"张三"},{ref:"B3",value:"3",formula:"=1+2"}]}
  ]});
  assert.equal(xlsx.structure,"tabular"); assert.match(xlsx.blocks[0].rows[0][1],/B3=3 \(=1\+2\)/);
  const pptx = normalizeAttachment({fileName:"slides.pptx",items:[{number:4,text:"结论",image_count:1}]});
  assert.equal(pptx.structure,"slide-aware"); assert.equal(pptx.blocks[0].source.index,4);
  assert.equal(pptx.blocks[0].imageCount,1);
});
test("ZIP reader rejects path traversal and XML entity declarations", () => {
  assert.throws(() => createOfficeZip(zipFixture({"../outside.xml":"x"})), /非法文件路径/);
  assert.throws(() => decodeOfficeXml(new TextEncoder().encode('<!DOCTYPE x [<!ENTITY y "z">]><x>&y;</x>')), /不允许/);
});
