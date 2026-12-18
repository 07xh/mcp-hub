import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorker} from './worker.mjs';

function makeEnv(extra = {}) {
  return {
    CHAOXING_PHONE: 'mock-phone',
    CHAOXING_PASSWORD: 'mock-password',
    ALLOWED_USER_IDS: 'owner-1',
    MCP_BEARER_TOKEN: 'test-secret-token-value',
    MCP_BEARER_USER_ID: 'owner-bearer',
    ...extra,
  };
}

function postMcp(worker, body, headers = {}, env = makeEnv(), query = '') {
  return worker.fetch(new Request('https://campus.test/mcp' + query, {
    method: 'POST',
    headers: {'content-type': 'application/json', ...headers},
    body: JSON.stringify(body),
  }), env);
}

test('supports standard MCP initialize, notifications/initialized (202), ping, and legacy server/discover', async () => {
  const worker = createWorker(async () => assert.fail('unexpected upstream fetch'));

  const initRes = await postMcp(worker, {
    jsonrpc: '2.0', id: 1, method: 'initialize', params: {protocolVersion: '2025-03-26'},
  });
  assert.equal(initRes.status, 200);
  const initJson = await initRes.json();
  assert.equal(initJson.result.protocolVersion, '2025-03-26');
  assert.equal(initJson.result.serverInfo.name, 'xiaoyuantong');
  assert.deepEqual(initJson.result.capabilities, {tools: {}});

  const fallbackInit = await (await postMcp(worker, {
    jsonrpc: '2.0', id: 2, method: 'initialize', params: {protocolVersion: '2099-01-01'},
  })).json();
  assert.equal(fallbackInit.result.protocolVersion, '2025-03-26');

  const notifRes = await postMcp(worker, {jsonrpc: '2.0', method: 'notifications/initialized'});
  assert.equal(notifRes.status, 202);
  assert.equal(await notifRes.text(), '');

  const pingJson = await (await postMcp(worker, {jsonrpc: '2.0', id: 3, method: 'ping'})).json();
  assert.deepEqual(pingJson.result, {});

  const discoverJson = await (await postMcp(worker, {jsonrpc: '2.0', id: 4, method: 'server/discover'})).json();
  assert.deepEqual(discoverJson.result.supportedVersions, ['2026-07-28']);
});

test('authenticates Bearer token in constant time and fails closed when misconfigured', async () => {
  const worker = createWorker(async () => assert.fail('unexpected upstream fetch'));
  const callBody = {jsonrpc: '2.0', id: 10, method: 'tools/call', params: {name: 'connection_status', arguments: {}}};

  const okJson = await (await postMcp(worker, callBody, {authorization: 'Bearer test-secret-token-value'})).json();
  assert.equal(okJson.error, undefined);
  assert.equal(JSON.parse(okJson.result.content[0].text).authorization, 'configured');

  const badToken = await (await postMcp(worker, callBody, {authorization: 'Bearer wrong-token'})).json();
  assert.equal(badToken.error.code, -32001);

  const queryToken = await (await postMcp(worker, callBody, {}, makeEnv(), '?token=test-secret-token-value')).json();
  assert.equal(queryToken.error.code, -32001);

  const noIdentityEnv = makeEnv({ALLOWED_USER_IDS: '', MCP_BEARER_USER_ID: ''});
  const failClosed = await (await postMcp(worker, callBody, {authorization: 'Bearer test-secret-token-value'}, noIdentityEnv)).json();
  assert.equal(failClosed.error.code, -32001);

  const noTokenEnv = makeEnv({MCP_BEARER_TOKEN: ''});
  const disabledBearer = await (await postMcp(worker, callBody, {authorization: 'Bearer test-secret-token-value'}, noTokenEnv)).json();
  assert.equal(disabledBearer.error.code, -32001);
});

