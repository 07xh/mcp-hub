# 12306 Rail Engine Adapter

- 版本：`0.1.7`
- 类型：独立、只读的 TypeScript 铁路行程算法模块
- 当前状态：已归档到 MCP Hub；尚未合并或部署到生产 12306 MCP Site
- 源码归档：`source-v0.1.7.tar.gz`（由 `source-parts/part-01` 至 `part-06` 重组）
- SHA-256：`46d64101c1752ee665ff7ec4e69358240554d045fe4a2c1f8432064df8090e51`

## 获取与构建

克隆本仓库后，在本目录执行：

```bash
cat source-parts/part-* > source-v0.1.7.tar.gz
sha256sum -c SOURCE_ARCHIVE.sha256
mkdir -p /tmp/12306-rail-engine
tar -xzf source-v0.1.7.tar.gz -C /tmp/12306-rail-engine --strip-components=1
cd /tmp/12306-rail-engine
npm install
npm test
```

源码包包含 `src/`、`test/`、`package.json`、`tsconfig.json` 和 `.gitignore`。验证环境为 Node.js 22.16.0、TypeScript 5.8.3；44 项自动化测试全部通过，TypeScript 构建通过。GitHub Actions 会重组源码包并重新执行测试。

## 来源与边界

这是 clean-room 独立实现，不是 AstroRail 原始 Dart/ARM64 代码的复制品。原生算法的部分行为有函数级静态证据支持；未解决的字段映射、主评分语义和全局最优性问题仍明确标记为未完成，不将推断描述成已证明事实。

源码包不包含 APK、`libapp.so`、专有资源、登录凭据、证书绕过、Cookie、会话数据或私有部署配置。模块只处理已经由现有授权只读数据源取得的数据，不负责登录、查询上游接口、提交订单或购票。

**本次提交仅完成源码归档和离线验收，不代表生产 12306 MCP 已升级。** 现有工具名称、参数、输出结构和展示上限保持不变。

## 许可

本模块未单独声明可再发布的开源许可证。公开可见不等于自动获得第三方再发布许可；如需对外分发或作为独立 npm 包发布，应先明确许可证和权利范围。
