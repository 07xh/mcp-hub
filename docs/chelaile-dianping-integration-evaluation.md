# 车来了与大众点评 MCP 接入评估

- 评估日期：2026-12-11
- 目标：为现有 12306 助手补齐公交实时信息，并评估大众点评作为独立本地生活数据源的可行性。
- 状态：**仅完成源码审查与现有高德能力冒烟测试；没有修改或部署生产 12306 Site。**
- 安全边界：只读查询；不绕过登录、验证码、反爬或访问控制；不在公开仓库保存 Cookie、账号数据、API Key 或私有 Site 配置。

## 结论

1. **车来了值得继续做适配，但不应替换高德。** 高德已经能提供 POI、地理编码、步行/公交/驾车路线和天气；车来了的增量价值主要是公交站点详情、车辆位置、到站 ETA、线路车辆列表和批量实时刷新。
2. **优先采用“高德规划 + 车来了实时公交补充”的分工。** 不默认迁移车来了的 POI、逆地理编码、IP 定位和公交换乘规划，避免重复工具与坐标混用。
3. **优先研究 KamijoToma 的 1.2.0 fork，而不是直接照搬上游 1.1.0。** fork 修复了首站时刻表滚动窗口遗漏末班车的问题，并增加 `at_time`；其 README 声称 171 项离线测试和 15 项真实上游测试通过，但本次没有在本环境重新运行这些测试。
4. **车来了不是 Cloudflare Worker 的即插即用项目。** 原项目是 Node.js + STDIO，依赖 `node:http/https`、`node:crypto`、`node:zlib`。要进入现有远程 Site，必须重写传输层与 HTTP/加密/压缩适配，或先自托管 Node 服务；不能把 npm 包直接部署到 Worker。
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
- 改进 fork：[KamijoToma/chelaile-mcp](https://github.com/KamijoToma/chelaile-mcp)，MIT，包版本 1.2.0。修复时刻表数据只返回约两小时滚动预测、导致晚间末班缺失的问题；增加可指定北京时间 `at_time` 的下一班查询。
- fork 的关键修复提交：[16d3308](https://github.com/KamijoToma/chelaile-mcp/commit/16d33086abaac73b24e14b7f76bcd07a02fa64fc)。
- fork 的 README 声称 `bun test tests/unit` 171 项通过、真实上游 E2E 15 项通过；此为仓库自述，不是本次独立验收结果。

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

- `bus_plan_transit`：与高德公交综合规划重叠；仅在高德无可用方案时作为对照/备用，且必须比较路线结果。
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

当前没有证据证明车来了已覆盖信阳、罗山、邓州，也没有在本次环境成功调用车来了实时接口。上线前必须逐项验证：

- 城市列表是否存在信阳及罗山/邓州可查询的城市归属和 city_id。
- 学校周边、罗山站、邓州站附近是否能查到真实公交站、线路和站序。
- `bus_get_line_realtime` 是否返回车辆位置、ETA、`realData` 等字段，是否会出现空数据或过期数据。
- 首末班、夜间末班、无班次日、节假日和跨服务日查询边界。
- 上游拒绝、HTTP 非 2xx、超时、响应体异常、结构变化时必须返回明确错误，不得把失败解释成“没有公交”。
- 请求限频、并发上限、缓存 TTL、响应大小上限和失败熔断。
- 车来了接口是非官方接口，可能随时改变；不得承诺 SLA 或无限免费。

### Worker 迁移的工程工作

原项目通过 STDIO 运行，并使用 Node 网络、加密和压缩模块。若目标仍是 Cloudflare Worker / 远程 MCP，需要单独实现：

- Streamable HTTP MCP transport，保持工具 Schema 与 `structuredContent`。
- 使用 Worker `fetch` 代替 Node `http/https`。
- 使用 Web Crypto / Worker 可用 API 实现签名、解密和压缩处理。
- 校验 HTTP 状态、Content-Type、响应体大小、超时与上游错误。
- 用户隔离、速率限制、并发限制、短缓存和可观测错误码。
- 不将 IP 定位作为用户定位，不存储用户精确位置或无必要的原始上游响应。

**当前状态：只完成源码审查和高德对照；没有创建生产 Worker、没有接入生产 12306 Site、没有宣称城市覆盖已通过。**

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
| P1 | Worker 传输与运行时适配 | 远程 MCP 可调用、用户隔离、CI 构建与回归通过 |
| P1 | 大众点评候选实测 | 商户搜索与详情可重复读取，登录失效和验证码状态能明确报告 |
| P2 | 大众点评远程接入 | 鉴权、会话隔离、隧道访问控制和移动端实际调用验收 |

## 来源

- [车来了上游 MCP](https://github.com/PeanutSplash/chelaile-mcp)
- [车来了 1.2.0 fork 与时刻表修复](https://github.com/KamijoToma/chelaile-mcp)
- [大众点评 dp-mcp](https://github.com/qianwj/dp-mcp)
- [CN Scraper MCP](https://github.com/goesByhc/cn-scraper-mcp)
- [CN Scraper 点评已知问题记录](https://github.com/huahuanao/travel-agent/blob/main/docs/known-issues.md)
- [Dianping MCP 示例](https://github.com/shawnq-msft/mcp-dianping)
