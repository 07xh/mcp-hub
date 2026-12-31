<div align="center">

# MCP Hub｜个人 MCP 接入与能力目录

**以真实接入证据为基础的 MCP 服务目录、能力边界清单与精选可复用源码归档**

<p>
  <a href="https://github.com/07xh/mcp-hub/actions/workflows/registry-validation.yml">
    <img src="https://github.com/07xh/mcp-hub/actions/workflows/registry-validation.yml/badge.svg" alt="MCP Hub Registry Validation" />
  </a>
  <a href="https://github.com/07xh/mcp-hub/actions/workflows/campus-connect.yml">
    <img src="https://github.com/07xh/mcp-hub/actions/workflows/campus-connect.yml/badge.svg" alt="Campus Connect Worker Tests" />
  </a>
  <a href="https://github.com/07xh/mcp-hub/actions/workflows/12306-rail-engine.yml">
    <img src="https://github.com/07xh/mcp-hub/actions/workflows/12306-rail-engine.yml/badge.svg" alt="12306 Rail Engine" />
  </a>
</p>

<p>
  <a href="#项目简介">项目简介</a> ·
  <a href="#收录总览与服务分工">收录总览</a> ·
  <a href="#已接入服务详解">服务详解</a> ·
  <a href="#精选可复用源码模块">源码模块</a> ·
  <a href="#技术架构与目录结构">目录结构</a> ·
  <a href="#本地校验与维护流程">本地校验</a> ·
  <a href="#安全边界与未接入原则">安全边界</a>
</p>

</div>

---

## 项目简介

