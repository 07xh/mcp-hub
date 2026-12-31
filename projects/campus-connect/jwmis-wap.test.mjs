import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {
  md5,
  encodeWapParam,
  encodeWapParam2,
  decodeWapParam,
  parsePeriodSpec,
  listNcwuBuildings,
  listNcwuEmptyClassrooms,
  getJwmisSchedule,
  listJwmisExams,
} from './jwmis-wap.mjs';
import {createWorker} from './worker.mjs';

test('pure-JS md5 matches Node crypto md5 for ASCII and UTF-8', () => {
  for (const sample of ['', 'abc', 'flag=1&userType=STU&userId=123456789', '华北水利水电大学']) {
    const expected = createHash('md5').update(sample, 'utf8').digest('hex');
    assert.equal(md5(sample), expected);
  }
});

test('encodeWapParam and decodeWapParam round-trip for both even and odd 3-byte chunk counts', () => {
  // Even chunk count (ceil(36/3)=12 -> shift=0)
  const evenPlain = 'flag=1&userType=STU&userId=123456789';
  const evenEnc = encodeWapParam(evenPlain);
  assert.equal(decodeWapParam(evenEnc), evenPlain);

  // Odd chunk count (ceil(57/3)=19 -> shift=6)
  const oddPlain = 'usertype=STU&userId=10078_123456789&rq=2026-12-31&jxl=227';
  const oddEnc = encodeWapParam(oddPlain);
  assert.equal(decodeWapParam(oddEnc), oddPlain);

  // Non-multiple of 3 length (trailing 1 or 2 bytes)
  const tail1 = 'xxdm=10078&usertype=STU&userId=123456789';
  assert.equal(decodeWapParam(encodeWapParam(tail1)), tail1);
  const tail2 = 'xxdm=10078&usertype=STU&userId=12345678';
  assert.equal(decodeWapParam(encodeWapParam(tail2)), tail2);
});

test('encodeWapParam2 drops 0-indexed positions 2, 9, 16, 24 before second md5', () => {
  const plain = 'flag=1&userType=STU&userId=123456789';
  const m1 = createHash('md5').update(plain, 'utf8').digest('hex');
  const trimmed = [...m1].filter((_, idx) => ![2, 9, 16, 24].includes(idx)).join('');
  const expected = createHash('md5').update(trimmed, 'utf8').digest('hex');
  assert.equal(encodeWapParam2(plain), expected);
});

test('parsePeriodSpec handles single periods, ranges, and rejects invalid inputs', () => {
  assert.deepEqual(parsePeriodSpec('6-7'), [6, 7]);
  assert.deepEqual(parsePeriodSpec('1, 3-5, 10'), [1, 3, 4, 5, 10]);
  assert.throws(() => parsePeriodSpec('0-2'), /节次范围无效/);
  assert.throws(() => parsePeriodSpec('13'), /节次无效/);
  assert.throws(() => parsePeriodSpec('abc'), /无法识别节次格式/);
});

function createMockWapFetcher() {
  const calls = [];
  const fetcher = async (url, init) => {
    const body = new URLSearchParams(init.body);
    const param = body.get('param');
    const param2 = body.get('param2');
    const plain = decodeWapParam(param);
    assert.equal(param2, encodeWapParam2(plain), 'param2 signature must match decoded plain');
    calls.push({url, plain});

    if (url.endsWith('/GetJxlbyXQ.action')) {
      return Response.json({
        resultSet: [
          {dm: '01', mc: '二号楼', xqdm: '3', xqmc: '江淮校区'},
          {dm: '227', mc: '四号楼', xqdm: '3', xqmc: '江淮校区'},
          {dm: '0226', mc: '北院实验室', xqdm: '1', xqmc: '花园校区'},
        ],
      });
    }
    if (url.endsWith('/getJsxx.action')) {
      return Response.json({
        result: {
          zdjc: '12',
          jsxx: [
            {jsmc: '[江]四号楼4101', jsrl: '76', jslxdm: '14', jslxmc: '智慧教室', sfkx: '1,1,2,2,2,1,1,1,1,1,1,1'},
            {jsmc: '[江]四号楼4102', jsrl: '76', jslxdm: '14', jslxmc: '智慧教室', sfkx: '3,3,3,3,3,3,3,3,3,3,3,3'},
          ],
        },
      });
    }
    if (url.endsWith('/mycourseschedule.action')) {
      return Response.json({
        xn: '2026', xq: '0', maxzc: '19', zc: '18', qssj: '2026-12-28', jssj: '2027-01-03', maxjc: '12',
        week1: [{kcdm: '1500120001', kcmc: '体育1', xf: '1', rkjs: '王老师', jcxx: '6-7', skdd: '操场', skzs: '6-18周', skbjmc: '气排球', sftk: '0'}],
        week2: [], week3: [], week4: [], week5: [], week6: [], week7: [],
      });
    }
    if (url.endsWith('/getAllExam.action')) {
      return Response.json({
        result: [
          {kcmc: '[1000122201]高等数学A（1）', xf: '4.0', ksxz: '末考', khfs: '考试', lc: '19周', kssj: '2027-01-04(19周 星期一)10:10-12:10', ksdd: '江淮校区 四号楼 [江]四号楼4103', zwh: '25', xnxq: '20260', xnxqname: '2026-2027学年第一学期', bz: ''},
        ],
      });
    }
    return new Response('', {status: 404});
  };
  return {fetcher, calls};
}

