// Adapted from bilibili-learning-mcp 0.1.0 (07xh, MIT). See LICENSE and NOTICE.md.
const decoder = new TextDecoder();
function readFields(bytes, visit) {
  let offset = 0;
  function integer() {
    let value = 0n;
    for (let i = 0; i < 10 && offset < bytes.length; i++) {
      const byte = bytes[offset++];
      if (i === 9 && byte > 1) break;
      value |= BigInt(byte & 127) << BigInt(i * 7);
      if (byte < 128) return value;
    }
    throw new Error('Invalid protobuf varint');
  }
  while (offset < bytes.length) {
    const tag = integer();
    const field = Number(tag >> 3n), wire = Number(tag & 7n);
    if (!field || field > 0x1fffffff) throw new Error('Invalid protobuf field');
    if (wire === 0) { visit(field, wire, integer()); continue; }
    const size = wire === 2 ? Number(integer()) : wire === 1 ? 8 : wire === 5 ? 4 : -1;
    if (size < 0 || size > bytes.length - offset) throw new Error('Invalid protobuf length or wire type');
    const value = bytes.subarray(offset, offset + size);
    offset += size;
    visit(field, wire, value);
  }
}
export function parseSubtitleMetadata(bytes) {
  const subtitles=[];
  let hasData=false;
  readFields(bytes,(field,wire,data)=>{
    if (field!==1 || wire!==2) return;
    hasData=true;
    readFields(data,(key,kind,trackBytes)=>{
      if (key!==3 || kind!==2 || subtitles.length>=100) return;
      const track={};
      const names={2:'id_str',3:'lan',4:'lan_doc',5:'subtitle_url'};
      readFields(trackBytes,(tag,type,value)=>{
        if (tag===1 && type===0) track.id_str ??= value.toString();
        if (type===2 && names[tag]) track[names[tag]]=decoder.decode(value);
      });
      subtitles.push(track);
    });
  });
  if (!hasData) throw new Error('Missing protobuf subtitle data');
  return {subtitle:{subtitles}};
}
export function parseDanmaku(bytes, limit) {
  const items = [], unknown = new Set();
  const diagnostics = {buffer_size:bytes.length,outer_elements:0,parse_errors:0,unknown_outer_fields:0,unknown_inner_fields:[],warning:null};
  let count = 0;
  try {
    readFields(bytes,(field,wire,value)=>{
      if (field !== 1 || wire !== 2) { diagnostics.unknown_outer_fields++; return; }
      diagnostics.outer_elements++;
      const item = {progress_ms:0,text:'',color:0xffffff,mode:null,font_size:null,danmaku_id:null,created_at:null,weight:null};
      const names = {1:'danmaku_id',2:'progress_ms',3:'mode',4:'font_size',5:'color',8:'created_at',9:'weight'};
      try {
        readFields(value,(key,type,data)=>{
          if (key === 7 && type === 2) item.text = decoder.decode(data).slice(0,500);
          else if (key === 6 && type === 2) return;
          else if (names[key] && type === 0) item[names[key]] = data <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(data) : data.toString();
          else if (unknown.size < 100) unknown.add(key);
        });
        if (item.text && count++ < limit) items.push(item);
      } catch { diagnostics.parse_errors++; }
    });
  } catch { diagnostics.parse_errors++; }
  diagnostics.unknown_inner_fields = [...unknown].sort((a,b)=>a-b);
  if (diagnostics.parse_errors) diagnostics.warning = '部分弹幕数据损坏或格式不支持。';
  else if (bytes.length && !items.length) diagnostics.warning = '未从该分段识别到弹幕。';
  return {items,diagnostics,truncated:count>limit};
}
