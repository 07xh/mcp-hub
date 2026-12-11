# 车来了与大众点评 MCP 接入评估

- 评估日期：2026-12-11
- 目标：为现有 12306 助手补齐公交实时信息，并评估大众点评作为独立本地生活数据源的可行性。
- 状态：**已完成候选源码审查、高德公交规划冒烟测试，并在 MCP Hub PR #13 建立独立 Worker MCP 候选模块；CI 与真实城市覆盖待验收，没有修改或部署生产 12306 Site。**
- 安全边界：只读查询；不绕过登录、验证码、反爬或访问控制；不在公开仓库保存 Cookie、账号数据、API Key 或私有 Site 配置。

## 结论

1. **车来了值得继续做适配，但不应替换高德。** 高德已经能提供 POI、地理编码、步行/公交/驾车路线和天气；车来了的增量价值主要是公交站点详情、车辆位置、到站 ETA、线路车辆列表和批量实时刷新。
2. **优先采用“高德规划 + 车来了实时公交补充”的分工。** 不默认迁移车来了的 POI、逆地理编码、IP 定位和公交换乘规划，避免重复工具与坐标混用。
3. **以 Justintunsday/chelaile-api-server 2.0.0 的 Worker 兼容业务层作为主基线，再移植 KamijoToma 1.2.0 的时刻表修复。** 前者已有 Worker fetch 传输、共享 fetch/reshape 逻辑和 HTTP API；后者修复了当天滚动预测遗漏晚间末班车的问题，并增加 `at_time`。Kamijo fork 自述的 171 项单测与 15 项真实上游测试没有在本环境独立重跑。
4. **Worker 运行时已具备基础，但远程 MCP 传输仍需单独封装。** Justintunsday 仓库已有 Worker HTTP API，不等于已有适用于 ChatGPT Site 的 MCP v2 endpoint。MCP Hub PR #13 已新增基于 Cloudflare Agents SDK `createMcpHandler` 的无状态 Streamable HTTP 适配、Bearer Secret 门禁和 12 项只读工具；Worker 构建、CI 与真实城市覆盖仍待验收。
5. **大众点评 MCP 存在，但目前没有发现可直接部署到 Cloudflare Worker、免登录且稳定的成熟实现。** 可用候选依赖本地浏览器会话、Cookie 或网页解析；登录和评价数据能力必须单独验收。

## 一、现有 12306 助手与高德能力基线

现有 12306 助手已经把铁路查询与高德地图放在同一个 Site 中。当前能力包括：

- 铁路：车站代码、车票、经停、中转，以及只读行程规划。
- 高德：POI 关键词/周边搜索、地点详情、地理编码、逆地理编码、驾车/公共交通/步行路线、天气和地图展示链接。

### 2026-12-11 高德冒烟测试

用公开地点“华北水利水电大学江淮校区 → 罗山站”进行地理编码与公共交通规划：

- 高德地理编码分别返回学校和罗山站坐标。
- 公共交通规划返回 3 条备选路线，包含罗山 2 路南线、罗山 1 路、罗山 3 路及步行接驳。
- 返回路线总耗时约 58–66 分钟，步行距离约 1.3 km。
- 结果包含公交线路名称、上下车站、途经站和规划耗时。

这证明**高德已覆盖静态/规划型公交接驳**，因此车来了的 `bus_plan_transit` 与高德综合公交规划存在明显重叠。高德这次返回的不是车辆实时位置，也没有给出车来了风格的车辆 ID、实时 ETA 和载客状态；这些才是车来了的主要增量。

## 二、车来了 MCP：建议保留的能力

### 源码与版本线索