test('jwmis-wap tools resolve building names, filter free periods, and parse schedule & exams', async () => {
  const {fetcher, calls} = createMockWapFetcher();
  const env = {NCWU_STUDENT_ID: '202600001'};

  const buildings = await listNcwuBuildings('jianghuai', fetcher, env);
  assert.equal(buildings.count, 2);
  assert.equal(buildings.items[0].code, '01');

  const rooms = await listNcwuEmptyClassrooms({building: '四号楼', campus: 'jianghuai', date: '2026-12-31', periods: '6-7'}, fetcher, env);
  assert.equal(rooms.building.code, '227');
  assert.equal(rooms.available_count, 1);
  assert.equal(rooms.items[0].name, '[江]四号楼4101');
  assert.deepEqual(rooms.items[0].free_periods, [1, 2, 6, 7, 8, 9, 10, 11, 12]);

  const schedule = await getJwmisSchedule({week: 18, term: '20260'}, fetcher, env);
  assert.equal(schedule.week, 18);
  assert.equal(schedule.days.length, 1);
  assert.equal(schedule.days[0].courses[0].course_name, '体育1');

  const exams = await listJwmisExams({term: '20260'}, fetcher, env);
  assert.equal(exams.count, 1);
  assert.equal(exams.items[0].seat, '25');

  assert.ok(calls.some(c => c.plain.includes('jxl=227')));
});

test('worker MCP endpoint serves jwmis tools without Chaoxing credentials and enforces NCWU_STUDENT_ID', async () => {
  const {fetcher} = createMockWapFetcher();
  const worker = createWorker(fetcher);
  const rpc = (body, env) => worker.fetch(new Request('https://campus.test/mcp', {
    method: 'POST',
    headers: {'content-type': 'application/json', 'oai-authenticated-user-id': 'owner-1'},
    body: JSON.stringify(body),
  }), env).then(r => r.json());

  // Missing NCWU_STUDENT_ID returns clean MCP error
  const missing = await rpc({jsonrpc: '2.0', id: 1, method: 'tools/call', params: {name: 'list_jwmis_exams', arguments: {}}}, {NCWU_OWNER_ID:'owner-1', ALLOWED_USER_IDS: 'owner-1'});
  assert.equal(missing.result.isError, true);
  assert.match(missing.result.content[0].text, /NCWU_STUDENT_ID/);

  // With NCWU_STUDENT_ID works without CHAOXING_PHONE/PASSWORD
  const ok = await rpc({jsonrpc: '2.0', id: 2, method: 'tools/call', params: {name: 'list_jwmis_exams', arguments: {}}}, {NCWU_OWNER_ID:'owner-1', ALLOWED_USER_IDS: 'owner-1', NCWU_STUDENT_ID: '202600001'});
  assert.equal(ok.result.isError, undefined);
  const payload = JSON.parse(ok.result.content[0].text);
  assert.equal(payload.items[0].seat, '25');
});

