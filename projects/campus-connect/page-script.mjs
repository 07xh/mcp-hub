export const pageScript = `
const byId = id => document.getElementById(id);
const connectionButton = byId('test');
const connectionResult = byId('result');
const connectionLabels = {
  configured: '已配置', verified: '已验证', missing: '待配置', untested: '尚未测试',
  pending: '测试中', connected: '已连接', failed: '连接失败', unknown: '暂不可用',
};

function setConnectionState(id, state) {
  const value = byId(id);
  value.textContent = connectionLabels[state] || connectionLabels.unknown;
  value.dataset.state = state || 'unknown';
}

async function updateConnection(verify) {
  connectionButton.disabled = true;
  connectionResult.dataset.error = 'false';
  if (verify) {
    setConnectionState('connection', 'pending');
    connectionResult.textContent = '正在验证学习通会话…';
  }
  try {
    const response = await fetch(verify ? '/api/test' : '/api/status', {method: verify ? 'POST' : 'GET'});
    const data = await response.json();
    setConnectionState('authorization', data.authorization);
    setConnectionState('connection', data.connection || 'failed');
    connectionResult.dataset.error = String(!response.ok);
    connectionResult.textContent = data.error || (verify && response.ok ? '学习通已确认登录会话。' : '');
  } catch {
    if (!verify) setConnectionState('authorization', 'unknown');
    setConnectionState('connection', 'failed');
    connectionResult.dataset.error = 'true';
    connectionResult.textContent = '无法读取连接状态，请重试。';
  } finally {
    connectionButton.disabled = false;
  }
}
connectionButton.addEventListener('click', () => updateConnection(true));
updateConnection(false);

for (const button of document.querySelectorAll('[data-copy-prompt]')) {
  const label = button.querySelector('span');
  const manual = button.nextElementSibling;
  let resetLabel;
  button.addEventListener('click', async () => {
    const status = byId('copy-status');
    status.textContent = '';
    try {
      await navigator.clipboard.writeText(button.dataset.copyPrompt);
      manual.hidden = true;
      clearTimeout(resetLabel);
      label.textContent = '已复制';
      status.textContent = '已复制示例问法。';
      resetLabel = setTimeout(() => { label.textContent = '复制问法'; }, 2000);
    } catch {
      clearTimeout(resetLabel);
      label.textContent = '复制问法';
      manual.hidden = false;
      manual.focus();
      status.textContent = '无法自动复制，可以手动复制显示的问法。';
    }
  });
}

const ncwu = id => byId('ncwu-' + id);
const detail = ncwu('detail');
const noticeStatus = ncwu('status');
let appliedFilters;
let noticePage = 1;
let nextPage;
let activeRequest;
let detailTrigger;

function showNoticeStatus(message, error = false) {
  noticeStatus.textContent = message;
  noticeStatus.dataset.error = String(error);
}

function renderNoticeList(data, filters) {
  const sources = new Map(data.sources.map(source => [source.source, source.name]));
  const errors = data.sources.filter(source => source.error).map(source => source.name + '：' + source.error);
  const rows = data.items.map(item => {
    const row = document.createElement('li');
    const content = document.createElement('div');
    const open = document.createElement('button');
    open.type = 'button';
    open.textContent = item.title;
    open.addEventListener('click', () => loadNcwu('detail', {url: item.url, trigger: open}));
    content.append(open);
    if (item.summary) {
      const summary = document.createElement('p');
      summary.textContent = item.summary;
      content.append(summary);
    }
    const meta = document.createElement('span');
    meta.className = 'notice-meta';
    meta.textContent = [sources.get(item.source), item.date || item.month_day].filter(Boolean).join(' · ');
    row.append(content, meta);
    return row;
  });
  ncwu('list').replaceChildren(...rows);
  const count = rows.length ? '本页 ' + rows.length + ' 条通知。' : '本页没有符合条件的通知。';
  const filterLabel = [sources.get(filters.source), filters.keyword && '“' + filters.keyword + '”'].filter(Boolean).join(' · ');
  showNoticeStatus([filterLabel, count, ...errors].filter(Boolean).join(' '), errors.length > 0);
  appliedFilters = filters;
  noticePage = data.page;
  nextPage = data.next_page;
  ncwu('page').textContent = '第 ' + noticePage + ' 页';
  ncwu('pages').hidden = noticePage === 1 && !nextPage;
}

function renderNoticeDetail(data) {
  const heading = document.createElement('h3');
  heading.id = 'ncwu-detail-title';
  heading.tabIndex = -1;
  heading.textContent = data.title;
  const body = document.createElement('p');
  body.textContent = data.body || '官网正文主要由附件提供。';
  const links = document.createElement('ul');
  links.className = 'attachment-list';
  links.setAttribute('aria-label', '官网附件');
  for (const file of data.attachments) {
    const li = document.createElement('li');
    const link = document.createElement('a');
    link.href = file.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = file.name;
    li.append(link);
    links.append(li);
  }
  ncwu('detail-content').replaceChildren(heading, body);
  if (links.childElementCount) ncwu('detail-content').append(links);
  if (data.truncated && data.url) {
    const link = document.createElement('a');
    link.href = data.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = '在学校官网查看完整正文';
    ncwu('detail-content').append(link);
  }
  return heading;
}

function setNoticeLoading(loading) {
  ncwu('results').setAttribute('aria-busy', String(loading));
  ncwu('prev').disabled = loading || noticePage <= 1;
  ncwu('next').disabled = loading || !nextPage;
}

async function loadNcwu(mode, {page = 1, filters, url, trigger} = {}) {
  activeRequest?.abort();
  const request = new AbortController();
  activeRequest = request;
  const params = new URLSearchParams({mode});
  if (mode === 'list') {
    params.set('page', page);
    if (filters.source) params.set('source', filters.source);
    if (filters.keyword) params.set('keyword', filters.keyword);
  } else if (url) {
    params.set('url', url);
  }
  detail.hidden = true;
  ncwu('empty').hidden = true;
  showNoticeStatus(mode === 'calendar' ? '正在读取教务处校历…' : '正在读取学校官网…');
  setNoticeLoading(true);
  try {
    const response = await fetch('/api/ncwu?' + params, {signal: request.signal});
    const data = await response.json();
    if (request.signal.aborted) return;
    if (!response.ok || data.error) {
      showNoticeStatus(data.error || '官网读取失败，请重试。', true);
      return;
    }
    if (mode === 'list') {
      renderNoticeList(data, filters);
    } else {
      const heading = renderNoticeDetail(data);
      detailTrigger = trigger;
      detail.hidden = false;
      showNoticeStatus('');
      if (document.activeElement === trigger || (trigger === byId('calendar-shortcut') && location.hash === '#campus' && document.activeElement === document.body)) {
        heading.focus();
      }
    }
  } catch {
    if (!request.signal.aborted) showNoticeStatus('官网读取失败，请重试。', true);
  } finally {
    if (!request.signal.aborted) setNoticeLoading(false);
  }
}

ncwu('query').addEventListener('submit', event => {
  event.preventDefault();
  loadNcwu('list', {filters: {source: ncwu('source').value, keyword: ncwu('keyword').value.trim()}});
});
ncwu('calendar').addEventListener('click', event => loadNcwu('calendar', {trigger: event.currentTarget}));
byId('calendar-shortcut').addEventListener('click', event => loadNcwu('calendar', {trigger: event.currentTarget}));
ncwu('prev').addEventListener('click', () => loadNcwu('list', {page: noticePage - 1, filters: appliedFilters}));
ncwu('next').addEventListener('click', () => loadNcwu('list', {page: nextPage, filters: appliedFilters}));
ncwu('close').addEventListener('click', () => {
  detail.hidden = true;
  const target = detailTrigger === byId('calendar-shortcut') ? ncwu('calendar') : detailTrigger;
  target?.focus();
});

const pending = id => byId('pending-' + id);
let nextCourse = null;
let deadlineFilter = false;
let pendingBusy = false;
const deadlineLabels = {
  not_checked:'截止时间未查', not_checked_readonly:'未打开作答页，未核实截止时间', not_exposed:'学习通未显示截止时间',
  read_failed:'截止时间读取失败', rate_limited:'上游限流，截止时间未取得',
};
async function loadPending(offset) {
  if (pendingBusy) return;
  pendingBusy = true;
  pending('start').disabled = pending('next').disabled = true;
  pending('list').setAttribute('aria-busy','true');
  pending('status').dataset.error = 'false';
  pending('status').textContent = '正在查看本组课程的待交作业…';
  try {
    const params = new URLSearchParams({course_offset:String(offset), include_deadlines:deadlineFilter?'1':'0'});
    const response = await fetch('/api/pending-homework?' + params.toString());
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || '不能读取作业，请重试。');
    const rows = data.items.map(item => {
      const row = document.createElement('li');
      const content = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = item.title;
      const meta = document.createElement('p');
      meta.textContent = [item.course, item.status, item.deadline ? '截止 ' + item.deadline + '（北京时间）' :
        (deadlineLabels[item.deadline_status] || '截止时间未知')].join(' · ');
      content.append(title,meta);
      row.append(content);
      return row;
    });
    pending('list').replaceChildren(...rows);
    const checked = data.courses.filter(x=>x.status==='checked').length;
    const gaps = data.courses.filter(x=>x.status!=='checked' || x.truncated || x.unknown_status_count>0).map(x=>x.course || '未命名课程');
    pending('status').textContent = '已检查本组 ' + checked + '/' + data.courses.length + ' 门课程。' +
      (rows.length ? '显示 ' + rows.length + ' 份待交作业。' : data.page_coverage==='partial' ? '这页没有确认到待交作业，不能据此判断为零。' : '已查课程未发现待交作业。') +
      (gaps.length ? ' 结果不全：' + gaps.join('、') + '。' : '') + (data.next_course_offset!==null ? ' 还有课程未检查。' : '');
    nextCourse = data.next_course_offset;
    pending('next').hidden = nextCourse===null;
  } catch (error) {
    pending('status').dataset.error = 'true';
    pending('status').textContent = '本次查询失败。' + (error.message || '请重试。');
  } finally {
    pendingBusy = false;
    pending('start').disabled = pending('next').disabled = false;
    pending('list').setAttribute('aria-busy','false');
  }
}
pending('query').addEventListener('submit', event => {
  event.preventDefault();
  if (pendingBusy) return;
  deadlineFilter = pending('deadlines').checked;
  nextCourse = null;
  pending('next').hidden = true;
  pending('list').replaceChildren();
  loadPending(0);
});
pending('next').addEventListener('click', () => {
  if (nextCourse!==null) loadPending(nextCourse);
});
`;