**MCP Hub** 是由 [07xh](https://github.com/07xh) 维护的公开 MCP 集成目录与源码模块仓库（最近整理：`2026-12-10`）。仓库以机器可读的 YAML Registry 配合人工核验文档，记录实际已部署或已连接的 MCP Site、第三方 MCP 服务及应用连接器的能力范围与验证状态，并托管经过来源与安全审查、可独立构建的开源模块（位于 `projects/`）。

本仓库严格遵循**证据优先**原则：**仅在完成实际连接或部署后才写入正式目录**；仅讨论、调研或尚未验证的候选服务不会提前标记为可用。本仓库**不存放任何密钥、私有 Site 地址、Cookie 或个人隐私数据**。

---

## 收录总览与服务分工

### 当前收录状态

| 名称 | 类型 | 当前状态 | 验证情况 |
| :--- | :--- | :---: | :--- |
| [12306助手](#1-12306助手) | 自建 MCP Site | 已部署 | 部分验证 |
| [校园通](#2-校园通) | 自建 MCP Site | 已部署 | 源码已更新至 v74+（通用学习通 24 项 + 华水专用 12 项）；私有生产 Site 独立发布 |
| [B站学习助手](#3-b站学习助手) | 自建 MCP Site | 已部署 | Worker v8；BCC 导入通过，样本在线读取遇 HTTP 412 |
| [万有引擎（EveryInfra）](#4-万有引擎everyinfra) | 第三方 MCP 服务 | 已连接 | 已实际使用 |
| [GitHub](#5-github连接器) | 应用连接器 | 已连接 | 已验证 |
| [滴答清单（TickTick）](#6-滴答清单ticktick连接器) | 应用连接器 | 已连接 | 已实际使用 |
| [Firecrawl](#7-firecrawl工具连接) | 工具连接 | 已连接 | 工具可用；初始化时未逐项完成实时冒烟测试 |

> **分类说明**：GitHub、滴答清单（TickTick）与 Firecrawl 属于应用/工具连接器，而非自建部署的 MCP Site，但同属当前工作流中已实际接入的能力。

### 场景分工速查

| 典型需求 | 优先选用 | 说明 |
| :--- | :--- | :--- |
| 查火车票、经停站、中转与接驳路线 | 12306助手 | 铁路查询与高德地图能力整合 |
| 查学习通课程/作业/附件、华水公告/青果空教室与课表/宿舍电费与校园卡流水 | 校园通 | 24 项通用学习通 + 12 项华水专用（按需绑定） |
| 查 B 站公开视频字幕、分 P 与学习笔记 | B站学习助手 | 专注视频与字幕读取（含离线导入） |
| 搜索开源项目、B 站内容与公开技术资料 | 万有引擎（EveryInfra） | 第三方多来源信息检索入口 |
| 审查代码、维护仓库文档与 PR | GitHub连接器 | 直接访问授权 GitHub 仓库 |
| 管理待办、项目清单、习惯与番茄专注 | 滴答清单（TickTick） | 直接读写任务与计划数据 |
| 抓取网页正文、批量爬取或解析公开文档 | Firecrawl | 网页提取与结构化资料研究 |

---

## 已接入服务详解

### 1. 12306助手

**定位**：铁路出行查询与高德地图接驳辅助（自建 MCP Site）。

- **铁路查询**：相对日期辅助、城市/车站代码查询、余票与车次查询、中转换乘查询、列车经停时刻查询。
- **高德地图**：关键词/周边 POI 搜索、地点详情、正逆地理编码、驾车/公交/步行路线规划、导航链接生成与城市天气查询。
- **验证与限制**：已完成高德 POI、地理编码、天气及铁路-地图联合行程验证；**不提供购票提交能力**，余票/票价/中转以实时上游返回为准，整体仍标记为「部分验证」。

### 2. 校园通

**定位**：通用学习通只读资料助手 + 华北水利水电大学（华水）专用教务/一卡通扩展（自建私有 MCP Site，公开源码已同步至 **v74+**，共 **36 项只读工具**，详见 [projects/campus-connect/README.md](projects/campus-connect/README.md)）。

- **通用模块（24 项 · 所有使用学习通的高校均可用）**：
  - **学习通基础与简报（8 项）**：连接状态、本周简报、课程列表、教学周课表、考试安排、任务点进度、章节状态、通知。
  - **作业、题面、判分与错题（9 项）**：待交作业聚合、作业列表与截止时间、作业详情、互评状态、可见题面、本人作答、公开答案、得分评语与错题筛选（纯只读，不作答不提交）。
  - **作业附件与可读课件（7 项）**：附件清单/下载/分页解析（支持 DOCX 含内嵌图片、PDF、XLSX、PPTX、CSV、TXT/PY，上限 8 MiB，扫描件仅标记 `ocr_required`）、课程资料目录/检索与可读课件正文解析。
  - **聊天卡片（MCP Apps）**：9 项列表查询共用静态内联卡片，支持勾选追问引用与本地筛选。
- **华北水利水电大学（华水）专用模块（12 项 · 非华水用户无需配置）**：
  - **华水官网公告与校历（4 项）**：学校官网、教务处、学生工作处、江淮校区公告检索/正文（30 分钟缓存）及教务处校历。
  - **华水青果教务直连（4 项 · 独立绑定 `NCWU_OWNER_ID` / `NCWU_STUDENT_ID`）**：三校区教学楼清单、实时空教室查询、青果周课表、考试时间与座位号。
  - **华水移动一卡通（4 项 · 独立绑定 `YKT_USER_ID` / `YKT_TOKEN`）**：宿舍剩余电量与电价查询、按日期分页查用水消费明细、校园卡实时余额、食堂/全量消费充值补助流水；支持可选 AES-GCM 加密 `BUCKET` 自动续期（401 触发，无定时任务）。
- **验证与安全边界**：
  - 私有生产 Site 历史 v47 验收与 v39.1 审计记录保留在 [docs/campus-connect-v47.md](docs/campus-connect-v47.md) 与 [docs/campus-connect-v39.1-rc.1.md](docs/campus-connect-v39.1-rc.1.md)。
  - 华水青果与一卡通模块均与学习通账号隔离，未配置对应密钥时自动停用，工具不暴露他人学号参数，仅查绑定所有者本人。

### 3. B站学习助手

**定位**：B 站公开视频与课程视频字幕学习助手（线上私有 Site Worker v8 与独立 Python MCP 仓库分开维护）。

- **线上私有 Site（Worker v8）**：提交 `c9dba0f`，保留 10 项工具，支持字幕轨道 ID 选择、分页与显式匿名 `dm-view`；支持离线导入 SRT / WebVTT / BCC JSON（上限 120,000 字符），线上 BCC 导入已验证。本机运行 v8 可从 `BV1Y2DGYoEEw` P1 免登录读取 1,296 段原生 AI 字幕，但线上 Site 请求同一视频元数据遇 HTTP 412。公开源码见 [projects/bilibili-study-site/README.md](projects/bilibili-study-site/README.md)。
- **独立 Python MCP（[`07xh/bilibili-study-mcp`](https://github.com/07xh/bilibili-study-mcp)）**：`main` 为 v0.6.0（14 项工具，Python 3.11–3.13 各 83 项测试通过）；未合并 PR 包括 [PR #1](https://github.com/07xh/bilibili-study-mcp/pull/1)（轨道选择）、[PR #2](https://github.com/07xh/bilibili-study-mcp/pull/2)（匿名 `dm-view` 原生字幕，Draft）与 [PR #3](https://github.com/07xh/bilibili-study-mcp/pull/3)（只读收藏夹/点赞，Draft）。
- **边界说明**：线上 Worker、Python 主分支与未合并 PR 为独立交付状态，不混写为同一版本；遇 HTTP 401/403/412/429 时如实停止，不规避平台限制。详见 [docs/bilibili-study-mcp-status.md](docs/bilibili-study-mcp-status.md)。

### 4. 万有引擎（EveryInfra）

**定位**：第三方多来源公开信息检索 MCP 服务。用于搜索公开网页、GitHub 开源项目、B 站教程与其他受支持站点。搜索结果仅作待核实线索，具体可用范围与额度以服务商当前规则为准。

### 5. GitHub连接器

**定位**：GitHub 仓库、代码与项目文档管理连接器。支持读取目录/代码、搜索仓库、在授权范围内更新文件及管理分支/Issue/PR。实际权限受绑定账号约束，写入前须确认目标仓库与变更范围。

### 6. 滴答清单（TickTick）连接器

**定位**：个人任务、清单、习惯、专注记录与第三方日历管理连接器。支持查询/创建/修改/完成/批量整理任务、管理项目分组与看板、习惯打卡、番茄专注与已授权日历查询。写操作会真实修改用户数据，部分附件下载依赖会员权限。

### 7. Firecrawl工具连接

**定位**：网页搜索、正文提取、站点爬取与公开文档解析工具连接。支持单页/批量抓取、URL 枚举、结构化提取、学术论文检索与网页变更监测。具体效果受目标站点访问策略与服务额度影响。

---

## 精选可复用源码模块

`projects/` 目录存放经过来源与安全审查、可独立构建测试的源码模块与公开归档（索引见 [projects/README.md](projects/README.md)）：

- **12306 Rail Engine Adapter v0.1.7**（[projects/12306-rail-engine/README.md](projects/12306-rail-engine/README.md)）：Clean-room 独立实现的只读 TypeScript 行程算法模块，包含 44 项离线自动化测试。当前仅完成源码归档与离线测试，**尚未合并或部署到生产 12306 MCP Site**。
- **校园通 MCP v74+ 源码归档**（[projects/campus-connect/README.md](projects/campus-connect/README.md)）：包含 24 项通用学习通工具 + 12 项华水专用工具（官网公告/校历、青果教务直连、移动一卡通电费/水控/余额/消费流水）、MCP Apps 聊天卡片、标准 OAuth 入口、Skill 包与完整回归测试，不含生产站点地址与凭据。
- **B站学习助手 Site Worker v8**（[projects/bilibili-study-site/README.md](projects/bilibili-study-site/README.md)）：对应已部署 Worker v8（`c9dba0f`）公开源码归档与 v13 目录。

---

## 技术架构与目录结构

```mermaid
flowchart LR
    subgraph Registry["机器可读目录 (registry/)"]
        R1["mcp-sites.yaml"]
        R2["third-party-mcp.yaml"]
        R3["connectors.yaml"]
        R4["projects.yaml"]
    end

    subgraph Source["可复用模块与技能"]
        P["projects/\n(12306-rail-engine · campus-connect · bilibili-study-site)"]
        SK["skills/\n(document-reading 等)"]
    end

    subgraph CI["自动校验 (scripts/ + GitHub Actions)"]
        V["validate_registry.py\n(YAML 结构 · 凭据扫描 · README 索引 · 本地链接 · GitHub API 状态)"]
    end

    Registry --> V
    Source --> V
    Docs["README.md & docs/"] --> V
```

```text
mcp-hub/
├── .github/workflows/
│   ├── registry-validation.yml      # Registry、文档链接与外部 GitHub PR 状态每日校验
│   ├── campus-connect.yml           # 校园通 Worker 自动化测试
│   └── 12306-rail-engine.yml        # 12306 行程算法模块测试
├── registry/                        # 机器可读服务与项目注册表
│   ├── mcp-sites.yaml               # 自建 MCP Site 目录
│   ├── third-party-mcp.yaml         # 第三方 MCP 服务目录
│   ├── connectors.yaml              # 应用与工具连接器目录
│   ├── projects.yaml                # 本地归档模块与外部 GitHub 项目跟踪
│   └── README.md                    # Registry 字段与状态规范
├── projects/                        # 经审查的独立源码模块与公开源码归档
│   ├── 12306-rail-engine/
│   ├── campus-connect/
│   └── bilibili-study-site/
├── skills/                          # 配套 Agent Skills（见 skills/README.md）
├── scripts/
│   ├── validate_registry.py         # 校验脚本（支持 --check-live 检查 GitHub 元数据）
│   └── test_validate_registry.py    # 校验脚本单元测试
├── docs/                            # 架构、安全、维护指南与各版本审计报告
├── templates/mcp-template.yaml      # 新增集成条目模板
├── CHANGELOG.md                     # 仓库变更记录
└── README.md
```

---

## 本地校验与维护流程

### 本地运行校验脚本

```bash
python -m pip install PyYAML==6.0.2
python -m unittest discover -s scripts -p 'test_*.py' -v
python scripts/validate_registry.py
```

如需同时核对 `registry/projects.yaml` 中外部 GitHub 项目的默认分支与被跟踪 PR 状态：

```bash
python scripts/validate_registry.py --check-live
```

- GitHub Actions（`.github/workflows/registry-validation.yml`）在每次 Push / PR 修改 Registry、脚本、README 或文档时自动触发，并于**每天北京时间 09:00** 定时巡检外部项目状态。
- 校验覆盖：YAML 语法与必填字段、状态枚举、唯一 ID、凭据泄露模式扫描、README 已登记服务索引检查、全部 Markdown 本地链接有效性以及本地项目路径存在性。
- 校验脚本为**只读**，不会自动修改 Registry、合并 PR、部署服务或探测私有 Site。

### 目录更新步骤

1. 确认目标服务已真实连接或部署，并尽量完成一次无破坏性实测调用。
2. 更新 `registry/` 下对应 YAML 文件，如实记录能力范围、限制与核验日期。
3. 如涉及源码模块或外部仓库，同步更新 `registry/projects.yaml` 及对应状态文档。
4. 检查变更差异，确保不含任何密钥、私有地址或个人数据，并等待 `registry-validation.yml` 通过。

---

## 安全边界与未接入原则

### 未接入项目原则

尚未部署/授权的 MCP Site、仅收藏仓库尚未实际连接的服务、仅发现工具列表未做实测的候选能力（例如尚未接入的 U校园、Reqable MCP、Actual Budget、钉钉助手等）均**不提前写入已接入清单**；仅验证部分能力的服务必须显式标为「部分验证」。

### 公开仓库安全红线

本仓库为公开仓库，严禁提交以下内容（详见 [docs/security.md](docs/security.md)）：

- API Key、Bearer Token、OAuth Token、密码、Cookie、SESSDATA、会话信息与私钥；
- 私有 MCP Site 地址、内部主机名、租户标识、账号标识与部署密钥配置；
- HAR 文件、原始请求/响应、学生个人信息、聊天记录或含敏感信息的截图；
- 未经审查或未经授权的私有项目源码。

---

## 相关文档

- [架构说明](docs/architecture.md)
- [安全策略](docs/security.md)
- [接入维护指南](docs/integration-guide.md)
- [自动校验说明](docs/automation.md)
- [Registry 维护规范](registry/README.md)
- [校园通 v47 回归记录](docs/campus-connect-v47.md) · [v39 源码核对](docs/campus-connect-v39.md) · [v39 代码审计](docs/campus-connect-v39-audit.md) · [v39 修复核对](docs/campus-connect-v39-fixed.md) · [v39.1 核验](docs/campus-connect-v39.1-rc.1.md)
- [B站学习助手状态与验收记录](docs/bilibili-study-mcp-status.md)
- [变更记录](CHANGELOG.md)

---

## 许可证说明

本仓库当前未声明统一许可证。各已接入服务、上游开源项目、独立源码模块与第三方工具分别适用其各自的许可证与服务条款。
