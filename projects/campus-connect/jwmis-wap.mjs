import {CampusError, parseJson} from './shared.mjs';

const WAP_BASE = 'https://jwmis.ncwu.edu.cn/hsjw//wap/';
const DEFAULT_KEY = '2tvnmg003nay';
const DEFAULT_SCHOOL_CODE = '10078';
const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';
const BUILDING_TTL = 30 * 60 * 1000;
const buildingCaches = new WeakMap();

export const campusCodes = {
  huayuan: {code: '1', name: '花园校区'},
  longzihu: {code: '2', name: '龙子湖校区'},
  jianghuai: {code: '3', name: '江淮校区'},
};

// Standard RFC 1321 MD5 (UTF-8) for Cloudflare Workers without Node crypto.
export function md5(input) {
  const bytes = new TextEncoder().encode(String(input));
  const bitLen = bytes.length * 8;
  const padLen = ((bytes.length + 8) >> 6) + 1;
  const words = new Uint32Array(padLen * 16);
  for (let i = 0; i < bytes.length; i++) words[i >> 2] |= bytes[i] << ((i % 4) * 8);
  words[bytes.length >> 2] |= 0x80 << ((bytes.length % 4) * 8);
  words[padLen * 16 - 2] = bitLen >>> 0;
  words[padLen * 16 - 1] = Math.floor(bitLen / 0x100000000);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  const s = [
    7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,
    5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,
    4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,
    6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21,
  ];
  const K = new Uint32Array(64);
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;

  for (let offset = 0; offset < words.length; offset += 16) {
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | ((~B) & D); g = i; }
      else if (i < 32) { F = (D & B) | ((~D) & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | (~D)); g = (7 * i) % 16; }
      const sum = (A + F + K[i] + words[offset + g]) >>> 0;
      A = D;
      D = C;
      C = B;
      B = (B + ((sum << s[i]) | (sum >>> (32 - s[i])))) >>> 0;
    }
    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  return [a0, b0, c0, d0].map(w => {
    let hex = '';
    for (let i = 0; i < 4; i++) hex += ((w >>> (i * 8)) & 0xff).toString(16).padStart(2, '0');
    return hex;
  }).join('');
}

function toBase36Chunk(num) {
  if (num === 0) return '000000';
  let n = num;
  let out = '';
  while (n > 0) {
    out = ALPHABET[n % 36] + out;
    n = Math.floor(n / 36);
  }
  return out.padStart(6, '0');
}

export function encodeWapParam(plain, key = DEFAULT_KEY) {
  const L = key.length;
  const shift = (Math.ceil(plain.length / 3) * 6) % L;
  let dec = '';
  for (let i = 0; i < plain.length; i++) {
    const val = plain.charCodeAt(i) + key.charCodeAt(i % L) + shift;
    dec += String(val).padStart(3, '0');
  }
  let out = '';
  for (let i = 0; i < dec.length; i += 9) {
    out += toBase36Chunk(Number.parseInt(dec.slice(i, i + 9), 10));
  }
  return out;
}

export function encodeWapParam2(plain) {
  const first = md5(plain);
  let filtered = '';
  for (let i = 0; i < first.length; i++) {
    if (i !== 2 && i !== 9 && i !== 16 && i !== 24) filtered += first[i];
  }
  return md5(filtered);
}

export function decodeWapParam(encoded, key = DEFAULT_KEY) {
  const bytes = [];
  for (let i = 0; i < encoded.length; i += 6) {
    const val = Number.parseInt(encoded.slice(i, i + 6), 36);
    const s = String(val).padStart(9, '0');
    const trio = [Number(s.slice(0, 3)), Number(s.slice(3, 6)), Number(s.slice(6, 9))];
    if (i + 6 >= encoded.length) {
      for (const b of trio) if (b !== 0) bytes.push(b);
    } else {
      bytes.push(...trio);
    }
  }
  const L = key.length;
  const shift = (Math.ceil(bytes.length / 3) * 6) % L;
  return bytes.map((b, i) => String.fromCharCode(b - key.charCodeAt(i % L) - shift)).join('');
}

