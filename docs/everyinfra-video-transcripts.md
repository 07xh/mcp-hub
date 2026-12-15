# 视频字幕统一适配器（EveryInfra）

> 状态：目录能力已核对；尚未对四个平台执行付费实测，也没有部署在线网关。

## 1. 接口矩阵

| 平台 | EveryInfra action | 必需参数 | 可选参数 | 单次目录价 | 目录返回字段 |
|---|---|---|---|---:|---|
| B站 | `bilibili/subtitles` | `url` | 未列出 | $0.000792 | `video_id, title, author_name, duration_seconds, duration_sec, language, text, platform, segments` |
| YouTube | `youtube/transcript` | `url` | `language` | $0.000556 | `id, url, title, text, segments, language, available_languages, channel_id, channel_name, channel_username, view_count, view_count_estimated, like_count, like_count_estimated, comment_count, comment_count_estimated, posted_at, platform` |
| 抖音 | `douyin/transcript` | `url` | 未列出 | $0.000556 | 目录显示 21 个字段，但没有公开字段名清单 |
| TikTok | `tiktok/transcript` | `url` | 未列出 | $0.000556 | `id, url, text, segments, has_transcript, platform` |

价格是 2026-12-09 的 EveryInfra 目录快照，单位为 USD/次，不是平台官方定价。按单视频、单次调用折算：

- B站：约 $0.00792 / 10 次，$0.0792 / 100 次，$0.792 / 1,000 次。
- YouTube、抖音、TikTok：约 $0.00556 / 10 次，$0.0556 / 100 次，$0.556 / 1,000 次。

实际账单仍以服务商计费记录为准。重试、批量目标和备用数据源等情况必须按调用返回的计费说明核对。

## 2. 统一调用结构

路由层只生成一个待确认的调用计划，不直接发起付费请求：

```ts
{
  platform: "bilibili" | "youtube" | "douyin" | "tiktok",
  action: "subtitles" | "transcript",
  params: {
    url: "用户提供的视频 URL",
    language?: "仅 YouTube 目录明确支持"
  }
}
```

调用前展示平台、视频 URL、action、调用次数和估算费用。用户确认后，再由已连接的 EveryInfra MCP 执行。不能因为用户贴出 URL，就默认自动消耗额度。

## 3. 统一结果模型

建议适配层输出以下字段；源平台没有提供的值保持空值，不要编造：

| 统一字段 | 说明 |
|---|---|
| `platform` | 来源平台 |
| `source_url` | 原始视频链接 |
| `title` | 标题（若上游提供） |
| `author` | 作者/频道（若上游提供） |
| `language` | 字幕语言（若上游提供） |
| `text` | 上游返回的文本字段 |
| `segments` | 上游分段数据；具体结构按原始返回保留 |
| `has_transcript` | 仅在上游提供时使用，例如 TikTok |
| `raw` | 原始结构化结果，供排查字段差异 |

目前没有四个平台完全一致的字段 Schema。特别是抖音虽标注 21 个字段，但目录没有公开字段名；适配层必须保留原始结果，不能假设与 B站或 YouTube 一致。

## 4. 域名识别规则

示例路由器只依据 URL 的 hostname 判断来源，不扫描页面、不跟随不明跳转：

- B站：`bilibili.com`、`b23.tv`
- YouTube：`youtube.com`、`youtu.be`
- 抖音：`douyin.com`、`iesdouyin.com`
- TikTok：`tiktok.com`

未知域名、带 URL 用户名/密码的地址、非 HTTPS 地址应拒绝自动路由。短链若无法仅凭主机名确认来源，应让用户提供最终视频链接，而不是猜测。

## 5. 内容与权限边界

- 仅处理用户提供且有权访问的视频链接，并遵守平台规则与服务商条款。
- 不请求用户提供账号密码、Cookie 或会话令牌。
- 不实现登录绕过、验证码绕过、访问控制规避或批量下载原始视频。
- 无字幕、地区限制、会员内容或上游失败时，如实返回限制；不得把空结果解释成视频没有字幕。
- 字幕可用于摘要、学习笔记和短摘录；不默认逐字转载完整受版权保护的字幕。
- 每次调用记录来源、时间、平台、action、请求 ID（若有）、实际费用（以账单为准），不记录密钥或不必要的个人信息。

## 6. 验收计划

真正上线前，至少完成以下非破坏性测试；每个付费测试先单独展示价格并取得确认：

1. 每个平台选一个用户提供、可公开访问的视频 URL。
2. 确认 action、参数与目录一致。
3. 检查成功、空字幕、无权限、地区限制和上游超时的返回。
4. 检查 `text`、`segments`、语言、标题等字段是否存在，不假设字段总是齐全。
5. 对比调用前后余额和请求记录，确认真实扣费。
6. 测试同一 URL 的缓存命中，确保不会无意重复收费。

在上述验收完成前，状态保持“目录已发现、未实测”。
