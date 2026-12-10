# B站学习助手 Site MCP v8

本目录归档已部署的第 8 版 Worker，源提交为 `c9dba0f569791d214a78dd57b4cee069628c1a68`。MCP 入口是 `worker.mjs`，HTTP 路由为 `POST /mcp`。部署记录见 [B站学习助手状态与验收记录](../../docs/bilibili-study-mcp-status.md)。

生产环境为私有 ChatGPT Sites MCP，访问权限由 Sites 管理。部署使用 Cloudflare Worker ES module。站点只读取 B 站匿名可访问的公开数据。使用 BV/av 或 B 站标准链接，显式 page 参数优先于链接中的 p。

工具：

- get_video_info、get_video_pages
- get_video_subtitle_tracks、get_video_transcript、search_transcript、export_video_notes
- get_video_storyboard、get_video_danmaku、get_video_comments

视频可通过链接或编号查询。字幕为空时返回明确说明。字幕轨道按 B 站提供的 AI 和作者信息分类；证据不足时保留未知。使用轨道列表返回的 track_id 可选定轨道。长字幕使用 next_offset 继续读取，原有 start、end、text 仍可用于笔记和搜索。评论与弹幕内容来自公开视频，可能与学习主题无关。

上游接口来自配套 MIT Python 参考项目，包括 B 站 web-interface/view、player/v2、player/videoshot、dm/web/seg.so 和 reply/main。请求限制为每次工具调用最多五个上游请求，字幕重定向最多两次且逐次校验域名。响应体上限 2 MiB。风控、鉴权或限流响应立即停止本次查询。无需配置 B 站账号凭据。

本地检查：`node --test bili.test.mjs` 和 `node build.mjs`。构建产物为 `dist/server/index.js`。部署到自己的 Sites 项目时，在本地创建 `.openai/hosting.json`，填写自己的 `project_id`，并将 `capabilities` 设为 `["mcp"]`。生产 Hosting 配置由原 Site 管理。许可证和上游声明见 LICENSE 与 NOTICE.md。

若已有可使用的字幕文件，可以用 `import_timestamped_subtitles` 提交 SRT、WebVTT 或 BCC JSON 原文，按关键词筛选并保留起止时间。BCC 的顶层 `body` 数组包含 `from`、`to` 和 `content` 字段。单次字幕文本上限为 120,000 个字符。此工具本地解析文本，不请求 B 站，结果标记为用户提供的字幕。在线查询会区分 HTTP 412 匿名读取受限、401/403 访问被拒和播放器未返回字幕轨道。