function requireStudentId(env) {
  const id = typeof env?.NCWU_STUDENT_ID === 'string' ? env.NCWU_STUDENT_ID.trim() : '';
  if (!/^[0-9A-Za-z_-]{4,32}$/.test(id)) {
    throw new CampusError('请在 Sites 安全设置中配置 NCWU_STUDENT_ID（学号），才能查询青果教务直连数据。');
  }
  return id;
}

function schoolCode(env) {
  const code = typeof env?.NCWU_SCHOOL_CODE === 'string' ? env.NCWU_SCHOOL_CODE.trim() : '';
  if (code && !/^\d{4,10}$/.test(code)) throw new CampusError('学校代码配置无效。');
  return code || DEFAULT_SCHOOL_CODE;
}

function beijingToday() {
  const now = new Date(Date.now() + 8 * 3600 * 1000);
  return now.toISOString().slice(0, 10);
}

function defaultTerm() {
  const now = new Date(Date.now() + 8 * 3600 * 1000);
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1;
  if (month >= 8) return `${year}0`;
  if (month === 1) return `${year - 1}0`;
  return `${year - 1}1`;
}

async function postWap(action, plain, fetcher) {
  const body = new URLSearchParams({
    param: encodeWapParam(plain),
    param2: encodeWapParam2(plain),
  }).toString();
  let response;
  try {
    response = await fetcher(WAP_BASE + action, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'user-agent': 'Mozilla/5.0 (Linux; U; Android 2.2; en-us; Nexus One Build/FRF91) AppleWebKit/533.1 (KHTML, like Gecko) Version/4.0 Mobile Safari/533.1',
      },
      body,
      signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(9000) : undefined,
    });
  } catch (error) {
    if (error instanceof CampusError) throw error;
    throw new CampusError('暂时无法连接青果教务移动接口，请稍后重试。');
  }
  if (!response.ok) throw new CampusError(`青果教务接口返回 HTTP ${response.status}。`);
  const len = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(len) && len > 2 * 1024 * 1024) throw new CampusError('青果教务接口返回数据过大。');
  const reader = response.body?.getReader();
  ensure(reader);
  const decoder = new TextDecoder();
  let size = 0, content = '';
  try {
    while (true) {
      const {value,done} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2 * 1024 * 1024) {
        await reader.cancel();
        throw new CampusError('青果教务接口返回数据过大。');
      }
      content += decoder.decode(value,{stream:true});
    }
  } catch (error) {
    if (error instanceof CampusError) throw error;
    throw new CampusError('青果教务响应中断，请稍后重试。');
  } finally { reader.releaseLock(); }
  const data = parseJson((content + decoder.decode()).trim(), '青果教务接口');
  ensure(data && typeof data === 'object' && !Array.isArray(data) &&
    ![false,0,'0','false'].includes(data.success) && !data.error &&
    !['error','failed','fail','401','403','500'].includes(String(data.status).toLowerCase()) &&
    !['401','403','500'].includes(String(data.code)));
  return data;
}

function ensure(ok) {
  if (!ok) throw new CampusError('青果教务查询失败或数据不完整，无法确认结果。');
}
function rows(value,field) {
  ensure(Array.isArray(value) && value.every(r=>typeof r?.[field]==='string' && r[field].trim()));
  return value;
}
function checkTerm(term) {
  if (!/^\d{4}[01]$/.test(term)) throw new CampusError('学期码应为四位学年及 0 或 1。','invalid_argument');
}

async function loadBuildings(fetcher, env) {
  const studentId = requireStudentId(env);
  const code = schoolCode(env);
  const cacheKey = `${code}:${studentId}`;
  let cache = buildingCaches.get(fetcher);
  if (!cache) {
    cache = new Map();
    buildingCaches.set(fetcher, cache);
  }
  const saved = cache.get(cacheKey);
  if (saved && Date.now() - saved.ts < BUILDING_TTL) return saved.items;

  const data = await postWap('GetJxlbyXQ.action', `flag=1&userType=STU&userId=${studentId}`, fetcher);
  const raw = rows(data.resultSet,'mc');
  const items = raw.map(row => ({
    code: String(row.dm ?? '').trim(),
    name: String(row.mc ?? '').trim(),
    campus_code: String(row.xqdm ?? '').trim(),
    campus: String(row.xqmc ?? '').trim(),
   }));
  ensure(items.every(b=>/^[0-9A-Za-z_-]{1,16}$/.test(b.code) && b.campus_code));

  cache.set(cacheKey, {ts: Date.now(), items});
  if (cache.size > 16) cache.delete(cache.keys().next().value);
  return items;
}

