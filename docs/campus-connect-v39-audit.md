# 校园通 v39｜代码审查与修复清单

> 审查依据：维护者最初上传的 v39 源码归档及配套修复方案。本文件保留原始问题分析和修复门禁。**后续状态更新：维护者已提供修复版源码提交 `59c4cde`，3 项 P0、8 项 P1、5 项 P2 已在该归档中实现；逐项代码落点和测试核对见[修复版报告](campus-connect-v39-fixed.md)。原审查时线上仍运行 v39。** v39.1 已上线，当前状态见[生产与工具契约审查](campustong-mcp-builder-superpowers-audit.md)。

## 一、审查结论

配套审查报告列出 16 项问题：3 项 P0、8 项 P1、5 项 P2。逐项对照 v39 源码后，以下代码模式均能在对应文件中找到，属于**静态核对确认**。静态确认不等于已经在生产环境复现了每一种故障；需要通过回归测试和受控部署验证运行时影响。

| 优先级 | 数量 | 主要范围 | 当前判断 |
|---|---:|---|---|
| P0 | 3 | Worker 请求隔离、所有者身份授权、下载地址环境耦合 | 应先处理，修复前不应扩大站点共享范围 |
| P1 | 8 | 作业列表解析、作业详情路由、答案与评分、公告去重、附件/XML 解析、JSON 错误处理、HTTP 状态码 | 应逐项补回归测试后修复 |
| P2 | 5 | 登录频率、附件重复下载、上游子请求预算、模块循环依赖、公告测试与构建观测 | 在 P0/P1 后处理 |

## 二、P0：生产风险

### P0-1｜公告读取跨请求共享 Promise

