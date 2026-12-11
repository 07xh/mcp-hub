import {pageStyle} from './page-style.mjs';
import {pageScript} from './page-script.mjs';

const icons = {
  campus: '<path d="m3 10 9-6 9 6M5 10h14v10H5zM10 20v-5h4v5M3 20h18"/>',
  calendar: '<rect x="4" y="6" width="16" height="14" rx="2"/><path d="M4 10h16M8 4v4m8-4v4m-8 6h2m4 0h2m-8 3h2"/>',
  clipboard: '<rect x="5" y="5" width="14" height="16" rx="2"/><path d="M9 3h6v4H9zM9 12h6m-6 4h6"/>',
  review: '<path d="M6 3h8l4 4v14H6zM14 3v5h4m-9 7 2 2 4-4"/>',
  progress: '<path d="M4 19h16M7 15v-3m5 3V8m5 7V4"/><circle cx="7" cy="8" r=".7"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M3 11h18"/>',
  notice: '<path d="M4 9v6h4l9 4V5L8 9Zm4 6 2 5m10-10 2-1m-2 5 2 1"/>',
  link: '<path d="m10 14 4-4m-6 7-1 1a3.5 3.5 0 0 1-5-5l4-4a3.5 3.5 0 0 1 5 0m2 6a3.5 3.5 0 0 0 5 0l4-4a3.5 3.5 0 0 0-5-5l-1 1" transform="translate(1 0) scale(.92 1)"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  chevron: '<path d="m7 10 5 5 5-5"/>',
};
const icon = name => '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' + icons[name] + '</svg>';

const features = [
  ['calendar', 'mint', '课程与课表', '查看课程、任课老师和指定教学周的课表。', '用校园通查一下我本周的课表，按星期整理。'],
  ['clipboard', 'amber', '作业与截止时间', '一次跨课程查待交作业和截止时间，也可查单门课程。', '用校园通列出我还有哪些作业待完成，并标出截止时间。'],
  ['review', 'lilac', '作业复盘', '回看已交作业的题目、本人作答、评分、已公布答案、互评状态及附件。', '用校园通查看我最近一份已批改的作业，整理错题和老师的评语。'],
  ['progress', 'blue', '章节与学习进度', '查看课程章节、任务点和完成情况。', '用校园通看看我有哪些课程的任务点还没完成。'],
  ['clock', 'rose', '考试安排', '查询本人的考试安排与当前状态。', '用校园通看我有哪些考试，按开考时间排序。'],
  ['folder', 'green', '课程资料与通知', '浏览课程资料目录、按文件名查找资料，或筛选学习通通知。', '用校园通查看我最近的未读学习通通知，并列出重点。'],
];

const featureCard = ([symbol, color, title, description, prompt]) => `
  <article class="feature-card">
    <span class="feature-icon ${color}">${icon(symbol)}</span>
    <h3>${title}</h3>
    <p>${description}</p>
    <button type="button" class="copy-button" data-copy-prompt="${prompt}" aria-label="${title}，复制示例问法">
      ${icon('copy')}<span>复制问法</span>
    </button>
    <p class="manual-prompt" tabindex="-1" hidden>${prompt}</p>
  </article>`;

export const page = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="校园通提供学习通只读查询，以及华水公开通知与校历查询。">
  <meta name="theme-color" content="#f6f7f2">
  <title>校园通 · 校园学习工作台</title>
  <style>${pageStyle}</style>
