# 万有引擎 MCP

正式 Worker 为 `everyinfra-mcp`，入口 `https://everyinfra.0701000.xyz/mcp`。

公开平台查询运行时来自当前在线 Worker，保留既有 API 额度配置、国内平台范围及工具参数校验。密钥仅由 Worker Secrets 提供。通用授权复用 `../campus-connect/shared-oauth/entry.mjs`。

在 `projects/campus-connect` 安装锁定依赖：

```sh
npm ci
npm run test:oauth
node ../everyinfra-connect/build-production.mjs
```

生产配置模板在本目录的 `wrangler.production.example.json`。正式 KV ID 留在本地忽略的 `wrangler.production.json`，沿用线上变量和 Secrets。既有 OAuth 存储不迁移。新授权使用正式域名，源码的兼容入口仅保留既有授权与刷新。首次从此源码发布前应核对当前在线版本及旧入口刷新兼容性。