export async function listNcwuBuildings(campus, fetcher, env) {
  const all = await loadBuildings(fetcher, env);
  const target = campus ? campusCodes[campus] : null;
  const items = target ? all.filter(b => b.campus_code === target.code) : all;
  return {
    source: 'jwmis.ncwu.edu.cn',
    campus: target ? target.name : '全部校区',
    count: items.length,
    items,
  };
}

export function parsePeriodSpec(spec, maxPeriod = 12) {
  if (!spec) return [];
  const result = new Set();
  for (const part of String(spec).replace(/\s*([-~至])\s*/g,'$1').split(/[,，\s]+/).filter(Boolean)) {
    const range = /^(\d{1,2})\s*[-~至]\s*(\d{1,2})$/.exec(part);
    if (range) {
      const start = Number(range[1]);
      const end = Number(range[2]);
      if (start < 1 || end > maxPeriod || start > end) {
        throw new CampusError(`节次范围无效：${part}（有效范围 1-${maxPeriod}）。`, 'invalid_argument');
      }
      for (let p = start; p <= end; p++) result.add(p);
    } else if (/^\d{1,2}$/.test(part)) {
      const p = Number(part);
      if (p < 1 || p > maxPeriod) {
        throw new CampusError(`节次无效：${part}（有效范围 1-${maxPeriod}）。`, 'invalid_argument');
      }
      result.add(p);
    } else {
      throw new CampusError(`无法识别节次格式：${part}，请使用如 "6-7" 或 "1,2"。`, 'invalid_argument');
    }
  }
  if (!result.size) throw new CampusError('请选择有效节次。','invalid_argument');
  return [...result].sort((a, b) => a - b);
}

export async function listNcwuEmptyClassrooms(args, fetcher, env) {
  const studentId = requireStudentId(env);
  const code = schoolCode(env);
  const date = args.date || beijingToday();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date) {
    throw new CampusError('日期格式无效，请使用 YYYY-MM-DD。', 'invalid_argument');
  }

  const allBuildings = await loadBuildings(fetcher, env);
  const campusInfo = args.campus ? campusCodes[args.campus] : null;
  const scoped = campusInfo ? allBuildings.filter(b => b.campus_code === campusInfo.code) : allBuildings;
  const query = args.building.trim();
  let matches = scoped.filter(b => b.code === query);
  if (!matches.length) matches = scoped.filter(b => b.name === query);
  if (!matches.length && !/^[0-9A-Za-z_-]+$/.test(query)) matches = scoped.filter(b => b.name.includes(query));
  if (matches.length > 1) throw new CampusError('匹配到多个教学楼，请指定校区或使用教学楼编号。','invalid_argument');
  const [matched] = matches;
  const buildingCode = matched?.code;
  if (!buildingCode) {
    throw new CampusError(`未找到教学楼“${query}”，请先调用 list_ncwu_buildings 查看可用教学楼。`, 'invalid_argument');
  }

  const plain = `usertype=STU&userId=${code}_${studentId}&rq=${date}&jxl=${buildingCode}`;
  const data = await postWap('getJsxx.action', plain, fetcher);
  const maxPeriod = Number(data?.result?.zdjc);
  ensure(Number.isInteger(maxPeriod) && maxPeriod>0 && maxPeriod<=99);
  const requestedPeriods = parsePeriodSpec(args.periods, maxPeriod);
  const rawRooms = rows(data.result.jsxx,'jsmc');

  const rooms = rawRooms.map(r => {
    const slots = String(r.sfkx ?? '').split(',').map(s => s.trim());
    ensure(slots.length===maxPeriod && slots.every(v=>/^[0123]$/.test(v)));
    const freePeriods = [];
    const busyPeriods = [];
    for (let i = 0; i < slots.length; i++) {
      if (slots[i] === '1') freePeriods.push(i + 1);
      else if (slots[i]) busyPeriods.push(i + 1);
    }
    const freeSet = new Set(freePeriods);
    const availableForRequested = requestedPeriods.length
      ? requestedPeriods.every(p => freeSet.has(p))
      : freePeriods.length > 0;
    return {
      name: String(r.jsmc ?? '').trim(),
      capacity: r.jsrl ? Number(r.jsrl) : null,
      room_type: String(r.jslxmc ?? '').trim() || null,
      free_periods: freePeriods,
      busy_periods: busyPeriods,
      available: availableForRequested,
    };
  });

  const filtered = args.only_available === false ? rooms : rooms.filter(r => r.available);
  return {
    source: 'jwmis.ncwu.edu.cn',
    date,
    building: matched ? {code: matched.code, name: matched.name, campus: matched.campus} : {code: buildingCode},
    max_period: maxPeriod,
    requested_periods: requestedPeriods,
    total_rooms: rooms.length,
    available_count: rooms.filter(r => r.available).length,
    items: filtered,
  };
}