- 上游：[PeanutSplash/chelaile-mcp](https://github.com/PeanutSplash/chelaile-mcp)，MIT，npm 包 `chelaile-mcp-server` 1.1.0，15 个只读工具。
- 主业务层：[Justintunsday/chelaile-api-server](https://github.com/Justintunsday/chelaile-api-server)，MIT，版本 2.0.0。共享查询/解析逻辑可用于 Node 与 Cloudflare Worker，包含 fetch 传输、超时、手动跳转和响应体大小限制；其 Worker 入口提供 HTTP API，但不是我们要用的 MCP v2 endpoint。
- 时刻表修复来源：[KamijoToma/chelaile-mcp](https://github.com/KamijoToma/chelaile-mcp)，MIT，1.2.0 fork。关键提交 [16d3308](https://github.com/KamijoToma/chelaile-mcp/commit/16d33086abaac73b24e14b7f76bcd07a02fa64fc) 去掉会屏蔽历史班次的 `tabType=0`，解析嵌套的 `timetable.timetable[]`，并用前一/前两服务日完整班次补足当天滚动预测窗口。
- Kamijo fork README 声称 `bun test tests/unit` 171 项通过、真实上游 E2E 15 项通过；此为仓库自述，不是本次独立验收结果。
- 当前候选实现：[MCP Hub PR #13](https://github.com/07xh/mcp-hub/pull/13)，位于 `projects/chelaile-worker-mcp/`；共享业务逻辑从 Justintunsday 项目移植，MCP v2 Worker 外壳由本仓库维护。

### 首批适配工具

| 车来了工具 | 适配价值 | 接入策略 |
| --- | --- | --- |
| `bus_search` | 解析公交线路、站点及内部 ID | 保留；作为后续实时查询的 ID 解析入口 |
| `bus_get_nearby_stops` | 附近站点、经过线路及预计到站 | P0；优先验收 |
| `bus_get_stop_detail` | 站点所有线路、首末班及车辆信息 | P0；优先验收 |
| `bus_get_line_detail` | 线路站序、首末班、车辆位置 | P0；优先验收 |
| `bus_get_line_realtime` | 指定线路/站点的车辆与 ETA | P0；核心增量能力 |
| `bus_refresh_lines` | 一次批量刷新最多 10 组线路/站点 | P1；用于减少多次请求 |
| `bus_get_timetable` | 首站发车时刻 | P1；使用支持 `at_time` 的实现，并验证定时边界 |
| `bus_get_line_route` | 绘制公交线路轨迹 | P2；按需启用 |

注意：`bus_get_line_realtime` 的 ETA 主要对应最接近目标站的车辆，其他车辆可能只有位置而没有 ETA；`bus_list_line_buses` 实际返回范围也比工具名窄。Agent 必须按工具说明解释空 ETA，不能把它误报为“没有车辆”。

### 默认不迁移或不默认调用的工具

- `bus_plan_transit`：本次 Worker MCP 不暴露该工具，避免与高德公交综合规划重复。若将来某个城市高德确实无可用方案，再单独评估车来了规划能力。
- `bus_reverse_geocode`：高德已有逆地理编码。
- `bus_get_my_location`：不用于云端 Site 的默认定位。该工具依赖 `ip-api.com` 的普通 HTTP 请求；部署在云端时读到的是服务器出口 IP，不是用户手机 GPS，且会产生额外 IP 暴露。
- `bus_get_city_config`：可作为诊断信息，不作为用户常规工具。

### 坐标契约：必须显式处理

- 高德 POI、地理编码及路线规划使用 GCJ-02 坐标。
- 车来了 `bus_plan_transit` 要求 GCJ-02。
- 车来了 `bus_get_nearby_stops`、`bus_get_line_realtime` 等位置参数要求 WGS-84。
- 不能把高德坐标直接填入 WGS-84 参数。应优先使用设备提供的 WGS-84 GPS；若只有高德坐标，必须通过明确、经过测试的坐标转换层转换，并在数据结构中保留坐标系字段。

### 推荐调用链

1. 高德负责地址/POI 定位与总体公交接驳规划。
2. 需要“某站还有多久来车”时，先通过车来了 `bus_search` 或 `bus_get_nearby_stops` 解析线路、站点和内部 ID。
3. 再调用 `bus_get_line_detail` / `bus_get_line_realtime` 获取线路站序、车辆位置和 ETA。
4. 多条线路同时关注时使用 `bus_refresh_lines`，并在结果中标明查询时间和数据来源。
5. 高德与车来了结果不一致时并列展示来源，不把规划耗时伪装成实时到站时间。

### 城市覆盖与上线门禁

Justintunsday 仓库的静态城市表快照（2026-11-23）包含“信阳”，city_id 为 `450`；未发现“罗山”“邓州”作为独立城市条目。这只能作为后续实测线索，不等于当前实时接口已确认覆盖。**当前仍没有真实实时接口证据证明信阳/罗山/邓州周边公交站、线路和车辆 ETA 可用。** 上线前必须逐项验证：

- 城市列表是否存在信阳及罗山/邓州可查询的城市归属和 city_id。
- 学校周边、罗山站、邓州站附近是否能查到真实公交站、线路和站序。
- `bus_get_line_realtime` 是否返回车辆位置、ETA、`realData` 等字段，是否会出现空数据或过期数据。
- 首末班、夜间末班、无班次日、节假日和跨服务日查询边界。
- 上游拒绝、HTTP 非 2xx、超时、响应体异常、结构变化时必须返回明确错误，不得把失败解释成“没有公交”。
- 请求限频、并发上限、缓存 TTL、响应大小上限和失败熔断。
- 车来了接口是非官方接口，可能随时改变；不得承诺 SLA 或无限免费。

### Worker 迁移的工程工作

Justintunsday 的源码已具备 Worker fetch 传输和上游请求保护；本仓库不重写上游业务协议，而是把共享查询函数接入新的 MCP v2 外壳。

已在 [PR #13](https://github.com/07xh/mcp-hub/pull/13) 实现的部分：

- Cloudflare Agents SDK `createMcpHandler`，无状态 Streamable HTTP，入口 `/mcp`；不需要 Durable Object。
- `MCP_ACCESS_TOKEN` 至少 32 字符，要求 Bearer Header；禁用 CORS；提供不泄露上游信息的 `/health`。
- 保留上游 `node:crypto` / `node:zlib` / `node:buffer` 兼容路径，Worker 使用 `nodejs_compat` 与 `brotli_content_encoding`。
- 12 项只读工具；不暴露 IP 定位、逆地理编码和重复的公交换乘规划。
- WGS-84 参数校验、可选坐标成对校验、批量刷新最多 10 组。
- 上游请求有 20 秒 Worker fetch 超时、最多 2 次网络尝试、手动跳转和 16 MiB 响应体上限。

仍需完成的门禁：

- GitHub Actions TypeScript 检查、时刻表回归和 Worker dry-run build；本次未能在当前执行环境独立运行 npm 构建。
- 用真实 MCP 客户端验证 `/mcp` 初始化、tools/list、tools/call 与 Bearer 拒绝路径。
- 如部署到自定义域名，显式设置 `allowedHostnames` / Origin 策略，并在 Cloudflare 配置全局限流；当前 Bearer Secret 是单一共享凭据，不是多用户 OAuth 身份隔离。
- 不将 IP 定位作为用户定位，不存储用户精确位置或无必要的原始上游响应。

**当前状态：Worker MCP 候选源码已进入 PR #13；尚未部署 Worker、尚未接入生产 12306 Site，也没有宣称信阳/罗山/邓州实时覆盖已通过。**

## 三、大众点评 MCP：候选比较

已检查 2026-12-10 的十一轮去重台账（276 个独立候选）。其中没有“大众点评 / 美团 / Dianping”条目；因此这是本轮新发现，不是十一轮台账里已登记的项目。

### 候选 A：qianwj/dp-mcp

仓库：[qianwj/dp-mcp](https://github.com/qianwj/dp-mcp)

- TypeScript + Playwright，使用本机 Chrome/Edge/Chromium 的持久化登录 Profile。
- 工具：`search_places`、`get_place_details`、`check_session`。
- 能力：商户搜索、评分、评价数、人均、地址、店铺详情及精选评论。
- 需要用户自行登录并完成平台安全验证；项目明确不绕过验证码或反爬。
- 使用 STDIO，依赖 Node.js 20+ 和本地浏览器，不是 Worker 原生服务。
- 本次检查到的 package.json 标记 `private: true`，仓库未发现 LICENSE 文件；**在作者明确许可前，不复制源码、不作为可再分发依赖。**

### 候选 B：goesByhc/cn-scraper-mcp

仓库：[goesByhc/cn-scraper-mcp](https://github.com/goesByhc/cn-scraper-mcp)

- MIT，Python + FastMCP，包含 `dianping_search`、`dianping_shop`、`dianping_reviews`。
- 支持 STDIO 与 HTTP/SSE 传输；可本地保存 Cookie / 浏览器 Profile。
- HTTP 模式不是无风险的“公网即插即用”：其 README 明确提醒，远程 MCP 能访问本机 Cookie/Profile，必须放在带鉴权的内网、VPN 或反向代理后。
- 该项目的点评适配依赖网页解析和登录态，平台页面变化会导致失效。

另一个使用该引擎的项目 [huahuanao/travel-agent](https://github.com/huahuanao/travel-agent/blob/main/docs/known-issues.md) 记录过：点评搜索曾被重定向到美团登录页；店铺详情 JSON-LD 下线后需要本地 HTML 解析补丁；截至其 2026-10-01 的记录，`dp_reviews` 的网页入口会跳转 App 下载页，无法稳定读取完整评价。因此不能把“工具已注册”当作评价能力已验收。

### 候选 C：shawnq-msft/mcp-dianping

仓库：[shawnq-msft/mcp-dianping](https://github.com/shawnq-msft/mcp-dianping)

- Python + FastMCP + Playwright，示例提供分类排名和商户详情。
- 依赖 `auth.json` 登录会话；目前更适合作为架构参考，不作为首选生产依赖。

### 大众点评接入建议

- 不放进铁路核心工具组；作为独立“本地生活/旅行商户”模块。
- 高德继续负责 POI 搜索、位置、路线、营业基础信息；大众点评只补充经验证可读的评分、价格和精选评价。
- 第一阶段只验收商户搜索与店铺详情；完整评价、团购券、订单、支付、写操作一律不纳入。
- 若使用浏览器登录方案，优先在受控自托管环境运行；Cookie/Profile 不进入 GitHub、MCP 工具返回值或共享缓存。
- 若后续接入远程 HTTP MCP，必须有身份认证、用户隔离、访问审计、低频限速和会话过期处理。不得将带登录态的无鉴权 HTTP 端口暴露公网。

## 四、实施顺序

| 优先级 | 工作 | 验收条件 |
| --- | --- | --- |
| P0 | 车来了城市覆盖验证 | 信阳/罗山/邓州归属和 city_id 有真实接口证据 |
| P0 | 公交站与实时 ETA 验证 | 站点、线路、车辆、ETA、时间戳可交叉核对 |
| P0 | 坐标系适配 | WGS-84 / GCJ-02 输入输出有单元测试 |
| P0 | 错误与隐私加固 | 不误报空数据；移除云端 IP 定位默认路径；有响应体上限和限流 |
| P1 | Worker 传输与运行时适配 | PR #13 的 CI、MCP 客户端端到端、Bearer 与 Origin/Host 门禁通过；生产部署另行审批 |
| P1 | 大众点评候选实测 | 商户搜索与详情可重复读取，登录失效和验证码状态能明确报告 |
| P2 | 大众点评远程接入 | 鉴权、会话隔离、隧道访问控制和移动端实际调用验收 |

## 来源

- [车来了上游 MCP](https://github.com/PeanutSplash/chelaile-mcp)
- [车来了 Worker 兼容业务层](https://github.com/Justintunsday/chelaile-api-server)
- [车来了 1.2.0 fork 与时刻表修复](https://github.com/KamijoToma/chelaile-mcp)
- [本仓库 Worker MCP 候选 PR #13](https://github.com/07xh/mcp-hub/pull/13)
- [大众点评 dp-mcp](https://github.com/qianwj/dp-mcp)
- [CN Scraper MCP](https://github.com/goesByhc/cn-scraper-mcp)
- [CN Scraper 点评已知问题记录](https://github.com/huahuanao/travel-agent/blob/main/docs/known-issues.md)
- [Dianping MCP 示例](https://github.com/shawnq-msft/mcp-dianping)