const student = {NCWU_STUDENT_ID:'test-0001'};
test('all four operations reject another allowed account and missing binding before fetch',async()=>{
  const {fetcher,calls}=createMockWapFetcher();
  const worker=createWorker(fetcher);
  for(const owner of ['owner-1',undefined]) {
    for(const name of ['list_ncwu_buildings','list_ncwu_empty_classrooms','get_jwmis_schedule','list_jwmis_exams']){
      const res=await worker.fetch(new Request('https://campus.test/mcp',{
        method:'POST',headers:{'content-type':'application/json','oai-authenticated-user-id':'other'},
        body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:name==='list_ncwu_empty_classrooms'?{building:'01'}:{}}})
      }),{...student,ALLOWED_USER_IDS:'owner-1,other',NCWU_OWNER_ID:owner});
      const result=(await res.json()).result;
      assert.equal(result.isError,true);
      assert.match(result.content[0].text,/绑定/);
    }
  }
  assert.equal(calls.length,0);
});
test('failed or truncated responses never look like empty results',async()=>{
  const bad=async()=>Response.json({success:false,result:[],resultSet:[]});
  await assert.rejects(listNcwuBuildings(null,bad,student),/不完整/);
  await assert.rejects(listJwmisExams({},bad,student),/不完整/);
  await assert.rejects(getJwmisSchedule({term:'20260'},async()=>Response.json({xn:'2026',xq:'0',zc:1,week1:[]}),student),/不完整/);
  await assert.rejects(listJwmisExams({},async()=>Response.json({}),student),/不完整/);
  assert.equal((await listJwmisExams({},async()=>Response.json({result:[]}),student)).count,0);
});
test('invalid inputs do not trigger network calls',async()=>{
  const {fetcher,calls}=createMockWapFetcher();
  await assert.rejects(listJwmisExams({term:'20269'},fetcher,student),/学期/);
  await assert.rejects(getJwmisSchedule({week:31},fetcher,student),/教学周/);
  await assert.rejects(listNcwuEmptyClassrooms({date:'2026-02-29',building:'01'},fetcher,student),/日期/);
  assert.equal(calls.length,0);
  assert.deepEqual(parsePeriodSpec('2 - 4，6'),[2,3,4,6]);
  assert.throws(()=>parsePeriodSpec(',,'),/有效节次/);
});
test('duplicate building names and cross-campus codes fail closed',async()=>{
  let calls=0;
  const fetcher=async()=>{
    calls++;
    return Response.json({resultSet:[{dm:'01',mc:'一号楼',xqdm:'1'},{dm:'02',mc:'一号楼',xqdm:'2'}]});
  };
  await assert.rejects(listNcwuEmptyClassrooms({building:'一号楼'},fetcher,student),/多个/);
  await assert.rejects(listNcwuEmptyClassrooms({building:'02',campus:'huayuan'},fetcher,student),/未找到/);
  assert.equal(calls,1);
});
test('incomplete room slots and mismatched teaching weeks cannot report availability',async()=>{
  const {fetcher}=createMockWapFetcher();
  await assert.rejects(getJwmisSchedule({term:'20260',week:1},fetcher,student),/不完整/);
  const short=(url,init)=>url.endsWith('/getJsxx.action')?Response.json({result:{zdjc:12,jsxx:[{jsmc:'101',sfkx:'1'}]}}):fetcher(url,init);
  await assert.rejects(listNcwuEmptyClassrooms({building:'01'},short,student),/不完整/);
});
test('stream without content-length still obeys size limit',async()=>{
  await assert.rejects(listJwmisExams({},async()=>new Response('x'.repeat(2097153)),student),/数据过大/);
});

test('binding status is scoped to the caller and never discloses IDs',async()=>{
  const worker=createWorker(()=>{throw new Error('unexpected fetch')});
  for(const id of ['owner-1','other']){
    const r=await worker.fetch(new Request('https://campus.test/mcp',{
      method:'POST',headers:{'content-type':'application/json','oai-authenticated-user-id':id},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'connection_status',arguments:{}}})
    }),{...student,ALLOWED_USER_IDS:'owner-1,other',NCWU_OWNER_ID:'owner-1'});
    const text=(await r.json()).result.content[0].text;
    assert.equal(JSON.parse(text).jwmis,id==='owner-1'?'bound':'unbound');
    assert.doesNotMatch(text,/owner-1|test-0001/);
  }
});
test('empty personal results carry an explicit verification notice',async()=>{
  const data={xn:'2026',xq:'0',zc:'18',result:[]};
  for(let i=1;i<=7;i++) data['week'+i]=[];
  for(const run of [getJwmisSchedule,listJwmisExams])
    assert.match((await run({term:'20260'},async()=>Response.json(data),student)).notice,/核对/);
});
