# EveryInfra 能力目录快照

- 快照日期：2026-12-09
- 来源：当前已连接 EveryInfra MCP 的免费能力目录查询。
- 覆盖：112 个平台、812 项接口能力。
- 本轮没有调用任何收费数据接口；所有记录均为 `catalogued_not_live_tested`。这是目录级盘点，不是线上接口验收。
- 精确返回字段名在目录有提供时收录；751 项动作有字段名清单，另有 61 项（Douyin）仅公开返回字段数量、未公开字段名。812 项动作均能记录字段数量；空字段名不代表接口没有返回数据。

## 文件

- [合并后的完整接口资产库](../everyinfra-catalog.csv)：812 行接口记录，可直接用 Excel / WPS 打开。
- `part-01.csv` 至 `part-14.csv`：按平台分卷备份。

## 字段说明

| 字段 | 含义 |
|---|---|
| platform / category | 平台标识与目录分类 |
| action | 该平台暴露的能力名 |
| required_params / optional_params | 目录列出的必需与可选参数 |
| price_usd_per_call / price_usd_per_1k | 服务商目录公布的单次调用价与每千次折算价（USD） |
| billing_rows_per_call | 目录明确标注的按行计费/每批调用行数 |
| max_rows_per_call / default_rows_per_call / page_size | 目录标注的上限、默认量和分页页大小 |
| paginated | 是否标注 next_page_token 分页 |
| async_mode_eligibility | 目录未提供逐接口异步适用性，统一标记为未说明；不能据此假设某个 action 一定适合异步 |
| sort_options / parameter_types / enum_options | 排序值、类型及枚举说明 |
| return_fields / return_field_count | 目录公开的返回字段名与字段数量；未公开的留空 |
| catalog_notes | 服务商目录中的字段缺失、数据范围和限制说明 |
| price_risk_tier | 按单次目录价划分的内部成本提示：low ≤ $0.001；standard ≤ $0.005；elevated ≤ $0.01；high > $0.01。只是筛查标签，不代表真实账单或服务质量 |
| audit_status | 本轮均为目录已收录、尚未执行付费实测 |

## 使用限制

1. 价格和字段以本次目录快照为准，后续可能变更；实际调用前重新读取能力目录和余额/账单规则。
2. 一些能力按行数、目标数、页数或批量元素计费；不能只用单次单价推断总成本。
3. 目录中出现的工具不等于平台官方 API，也不代表官方合作或授权。对外表述时应称为 EveryInfra 提供的第三方数据能力。
4. 目录字段可能缺失、延迟或因备用数据源而变化；保留 `catalog_notes`，不要把空字段解释成业务上的零值。
5. 任何付费调用前先列明平台、action、目标数量、分页计划和预计费用，再取得用户确认；失败/空结果的最终扣费以服务商账单为准。
6. 不把 API Key、Cookie、Bearer Token、私有 MCP 地址、账号数据或原始个人数据写入此仓库。

## 当前统计

- Travel: 18 项
- E-commerce: 93 项
- Maps & local: 13 项
- Social media: 482 项
- Video & music: 95 项
- Search & SEO: 17 项
- Lead generation: 37 项
- Knowledge & data: 40 项
- Finance & crypto: 17 项


## 审计范围补充

官方总目录为 114 个平台、816 项平台能力。本快照纳入 112 个非博彩平台、812 项动作；排除 Kalshi 与 Polymarket 两个平台及其共 4 项预测市场/博彩相关动作。Finance & crypto 纳入的 3 个平台共 17 项动作。

| 分类 | 纳入平台数 | 动作数 |
|---|---:|---:|
| Social media | 39 | 482 |
| Search & SEO | 10 | 17 |
| E-commerce | 16 | 93 |
| Lead generation | 9 | 37 |
| Knowledge & data | 14 | 40 |
| Video & music | 12 | 95 |
| Travel | 4 | 18 |
| Finance & crypto | 3 | 17 |
| Maps & local | 5 | 13 |
| **合计** | **112** | **812** |

平台数来自本次官方分类目录；动作数来自 14 个 CSV 分卷和合并目录交叉统计。


## 相关审计文档

- [EveryInfra 全量能力审计报告](../everyinfra-full-audit-2026-12-09.md)
- [自有 MCP Site：原生字幕与搜索路由设计](../everyinfra-search-and-subtitle-integration.md)