test('blocks unsubmitted /work/dowork reads by default to protect against creating Chaoxing attempts', async () => {
  const hitPaths = [];
  const worker = createWorker(async (target) => {
    const u = new URL(target);
    hitPaths.push(u.pathname);
    if (u.pathname === '/login') return new Response('login');
    if (u.pathname === '/fanyalogin') {
      return Response.json({status: true}, {headers: {'set-cookie': 'sid=1; Domain=.chaoxing.com; Path=/'}});
    }
    if (u.pathname === '/base') return new Response("var fid = '42'");
    if (u.pathname.endsWith('/courselistdata')) {
      return new Response('<a href="stucoursemiddle?courseid=1&clazzid=2&cpi=3"></a><span class="course-name" title="高等数学"></span>');
    }
    if (u.pathname === '/visit/stucoursemiddle') return new Response('<input id="workEnc" value="enc1">');
    if (u.pathname === '/mooc2/work/list') {
      return new Response('<li onclick="goTask(this);" data="https://mooc1.chaoxing.com/mooc-ans/mooc2/work/dowork?courseId=1&classId=2&workId=99"><p class="overHidden2">未交作业A</p><p class="status">未交</p></li>');
    }
    if (u.pathname.includes('dowork')) assert.fail('must not request dowork when ALLOW_UNSUBMITTED_DOWORK is unset');
    return new Response('unexpected', {status: 404});
  });

  const env = makeEnv();
  const qRes = await (await postMcp(worker, {
    jsonrpc: '2.0', id: 20, method: 'tools/call',
    params: {name: 'list_homework_questions', arguments: {course: '高等数学', index: 1}},
  }, {authorization: 'Bearer test-secret-token-value'}, env)).json();

  assert.equal(qRes.result.isError, undefined);
  const payload = JSON.parse(qRes.result.content[0].text);
  assert.equal(payload.question_access, 'not_exposed');
  assert.equal(payload.items.length, 0);
  assert.equal(hitPaths.some(p => p.includes('dowork')), false);
});

test('flags parser failure as partial coverage instead of falsely reporting zero pending homework', async () => {
  const worker = createWorker(async (target) => {
    const u = new URL(target);
    if (u.pathname === '/login') return new Response('login');
    if (u.pathname === '/fanyalogin') {
      return Response.json({status: true}, {headers: {'set-cookie': 'sid=1; Domain=.chaoxing.com; Path=/'}});
    }
    if (u.pathname === '/base') return new Response("var fid = '42'");
    if (u.pathname.endsWith('/courselistdata')) {
      return new Response(
        '<a href="stucoursemiddle?courseid=10&clazzid=2&cpi=3"></a><span class="course-name" title="异常页课程"></span>' +
        '<a href="stucoursemiddle?courseid=11&clazzid=2&cpi=3"></a><span class="course-name" title="真无作业课程"></span>'
      );
    }
    if (u.pathname === '/visit/stucoursemiddle') return new Response('<input id="workEnc" value="enc1">');
    if (u.pathname === '/mooc2/work/list') {
      if (u.searchParams.get('courseId') === '10') return new Response('<html><body><div>系统繁忙，页面结构变更</div></body></html>');
      return new Response('<html><body><div class="bottomList"><p>暂无作业</p></div></body></html>');
    }
    return new Response('', {status: 404});
  });

  const res = await (await postMcp(worker, {
    jsonrpc: '2.0', id: 30, method: 'tools/call',
    params: {name: 'list_pending_homework', arguments: {course_limit: 4}},
  }, {authorization: 'Bearer test-secret-token-value'})).json();

  assert.equal(res.result.isError, undefined);
  const data = JSON.parse(res.result.content[0].text);
  assert.equal(data.coverage, 'partial');
  assert.equal(data.courses[0].status, 'read_failed');
  assert.match(data.courses[0].error, /页面结构异常/);
  assert.equal(data.courses[1].status, 'checked');
  assert.equal(data.courses[1].pending_count, 0);
});
