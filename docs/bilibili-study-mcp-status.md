# B站学习助手状态与验收记录

更新日期：2026-12-11

本项目有两条不同的交付线：已部署的 ChatGPT 私有 Site Worker，以及独立维护的 Python MCP 仓库。二者不能混写成同一个版本。

## 一、线上私有 Site

- 生产运行 Worker v14（私有源码提交 `4e6c1a5`），有 20 项工具。25 项测试和构建通过。v14 增加上游拒绝及连接失败诊断，发布后公开视频页仍返回 HTTP 412。发布后的首次日志查询尚未观察到该诊断事件。[v13 源码归档](../projects/bilibili-study-site/v13/README.md)与[历史 v8 归档](../projects/bilibili-study-site/README.md)。
- v13 将公开播放页用作标准视频链接的元数据来源。25 项自动化测试及构建通过。对一高数 P1 的线上调用在公开视频页阶段返回 HTTP 412。历史云开发环境读取同一页面的元数据成功，正式站与云开发环境的完整出站记录尚无法逐项对照。
- 2026-12-11 以生产 v10 为基线发布 v11，修复重复扫码可能覆盖现有会话的问题，并细分账号接口的失败阶段。25 项自动化测试及构建通过。
- v11 线上复测中，视频元数据和二维码生成各自返回 HTTP 412。账号状态显示未登录。真实扫码、收藏夹、点赞与登录态字幕读取仍待验收。
- 支持显式选择匿名 `dm-view`、字幕轨道 ID 和分页。已对齐上游客户端的 JSON 请求头，并为轨道请求携带对应视频页来源。
- 离线工具支持 SRT、WebVTT 和 BCC JSON，单次文本上限为 120,000 字符。线上 BCC 样例成功导入，并保留起止时间。
- 弹幕错误响应可识别为 JSON 或 HTML，Windows CRLF 检出可生成独立 Worker。17 项本地测试和构建通过。
- 本机用 v8 Worker 匿名读取 `BV1Y2DGYoEEw` P1，元数据、轨道和字幕正文均返回 HTTP 200，共 1,296 段。线上 Site 对同一视频在元数据阶段返回 HTTP 412，线上直读仍未通过。

## 二、独立 Python MCP 仓库

源码仓库：[07xh/bilibili-study-mcp](https://github.com/07xh/bilibili-study-mcp)。

### main 分支 v0.6.0

- 当前 README 声明注册 `14` 项工具。
- Python 3.11、3.12、3.13 各 `83` 项测试通过。
- stdio 与本机 Streamable HTTP 的 MCP 客户端集成通过；HTTP 测试覆盖无令牌返回 401 和本机授权握手。
- 这些是主分支本地/CI 测试结果，不等于 B 站真实接口端到端或公网部署验收。

### 尚未合并的堆叠 PR

| PR | 状态 | 内容 | 测试/验收 |
| --- | --- | --- | --- |
| [#1](https://github.com/07xh/bilibili-study-mcp/pull/1) | Open | 字幕轨道 ID 选择 | 84 项测试通过 |
| [#2](https://github.com/07xh/bilibili-study-mcp/pull/2) | Draft | 匿名 `dm-view` 原生字幕读取 | 93 项测试通过；已完成指定公开视频的匿名实测 |
| [#3](https://github.com/07xh/bilibili-study-mcp/pull/3) | Draft | 扫码登录、本人收藏夹与最近点赞视频只读读取 | 106 项测试通过；真实扫码端到端未完成 |

PR #2 基于 PR #1，PR #3 又基于 PR #2。合并顺序必须先处理依赖 PR，不能把后续堆叠分支的代码视为已经进入 `main`。

## 三、原生 AI 字幕匿名读取实测

PR #2 对 B 站匿名 `dm-view` 读取进行了真实验证：

- 视频：`BV1Y2DGYoEEw`，P1。
- 使用当前视频元数据中的 aid、当前分 P 的 cid/oid 和 `type=1`；该请求不发送 `SESSDATA`。
- 成功取得 `1296` 段原生 AI 字幕。
- 与万有引擎 `bilibili.subtitles` 返回结果逐段对照：`1296/1296` 段文字一致，`1296/1296` 段起止时间一致，字符编辑距离为 0。

对照结果验证了这个样本的字幕内容与时间戳一致。Python 客户端真实端到端、多 P 切换及 Site 直读各有独立验收记录。

## 四、账号收藏与点赞只读能力

PR #3 计划增加：

- 用户在 B 站 App 扫码确认登录；不收集密码或短信验证码。
- 查看当前登录账号身份，并支持清除进程内登录态。
- 读取当前账号自己创建的收藏夹和收藏视频。
- 读取最近点赞视频；上游通常只提供最近 20 条，结果需明确标记历史不完整。
- 不实现点赞、投币、收藏修改、评论、关注或私信等写操作。

该 PR 目前仍为 Draft，尚未完成真实账号扫码端到端验收，该 PR 的 Python 实现与 Worker 分开。线上 Worker 已有独立扫码实现。Python 版的 SESSDATA 的设计边界为仅保存在 MCP 进程内存，不写磁盘、日志或工具输出；进程退出或重启后清除。

## 五、发布门槛与安全边界

1. 先审查并合并 PR #1，再审查和合并依赖它的 PR #2，最后处理依赖 PR #2 的 PR #3。
2. 合并后仍需分别进行 Python 客户端真实接口验收、多 P 切换验收和真实扫码账号验收。
3. 私有 Site Worker 和 Python 仓库各自发布并独立验收。
4. 遇到 HTTP 401/403/412/429 或业务拒绝时如实停止，不自动切换端点规避平台限制。
5. 不将 Cookie、SESSDATA、API Key、私有 Site 地址、账号信息或个人收藏内容提交到公开 MCP Hub。

## 参考链接

- [Python MCP 仓库](https://github.com/07xh/bilibili-study-mcp)
- [PR #1：字幕轨道 ID 选择](https://github.com/07xh/bilibili-study-mcp/pull/1)
- [PR #2：dm-view 原生字幕](https://github.com/07xh/bilibili-study-mcp/pull/2)
- [PR #3：账号收藏与点赞只读](https://github.com/07xh/bilibili-study-mcp/pull/3)
