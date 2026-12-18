import test from 'node:test';
import assert from 'node:assert/strict';
import {parseAttachment} from './attachments.mjs';
import {CampusPdfAssets} from './pdf-assets.mjs';
function sample(){
 const content='BT /F1 14 Tf 20 80 Td <4E2D65875B668F85> Tj ET';
 const parts=[
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Resources << /Font << /F1 4 0 R >> >> /Contents 6 0 R >>',
  '<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [5 0 R] >>',
  '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 4 >> /FontDescriptor 7 0 R >>',
  '<< /Length '+content.length+' >>\nstream\n'+content+'\nendstream',
  '<< /Type /FontDescriptor /FontName /STSong-Light /Flags 4 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 >>',
 ];
 let pdf='%PDF-1.4\n';
 const offsets=[0];
 for (const [i,part] of parts.entries()){
   offsets.push(pdf.length);pdf+=(i+1)+' 0 obj\n'+part+'\nendobj\n';
 }
 const xref=pdf.length;
 pdf+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(x=>String(x).padStart(10,'0')+' 00000 n \n').join('')+
   'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
 return new TextEncoder().encode(pdf);
}
test('Chinese PDF built-in CMap works entirely offline; short text is not OCR',async t=>{
 const loaded=[];
 const fetchAsset=CampusPdfAssets.prototype.fetch;
 t.mock.method(CampusPdfAssets.prototype,'fetch',function(request){loaded.push(request.filename);return fetchAsset.call(this,request);});
 t.mock.method(globalThis,'fetch',()=>assert.fail('PDF must not contact any external service'));
 const result=await parseAttachment({bytes:sample(),format:'pdf',name:'synthetic.pdf'},0,1);
 assert.equal(result.items[0].text,'中文学辅');
 assert.equal(result.items[0].status,'ok');
 assert.ok(loaded.includes('UniGB-UCS2-H.bcmap'));
 const outside=await parseAttachment({bytes:sample(),format:'pdf',name:'synthetic.pdf'},1,1);
 assert.equal(outside.status,'offset_out_of_range');
});
