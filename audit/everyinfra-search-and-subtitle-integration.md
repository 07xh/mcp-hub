# EveryInfra 接入自有 MCP Site：原生字幕与搜索路由设计

**日期：2026-12-09**  
**目标：** 把 EveryInfra 作为自有 MCP Site 的服务端数据提供方，优先完成 Bilibili 原生字幕和搜索逻辑优化。本文是设计，不代表已经部署或调用了付费接口。

## 1. 架构

```text
ChatGPT
  │ MCP tools
  ▼
自有 MCP Site（服务端）
  ├─ Intent Router
  ├─ Search Planner
  ├─ Result Normalizer / Deduplicator
  ├─ Ranking
  ├─ Subtitle Cache
  ├─ Cost Guard / Request Log
  └─ EveryInfra Adapter
       ├─ bilibili/search
       ├─ bilibili/video
       ├─ bilibili/video_parts
       ├─ bilibili/subtitles
       └─ everyinfra_search（semantic / crosscheck / forum / scholar / web）
```

EveryInfra Key 只放在自有 Site 的服务端密钥配置中；不下发给 ChatGPT 客户端，不写入仓库、日志或工具响应。

## 2. 工具设计

| 自有 MCP 工具 | 内部调用 | 用途 |
|---|---|---|
| `search_learning_videos` | `bilibili/search` | 课程视频发现 |
| `search_bilibili_mixed` | `bilibili/general_search` | 视频、用户等混合搜索 |
| `get_video_details` | `bilibili/video` | 视频元信息 |
| `get_video_parts` | `bilibili/video_parts` | 多 P 信息 |
| `get_video_transcript` | `bilibili/subtitles` | 第三方语音转录文本与时间戳 |
| `cross_platform_research` | `everyinfra_search` | 用户要求跨平台时的扩展检索 |
| `verify_sources` | `everyinfra_search(tool="crosscheck")` | 事实核验 |

以上是自有 Site 的封装建议，不是 EveryInfra 原生工具名称。

## 3. 原生字幕优先策略

1. 输入视频 URL，先规范化并提取 BV / 视频 ID。
2. 如果视频是多 P，调用 `video_parts` 显示分 P，让调用方指定目标分 P。
3. 优先通过已授权的 B 站原生字幕提供方列出字幕轨道并读取选中轨道。EveryInfra `subtitles(url)` 仅作独立的转录备选，不自动调用。
4. 保存 `language`、`text`、`segments`、视频 ID、标题和作者。
5. 摘要、笔记和问答必须能回链到字幕时间段。
6. 没有原生字幕时返回明确状态；只有用户授权并且提供可处理音视频来源时，才考虑单独的 ASR 备用流程，且标记为机器转写而非原生字幕。

目录价格约 $0.000792 / call。实际费用以调用后的账单为准。

## 4. 搜索路由

| 用户意图 | 首选路径 | 何时扩展 |
|---|---|---|
| 找 B 站视频 | `bilibili/search` | 结果不足时使用 `general_search` |
| 找 UP 主 | `user_search` / `profile` | 再查 `user_posts` |
| 找课程系列 | B 站搜索 + 分 P/详情 | 用户明确要求全网时用 semantic/web |
| 总结某视频 | `video` + `subtitles` | 只有缺字幕时再讨论授权的备用方案 |
| 查事实/版本/价格 | `crosscheck` | 需要背景时再 deep/read |
| 找真实使用反馈 | `forum` | 对关键结论 crosscheck |
| 找论文 | `scholar` | 再读取原文 |
| 找图/视频素材 | `media` | 对候选 URL 使用 read 或平台详情 |

## 5. 费用和稳定性

- 普通搜索只跑 1–2 个最相关的检索动作。
- 默认候选数 5–10；不默认抓取所有评论或全部分页。
- 对高于 $0.01/call 的动作增加确认。
- 每个请求记录 request_id、动作、实际扣费、耗时、结果数和错误。
- 先缓存视频详情和原生字幕；缓存键至少包含平台、视频 ID、分 P/cid、语言。
- 异步任务提交后保存 job_id；轮询状态，不重复提交同一任务。
- 对空结果和超时做状态区分；不能把超时当成“没有字幕”。
- 对第三方网站的访问控制和风控保持尊重；不把 CAPTCHA 处理设计成通用爬取绕过流程。

## 6. 验收标准

### P0：原生字幕
- 能识别合法 B 站 URL。
- 能返回原生字幕语言、完整文本和分段时间戳。
- 多 P 视频能明确区分分 P。
- 无字幕、私有视频、失效链接和超时能返回不同状态。
- 同一视频重复查询命中缓存，不重复请求。

### P1：搜索
- 明确 B 站意图时不会无意义地并发搜索所有平台。
- 结果按相关性、时效性、互动指标排序，且可解释排序依据。
- BV / URL 去重正确。
- 搜索结果不足时才扩展到 semantic/web。

### P2：成本和可观测性
- 高价动作触发预算闸门。
- 每次调用记录费用、request_id 和耗时。
- 分页和数组调用显示预计成本。
- 具备低余额提醒和异步任务完成通知。

## 7. 实施边界

此方案只设计自有 MCP Site 的服务端集成，不修改用户现有校园通、12306 助手或其他生产站点。实施前应先确定目标 Site、部署环境和密钥存储方式；不把现有站点的密钥或配置复制到公共仓库。


## 原生字幕实现补充（2026-12-09）

EveryInfra `bilibili/subtitles` 的接口名称及 `segments` 字段不足以证明平台原生字幕来源。原生轨道和第三方语音转录必须分开处理。新增 `examples/bilibili-native-subtitles.mjs`，通过注入已授权的原生轨道提供方（`listTracks`、`readTrack`）验证 CID、轨道 ID、语言、来源及起止时间，默认不调用付费转录。模拟测试见同目录 `.test.mjs` 文件。使用已连接 B 站工具查询公开高数视频 `BV1CAxaeHEeH` 时，分 P 与字幕轨道两项均在视频信息阶段返回 HTTP 412；这是访问受限，不证明无字幕。现有私有 Site 服务端源码未通过当前插件文件接口暴露，故未部署此模块，也未完成真实字幕响应映射。