- 位置：ncwu.mjs 中模块级 noticeInflight，以及 readNcwuHtml() 对它的读取、写入和清理。
- 源码现状：模块级 Map 保存正在执行的 fetch Promise，并可能由同一 Worker isolate 中的另一个请求复用。
- 风险：Cloudflare Workers 会复用 isolate，但请求上下文彼此隔离；官方建议不要把请求级状态放在模块全局。此处 Map 保存的是最终解析为纯数据对象的 Promise，而不是直接保存 Response/Request，因此源码本身尚不足以证明每次并发都会触发特定运行时异常。它仍属于跨请求共享的 in-flight 状态，必须用实际 Workers 兼容环境验证，不能把报告中的“必然崩溃”当作已复现事实。
- 修复方向：优先移除模块级 in-flight Promise 合并；只保留可安全复用的纯数据缓存（HTML 字符串、时间戳、URL）。如需同一请求内去重，将 Promise 放在单次调用局部作用域；跨请求缓存使用平台支持的纯数据缓存机制，并验证缓存键、TTL 和请求隔离语义。
- 官方依据：[Workers Best Practices](https://developers.cloudflare.com/workers/best-practices/)；[Errors and exceptions](https://developers.cloudflare.com/workers/observability/errors/)。
- 验收：并发请求相同和不同公告 URL；请求之间不得共享 I/O Promise；缓存命中、过期和失败清理均有测试。

### P0-2｜已登录身份未绑定站点所有者

- 位置：worker.mjs 的 signedIn 判定，以及首页、附件下载、公告 API、状态 API 和 MCP 工具调用入口。
- 源码现状：只判断 oai-authenticated-user-id 是否存在，没有在 Worker 代码中与站点所有者白名单比对。
- 风险条件：如果私有 Site 被误配置为共享或非所有者可访问，其他已登录访客可能借用 Worker 环境变量中的站长学习通账号查询数据。
- 身份字段核验：当前公开的 ChatGPT Sites 文档说明，SIWC 登录后服务端可收到 oai-authenticated-user-email 与 oai-authenticated-user-full-name；公开文档没有列出 oai-authenticated-user-id。因此当前代码依赖的 ID 头必须视为尚未由公开文档确认的实现细节，不能直接假定它是稳定、受支持且不可伪造的授权凭据。
- 原报告修复建议的问题：报告给出的可选白名单表达式在 ALLOWED_USER_IDS 未配置或为空时，会退回“任何已登录用户均通过”的行为；这不是 fail-closed。
- 修复方向：先核实 Sites 的访问控制和请求身份注入边界；优先使用公开文档支持且经真实请求确认的身份字段（例如已验证的登录邮箱），通过私有环境变量配置精确允许名单。名单缺失、为空、身份字段缺失或不匹配均拒绝访问。还应验证 Worker 是否能被绕过 Sites 网关直接访问；若存在直接入口，必须有独立可靠的服务端认证。不要把未证实的请求头当作唯一授权依据。
- 官方依据：[ChatGPT Sites 数据与连接](https://learn.chatgpt.com/docs/sites/data-and-connections)；[创建和使用 ChatGPT Sites](https://help.openai.com/en/articles/20001339-creating-and-using-chatgpt-sites)。
- 验收：未配置白名单、空白名单、非白名单用户、所有者用户、缺少身份头、身份头伪造/外部直连等场景均覆盖；默认行为必须拒绝访问。
- 上线前置：不能猜测或公开所有者 ID；应由维护者在私有安全配置中提供。

### P0-3｜附件下载链接使用硬编码站点 Origin

- 位置：worker.mjs 中固定的 campusOrigin 及 download_homework_attachment 返回下载地址的位置。
- 源码现状：下载 URL 使用固定部署域名拼接。
- 风险：预览、测试、自定义域名或迁移环境可能返回错误站点的下载地址。
- 修复方向：在 Worker 请求入口从当前请求 URL 获取 origin，并通过明确的调用上下文传给下载工具；不要直接信任任意客户端提供的 Host 或 X-Forwarded-Host。
- 验收：主站、预览域名和测试域名分别调用工具，返回的下载地址必须属于当前可信请求 Origin。

## 三、P1：解析与路由缺陷

### P1-1｜作业列表正则可能跨条目匹配，URL 解码顺序不稳

- 位置：upstream.mjs 的 homework()。
- 源码现状：使用跨行非贪婪正则从 li 中提取 data、标题和状态，并对 data 属性先执行 URI 解码再进行 HTML 实体解码。
- 风险：页面结构缺少预期子节点时，正则可能跨越当前 li 匹配后续条目；先对完整 URL 做 percent-decode 可能把 %26、%3D 等参数值中的编码分隔符提前变成真实分隔符。
- 修复方向：使用现有 homeworkTree() 逐个遍历 li[onclick^="goTask"]，在当前节点范围提取 data、标题和状态；HTML 实体解码与 URL 查询参数解码分层处理，不对整条 URL 无条件执行 decodeURIComponent。
- 验收：构造缺少标题/状态子节点的相邻 li、参数值含 %26 / %3D、HTML 实体编码 URL 等回归夹具。

### P1-2｜已提交作业读取没有复用统一详情路由解析器

- 位置：upstream.mjs 的 homeworkRead()。
- 源码现状：允许读取“待批阅/已提交”状态，却直接请求 detail；而 detail() 已通过 homeworkPageForRead() 处理教师题面跳转。
- 风险：上游将作业详情重定向到 /work/dowork 等已授权题面路由时，两个读取路径行为不一致。
- 修复方向：让 homeworkRead() 复用 homeworkPageForRead()，并统一使用其返回的 HTML 内容。
- 验收：已提交、待批阅、普通成绩页和教师题面跳转分别测试；只允许同一课程与作业身份的已授权路由。

### P1-3｜图片型或公式型参考答案可能被丢弃

- 位置：homework.mjs 构造 published_answer 的位置。
- 源码现状：只有参考答案的纯文本非空时才创建对象；图片和公式提取逻辑虽已存在，但可能因为纯文本为空而不返回。
- 修复方向：分别提取文本、图片和公式；其中任一有内容时保留 published_answer，同时保留现有答案可见性判断。
- 验收：纯文本、纯图片、纯公式、文本加图片、隐藏答案等夹具。

### P1-4｜满分题缺少判分图标时 verdict 可能为空

- 位置：homework.mjs 的 questionMarks()。
- 源码现状：可根据分数识别低于满分的部分得分或错误，但在没有图标且分数等于满分时不会补充 correct。
- 修复方向：仅当当前 verdict 仍为空、题目满分大于 0、有效得分等于满分时，才补充 correct；不得覆盖明确的错误或部分得分证据。
- 验收：图标缺失但满分、正确图标、错误图标、部分得分和无分数信息分别测试。

### P1-5｜公告按标题全局去重会误删不同公告

- 位置：ncwu.mjs 的 ncwuList() 去重逻辑。
- 源码现状：除 URL 外还按规范化标题跨栏目全局去重。
- 风险：不同年份、不同部门发布的同名通知可能被误删。
- 修复方向：优先以规范化公告 URL 去重；如确需合并跨栏目转载，使用日期与标题组合键，并保留来源信息。
- 验收：同 URL 多栏目重复、不同 URL 同标题、不同日期同标题三组数据。

### P1-6｜附件发现与 DOCX 段落解析存在边界问题

- 位置：attachments.mjs 的下载策略识别、DOCX 段落解析和格式提示。
- 源码现状：下载许可字段通过原始 HTML 正则提取，可能命中注释；DOCX 段落通过非嵌套正则匹配；错误提示没有列出已支持的 TXT/CSV/PY。
- 修复方向：解析前排除 HTML 注释；DOCX XML 使用标签栈或 XML 解析器正确处理嵌套结构；同步错误提示与实际支持格式。
- 验收：注释中包含许可字段、真实字段存在/缺失、含文本框的嵌套段落、损坏 XML，以及 TXT/CSV/PY 格式提示。

### P1-7｜JSON 解析异常、通知关键词与成绩类型处理不统一

- 位置：upstream.mjs 的课表和通知 JSON 读取，以及 notices() 和 homeworkMetadata()。
- 源码现状：课表与通知路径存在未统一包装的 JSON.parse；通知标题与正文直接拼接且关键词大小写敏感；作业元数据得分被保留为字符串，并从整页纯文本中提取。
- 修复方向：引入统一 JSON 解析包装并转换为可识别的 CampusError；关键词比较使用统一 Unicode 规范化和大小写处理，标题与正文间增加分隔；得分转换为数字，并限定在明确的元数据区域提取。
- 验收：非法 JSON、空响应、大小写不同关键词、标题尾部与正文开头连词、页面其他区域出现“得分”字样等夹具。

### P1-8｜华水 API 将上游故障统一伪装成 HTTP 400

- 位置：worker.mjs 的 /api/ncwu 错误处理。
- 源码现状：参数错误、官网超时、上游 5xx 等异常均统一返回 400。
- 修复方向：区分客户端参数错误与上游依赖故障；参数校验错误返回 400，上游超时或服务异常返回 502/504，并保留不泄露内部细节的错误消息。
- 验收：非法参数、官网 404、上游 5xx、超时、重定向被拒绝等场景分别检查 HTTP 状态码。

## 四、P2：性能与架构

### P2-1｜每次工具调用都重新登录

- 位置：worker.mjs 的 invoke() 与 upstream.mjs 的 login()。
- 源码现状：每次非公开查询工具调用都会创建新的 Campus 并执行登录；登录流程包括登录页、登录提交和会话验证请求。
- 风险：Agent 连续调用多个工具时会重复产生认证请求，增加延迟和触发上游频控的概率。
- 修复方向：评估短时 Cookie 数据复用，但必须先明确账号隔离、凭据轮换、Cookie 过期、401/302 失效清理和并发刷新策略。只缓存纯数据，不跨请求复用 I/O Promise；不要把 Cookie 写入日志或公开存储。
- 验收：缓存命中、过期、凭据变更、会话失效、并发刷新和认证失败场景。

### P2-2｜附件下载工具先完整下载文件，用户点击后又下载一次

- 位置：worker.mjs 的 download_homework_attachment 与 /api/homework-attachment。
- 源码现状：MCP 工具为取得文件名和字节长度先读取完整附件，随后返回下载 URL；浏览器请求该 URL 时又完整下载一次。
- 风险：增加重复上游请求和内存占用，8 MiB 文件会被重复传输。
- 修复方向：先验证附件元数据和可下载状态，再签发受站点身份保护的下载 URL；实际字节只在下载端点被调用时读取一次。若需要大小信息，优先使用可靠元数据，不假定上游一定支持 HEAD。
- 验收：工具调用阶段不读取附件正文；用户实际下载时只产生一次文件正文请求；权限校验仍有效。

### P2-3｜截止日期查询可能超过单次上游子请求预算

- 位置：worker.mjs 的 list_homework 与 upstream.mjs 的请求计数。
- 源码现状：允许每页最多 20 份作业；开启 include_deadlines 后串行逐份查询详情。每次 Worker 工具调用的 Campus 请求计数上限为 45。
- 风险：登录、课程与作业列表请求加上多份详情及重定向后，最坏情况可能超过 45 次限制。
- 修复方向：仅在开启截止日期查询时收紧每页数量，并使用受控并发池；保留总子请求硬上限，发生预算不足时返回明确的分页提示。
- 验收：用 mock 统计请求总数，覆盖无重定向和多跳重定向；最坏路径不得越过硬上限。

### P2-4｜upstream 与 attachments 存在双向模块引用

- 位置：upstream.mjs 和 attachments.mjs 的顶层 import。
- 源码现状：上游模块引用附件处理，附件模块又引用上游模块的错误类型和解码函数。
- 风险：形成循环 ESM 依赖，增加初始化顺序和长期维护复杂度。
- 修复方向：把 CampusError、HTML decode 和安全 URI decode 等无业务依赖的通用逻辑移到 shared.mjs；确保附件与上游模块不再互相引用。
- 验收：静态依赖图无循环；所有模块可独立导入；现有测试全部通过。

### P2-5｜公告模块缺少独立测试，构建产物缺少体积记录

- 位置：ncwu.mjs、测试目录和 build.mjs。
- 源码现状：已有公告解析实现，但归档中没有 ncwu.test.mjs；构建脚本生成 Worker bundle，但不输出产物体积摘要。
- 修复方向：补充公告列表解析、跨栏目去重、正文和附件、重定向/SSRF 边界、并发缓存和错误状态码测试；构建后输出 bundle 字节数，便于观察依赖变化。
- 验收：公告模块有独立回归测试；npm test、npm run build 成功；构建产物体积可见。

## 五、对原修复方案的必要修正

1. **身份白名单必须 fail-closed。** 原报告建议的可选白名单在未配置时仍放行所有已登录用户，不能直接照抄。应要求非空所有者白名单，未配置即拒绝访问。
2. **不能把静态风险描述成已复现生产故障。** 本审计确认代码模式存在，但 P0-1 的 Workers 跨请求异常仍应通过并发测试和受控环境验证。
3. **不要用未经验证的 Host 头生成下载 URL。** 应从可信的 Worker 请求 URL 获取 origin，并验证 Sites 代理对外部请求头的处理方式。
4. **Cookie 缓存不是简单加 Map。** 必须定义会话失效、凭据轮换、并发刷新和隔离策略；不能为减少登录请求而弱化认证。
5. **子请求数应通过 mock 计数器验证。** 报告中的 66 次和优化后不超过 30 次是按请求路径作出的预算估算，最终以测试测量为准。
6. **依赖缺失应准确描述。** v39 的 package.json 和 package-lock.json 均声明并锁定 unpdf@3.0.0。本次审计环境只是没有安装该依赖，npm ci 执行超时；不能说源码归档没有声明依赖。

## 六、修复顺序与发布门禁

| 阶段 | 范围 | 合并前验收 |
|---|---|---|
| 阶段 1：安全止血 | P0-1、P0-2、P0-3，并修正 /api/ncwu 状态语义 | 并发请求、所有者白名单、默认拒绝、不同 Origin、上游故障状态码测试 |
| 阶段 2：正确性修复 | P1-1 至 P1-8 | 每项至少一个回归测试；作业、附件、公告测试全绿 |
| 阶段 3：性能与解耦 | P2-1 至 P2-5 | 请求预算、附件单次下载、无循环依赖、完整构建与测试 |

**发布原则：** 修复应在维护者原有 v39 源码上增量进行，保留只读工具边界、上游域名/路径白名单、SSRF 重定向校验、附件 8 MiB 流式限流和 ZIP 解压边界。不得以第三方仓库替换维护者实现，不得在未完成回归测试前部署线上 Site。

## 七、本次审计环境的实际测试记录

- 12 个 .mjs 文件均通过 node --check。
- homework.test.mjs 的 4 个测试子项通过（4/4）。
- 完整 npm test 未通过：attachments.test.mjs 与 mock.test.mjs 在模块加载阶段因本地未安装 unpdf 而失败；这不是测试断言失败。
- package.json 和 package-lock.json 已声明 unpdf@3.0.0 与 esbuild@0.28.2；本地 npm 缓存没有这些依赖。
- npm ci 在当前执行环境中超时，因此未完成完整依赖安装。
- 已尝试 npm run build，但因本地未安装 esbuild 而在模块加载阶段中止；没有对线上 Site 执行部署。

## 八、参考资料

- [Cloudflare Workers Best Practices：不要把请求级状态放在模块全局](https://developers.cloudflare.com/workers/best-practices/)。
- [Cloudflare Workers Errors：跨请求访问 I/O 对象的错误说明](https://developers.cloudflare.com/workers/observability/errors/)。
- [OpenAI ChatGPT Sites：数据与连接、身份请求头说明](https://learn.chatgpt.com/docs/sites/data-and-connections)。
- [OpenAI Help Center：ChatGPT Sites 的分享、私有访问与登录说明](https://help.openai.com/en/articles/20001339-creating-and-using-chatgpt-sites)。

## 九、本次仓库操作边界

本次提交只更新公开 MCP Hub 的中文审计说明、索引和更新日志。没有修改 v39 原始源码，没有更改私有 Site、环境变量或线上部署，也没有把含私有 Hosting 元数据的 ZIP 或 HTML 原始报告提交到公开仓库。