export async function getJwmisSchedule(args, fetcher, env) {
  const studentId = requireStudentId(env);
  const term = args.term || defaultTerm();
  checkTerm(term);
  if (args.week !== undefined && (!Number.isInteger(args.week) || args.week<1 || args.week>30))
    throw new CampusError('教学周应为 1 至 30。','invalid_argument');
  const weekPart = args.week ? String(args.week) : '';
  const plain = `jsdm=&week=${weekPart}&xnxq=${term}&usertype=STU&userid=${studentId}&bjdm=`;
  const data = await postWap('mycourseschedule.action', plain, fetcher);

  ensure(String(data.xn)+String(data.xq)===term && Number.isInteger(Number(data.zc)) &&
    Number(data.zc)>0 && (!args.week || Number(data.zc)===args.week));
  const days = [];
  for (let d = 1; d <= 7; d++) {
    const list = rows(data['week'+d],'kcmc');
    if (!list.length) continue;
    days.push({
      day_of_week: d,
      courses: list.map(c => ({
        course_code: String(c.kcdm ?? '').trim(),
        course_name: String(c.kcmc ?? '').trim(),
        teacher: String(c.rkjs ?? '').trim(),
        periods: String(c.jcxx ?? '').trim(),
        location: String(c.skdd ?? '').trim() || null,
        weeks: String(c.skzs ?? '').trim(),
        credits: c.xf ? Number(c.xf) : null,
        class_note: String(c.skbjmc ?? '').trim() || null,
        cancelled: String(c.sftk) === '1',
      })),
    });
  }

  return {
    source: 'jwmis.ncwu.edu.cn',
    term: `${data?.xn ?? term.slice(0, 4)}${data?.xq ?? term.slice(4)}`,
    week: data?.zc ? Number(data.zc) : (args.week ?? null),
    max_week: data?.maxzc ? Number(data.maxzc) : null,
    week_start: data?.qssj || null,
    week_end: data?.jssj || null,
    ...(days.length ? {} : {notice:'青果返回空课表，尚不能确认本周无课，请核对学期、学号和教务系统。'}),
    days,
  };
}

export async function listJwmisExams(args, fetcher, env) {
  const studentId = requireStudentId(env);
  const code = schoolCode(env);
  if (args.term) checkTerm(args.term);
  const plain = `xxdm=${code}&usertype=STU&userId=${studentId}`;
  const data = await postWap('getAllExam.action', plain, fetcher);
  const raw = rows(data.result,'kcmc');
  let items = raw.map(e => ({
    course: String(e.kcmc ?? '').trim(),
    credits: e.xf ? Number(e.xf) : null,
    exam_type: String(e.ksxz ?? '').trim() || null,
    assessment: String(e.khfs ?? '').trim() || null,
    week_range: String(e.lc ?? '').trim() || null,
    time: String(e.kssj ?? '').trim() || null,
    location: String(e.ksdd ?? '').trim() || null,
    seat: String(e.zwh ?? '').trim() || null,
    term: String(e.xnxq ?? '').trim() || null,
    term_name: String(e.xnxqname ?? '').trim() || null,
    note: String(e.bz ?? '').trim() || null,
  }));
  if (args.term) {
    ensure(items.every(item=>item.term));
    items = items.filter(item => item.term === args.term);
  }
  return {
    source: 'jwmis.ncwu.edu.cn',
    ...(items.length ? {} : {notice:'青果未返回匹配的考试记录，请核对学号、筛选学期和教务系统。'}),
    count: items.length,
    items,
  };
}
