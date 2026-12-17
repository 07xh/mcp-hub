# 标准 MCP 入口（独立候选）
在单独 Worker 中使用无状态 Streamable HTTP 与独立认证，共用现有只读操作。Sites 入口、前端和原部署不改。默认只允许学校公开公告与校历；先用合成数据验收。私人学习通及附件需显式开放与单独授权，不发送真实凭据给 Gemini。私人原文件需要带授权头下载；Gemini 聊天通过附件解析工具读取内容，不生成匿名链接。

## 运行与部署

- 运行 `npm ci`、`npm test`、`npm run build`（原 Sites）及 `npm run build:standard`（独立入口）。
- 以 `wrangler.standard.example.toml` 为模板，使用一个**独立** Worker，不复用 Sites 或万有引擎的 KV、密钥及已授权会话。首轮 `CAMPUS_ALLOW_PRIVATE=false`，不要复制学习通凭据。将 `CAMPUS_MCP_ORIGIN` 设为该部署的规范 HTTPS 起源（没有路径及末尾斜杠）。
- CLI 用独立随机 `CAMPUS_MCP_TOKEN`（密钥绑定，不要放入命令历史、链接、仓库；使用 32–256 字符），以 `Authorization: Bearer …` 请求 `/mcp`。不能使用 Sites 用户头授权。
- Gemini 网页仍需配置独立 `OAUTH_KV`。使用随机限时配对码（至少 32 字符）并把其 SHA-256 摘要作为 `CAMPUS_MCP_PAIR_SHA256` 密钥绑定，仅该配对窗口设置 `CAMPUS_MCP_PAIR_UNTIL`（Unix 秒）。添加 `/mcp` 地址，客户端 ID、密钥留空；授权页提交配对码后，在同一窗口点「返回 Gemini」。刷新令牌只用于该连接。配对窗口关闭后不接受新登记，不影响未过期的授权。手机需在同一账号的新对话中验收 `@`。
- 私人学习通为显式另行授权范围。若日后启用，必须先确认允许 Gemini 接收本人课程、作业及附件数据，再为独立部署配置本人的学习通凭据并重新配对；旧公开 OAuth 授权不能扩大权限。已有 Bearer 令牌应先轮换。生产 Sites 和本地微信同步不受影响。
- 原件下载 `GET /mcp/attachment` 需要当前 Bearer 授权头且开启个人范围；返回 `application/octet-stream`，不接受匿名链接或 URL 凭据。Gemini 内优先调用原有分页解析工具，原生图片仍经原解析路径。
- 证据分级：模拟协议、原站回归、在线协议与公开工具、实际 Gemini 网页添加、Android `@` 和调用。前一项不等于后者。不包含 U 校园新增接入或微信读取。

## Gemini 1:1 验收清单

- 以原 Sites `tools/list` 的 28 份定义为基准；在完整授权模式下比对名称、必填参数、描述和注解，并对每项做调度验收。两个入口复用同一个工具表、业务服务和文档解析器，不复制业务代码。公开授权只会发现 4 个公开工具。
- 五项原 Skill 继续保留在 `skills/`。Gemini 标准入口通过 MCP 握手说明传递这五类工作流的选用提示；这不等于导入 ChatGPT 的 Skill 运行时，也不保证自动触发。可在 [Gemini Developer Mode](https://developers.google.com/connected-apps/mcp/dev-mode/usage) 查看实际调用记录和刷新工具定义。
- 私人版上线顺序：确认用户允许 Gemini 按需获取本人学习通数据；在独立 Worker 的 Secret 添加 `CHAOXING_PHONE` 和 `CHAOXING_PASSWORD`（不经过聊天或仓库）；再启用 `CAMPUS_ALLOW_PRIVATE`，并使用新配对码重新授权。已配对的公开授权不转为私人授权。
- 完整验收分别检查：公开公告；课程和课表；指定作业题面、本人作答或反馈；已开放课件正文；授权作业附件正文。先从最小的只读数据请求开始，不上传、不提交、不改原站。原站的 Sites 页面、私有鉴权和 ChatGPT Skill 不是 Gemini 插件页面。