</head>
<body>
  <a class="skip-link" href="#main">跳到主要内容</a>
  <header class="site-header" id="top">
    <div class="shell header-inner">
      <a class="brand" href="#top"><span class="brand-mark">${icon('campus')}</span>校园通</a>
      <nav class="site-nav" aria-label="站点导航">
        <a href="#features">功能总览</a>
        <a href="#pending">待交作业</a>
        <a href="#campus">华水通知</a>
      </nav>
      <a class="button button-outline header-action" href="#connection-settings">${icon('link')}连接设置</a>
    </div>
  </header>

  <main class="shell" id="main">
    <section class="hero" aria-labelledby="hero-title">
      <div class="hero-copy">
        <p class="eyebrow">校园学习工作台</p>
        <h1 id="hero-title">课业与校园资讯，<br>随手可查。</h1>
        <p class="hero-description">在聊天里查课程、课表和作业，在这里查华水公开通知与校历。</p>
        <a class="button button-lime" href="#features">浏览功能</a>
      </div>
      <div class="hero-visual">
        <div class="hero-orbit" aria-hidden="true"></div>
        <div class="quick-card">
          <div class="quick-heading">
            <span class="quick-badge">${icon('campus')}</span>
            <div><h2>华水资讯</h2><p>华北水利水电大学</p></div>
          </div>
          <a class="quick-action" href="#campus">${icon('notice')}查学校通知</a>
          <a class="quick-action" href="#campus" id="calendar-shortcut">${icon('calendar')}看学校校历</a>
        </div>
      </div>
    </section>

    <section class="section" id="features" aria-labelledby="features-title">
      <div class="section-heading">
        <div><p class="eyebrow">学习通</p><h2 id="features-title">功能一览</h2></div>
        <p>复制示例问法，到启用了校园通的聊天中查询。</p>
      </div>
      <div class="feature-grid">${features.map(featureCard).join('')}</div>
      <p class="visually-hidden" id="copy-status" role="status"></p>
    </section>

    <section class="section" id="pending" aria-labelledby="pending-title">
      <div class="section-heading">
        <div><p class="eyebrow">学习通 · 只读</p><h2 id="pending-title">待交作业</h2></div>
        <p>按课程分页检查。截止时间可选，不会开始答题或提交。</p>
      </div>
      <div class="surface campus-panel">
        <form id="pending-query" class="notice-form">
          <div class="field"><label><input type="checkbox" id="pending-deadlines"> 同时查本页前 8 份的截止时间</label></div>
          <button type="submit" class="button button-primary" id="pending-start">查询待交作业</button>
        </form>
        <p id="pending-status" class="notice-status" role="status"></p>
        <ul id="pending-list" class="notice-list" aria-label="待交作业结果" aria-busy="false"></ul>
        <nav aria-label="待交作业分页">
          <button type="button" class="button button-outline" id="pending-next" hidden>下一组课程</button>
        </nav>
      </div>
    </section>

    <section class="section" id="campus" aria-labelledby="ncwu-title">
      <div class="section-heading">
        <div><p class="eyebrow">学校官网</p><h2 id="ncwu-title">华水公开通知</h2></div>
        <p>按来源或关键词筛选，查看公告正文与附件。</p>
      </div>
      <div class="surface campus-panel">
        <form id="ncwu-query" class="notice-form">
          <div class="field">
            <label for="ncwu-source">通知来源</label>
            <div class="select-wrap">
              <select id="ncwu-source">
                <option value="">全部栏目</option>
                <option value="school">学校官网</option>
                <option value="academic">教务处</option>
                <option value="student">学生工作处</option>
                <option value="jianghuai">江淮校区</option>
              </select>
              ${icon('chevron')}
            </div>
          </div>
          <div class="field">
            <label for="ncwu-keyword">关键词</label>
            <input id="ncwu-keyword" type="search" maxlength="150" placeholder="例如：考试、选课">
          </div>
          <button type="submit" class="button button-primary">查询通知</button>
          <button type="button" class="button button-outline" id="ncwu-calendar">${icon('calendar')}查看校历</button>
        </form>
        <p id="ncwu-status" class="notice-status" role="status"></p>
        <p class="notice-empty" id="ncwu-empty">${icon('notice')}选择栏目或输入关键词后查询，也可以直接查看全部栏目。</p>
        <div id="ncwu-results" aria-busy="false">
          <ul id="ncwu-list" class="notice-list" aria-label="通知结果"></ul>
          <nav id="ncwu-pages" class="pagination" aria-label="通知分页" hidden>
            <button type="button" class="button button-outline" id="ncwu-prev">上一页</button>
            <span id="ncwu-page"></span>
            <button type="button" class="button button-outline" id="ncwu-next">下一页</button>
          </nav>
        </div>
        <article id="ncwu-detail" class="notice-detail" aria-labelledby="ncwu-detail-title" hidden>
          <button type="button" class="button button-outline" id="ncwu-close">关闭详情</button>
          <div id="ncwu-detail-content"></div>
        </article>
      </div>
    </section>

    <section class="section" id="connection-settings" aria-labelledby="status-title">
      <div class="section-heading">
        <div><p class="eyebrow">学习通</p><h2 id="status-title">授权与连接</h2></div>
        <p>查看授权状态，并验证学习通会话。</p>
      </div>
      <div class="surface connection-panel">
        <dl class="connection-states">
          <div><dt>授权状态</dt><dd id="authorization">正在检查</dd></div>
          <div><dt>连接状态</dt><dd id="connection">尚未测试</dd></div>
        </dl>
        <button type="button" id="test" class="button button-primary">${icon('link')}测试学习通连接</button>
        <p id="result" role="status"></p>
        <details id="setup">
          <summary>如何配置授权</summary>
          <p>在当前 Site 的安全设置中配置 <code>ALLOWED_USER_IDS</code>，填入此站点提供的所有者 <code>oai-authenticated-user-id</code>。使用当前站点的 ID，邮箱、学习通 UID 和其他站点的 ID 均无法匹配。</p>
          <p>将 <code>CHAOXING_PHONE</code> 和 <code>CHAOXING_PASSWORD</code> 保存为站点密钥。重新部署后，回到这里测试连接。</p>
        </details>
      </div>
    </section>
  </main>
  <footer class="shell site-footer">
    <span>校园通 <span class="footer-divider">/</span> 只读查询</span>
    <a href="#top">回到顶部</a>
  </footer>
  <script>${pageScript}</script>
</body>
</html>`;
