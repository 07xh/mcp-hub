# 通用 MCP OAuth

正式域名使用同一授权模块。实现授权码与 PKCE S256、标准发现、限时动态客户端注册和客户端元数据文档。必须由本人检查客户端及回调并确认授权。现有设备凭据和既有 OAuth 存储不迁移、不重置。

授权存储按服务及旧、新域名独立。新授权默认关闭，按需配置对应 Worker 的配对校验 Secret 和到期时间。新客户端使用正式 `/mcp` URL；旧客户端兼容入口继续转发已有授权。

| 服务 | URL | 配对校验 Secret | 到期变量 |
|---|---|---|---|
| 校园通 | https://campus.0701000.xyz/mcp | CAMPUS_MCP_PAIR_SHA256 | CAMPUS_MCP_PAIR_UNTIL |
| 万有引擎 | https://everyinfra.0701000.xyz/mcp | PAIR_HASH | PAIR_UNTIL |
| 微信记忆 | https://wechat.0701000.xyz/mcp | MCP_PAIR_SHA256 | MCP_PAIR_UNTIL |

校验值为临时高熵配对码的 SHA-256；到期为 Unix 秒。两个配置均通过 Worker 的受保护配置管理，原始配对码不要写入仓库。客户端品牌不决定授权权限。

## 开发与测试

在 `projects/campus-connect` 执行 `npm ci`、`npm run test:oauth`、`npm run build:production`。测试使用合成客户端和本地 KV，检查授权发现、注册、配对、PKCE、回调匹配、授权码交换及授权后的调用。

生产配置模板为 `wrangler.production.example.json`。将模板复制至已忽略的本地 `wrangler.production.json`，填入现有 KV ID，保留线上变量与 Secrets。保留旧域名配置与独立 KV；不要使用旧的开发示例覆盖正式 Worker。首次发布前对比当前在线业务版本及绑定，再执行 Wrangler dry-run。数据库迁移和代码部署独立处理。

微信记忆在 `07xh/wechat-memory/apps/cloud/src/shared-oauth/entry.mjs` 保留同步副本，使独立仓库可构建。只在本目录维护授权实现，发布时同步相同版本，不独立分叉。
