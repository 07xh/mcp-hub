# 归档版本

本目录对应部署 v13，源码提交 `8e415ed`。私有 Hosting 清单和运行时数据须在自己的 Sites 环境配置。

# B站学习助手

私有 ChatGPT Sites MCP，访问权限由 Sites 管理。部署使用 Cloudflare Worker ES module。公开视频工具使用匿名请求。需要账号的工具由用户主动扫码启用，只读取本人账号的数据。使用 BV/av 或 B 站标准链接，显式 page 参数优先于链接中的 p。

工具：

- get_video_info、get_video_pages
- get_video_subtitle_tracks、get_video_transcript、search_transcript、export_video_notes
- get_video_storyboard、get_video_danmaku、get_video_comments
- export_video_subtitles、import_native_subtitle_json、get_subtitle_cache_status
- start_bilibili_qr_login、poll_bilibili_qr_login、get_bilibili_account、logout_bilibili_account
- list_bilibili_favorite_folders、list_bilibili_favorite_videos、list_bilibili_liked_videos

视频可通过链接或编号查询。字幕默认优先用匿名 `dm-view`，明确返回空轨道才查播放器。可显式选择 `player`、`dm-view` 或 `protobuf`。按轨道 ID、时间范围或分页读取字幕，可导出 SRT、WebVTT 或 Markdown。字幕轨道按 B 站提供的 AI 和作者信息分类。评论与弹幕内容来自公开视频。

上游接口参考配套 Python 项目。公开视频工具每次最多五次上游请求，字幕自动来源回退时最多六次。字幕重定向最多两次且逐次校验域名。风控、鉴权或限流响应立即停止本次查询。

本地用 Node.js 24 或以上版本执行 `npm ci`、`npm test` 和 `npm run build`。构建产物为 `dist/server/index.js`。Site 的 Hosting 清单须声明 MCP 和 D1 绑定 `BILIBILI_DB`，迁移位于 `drizzle/`。账号功能还需要配置 32 字节随机密钥的 Base64 编码，变量名为 `BILIBILI_ACCOUNT_KEY`，通过 Sites 密钥管理保存。许可证和上游声明见 LICENSE 与 NOTICE.md。

扫码登录工具返回本站的二维码页面。只有发起请求的已登录用户能打开页面，并在自己的 B 站 App 确认。二维码有效期三分钟，账号会话最多八小时。会话按 Sites 用户隔离并加密保存在 D1，可通过退出工具清除。收藏夹和点赞功能仅作只读查询。

若已有可使用的字幕文件，可以用 `import_timestamped_subtitles` 提交 SRT、WebVTT 或 BCC JSON 原文，按关键词筛选并保留起止时间。BCC 的顶层 `body` 数组包含 `from`、`to` 和 `content` 字段。单次字幕文本上限为 120,000 个字符。此工具本地解析文本，不请求 B 站，结果标记为用户提供的字幕。在线查询会区分 HTTP 412 匿名读取受限、401/403 访问被拒和播放器未返回字幕轨道。
