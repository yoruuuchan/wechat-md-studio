# AI 写作与单稿件 Remote MCP

[项目首页](../README.md) · [稿件与编辑器](documents.md) · [验证导航](verification.md)

## 普通用户：AI 帮我写

芦苇编辑器左栏的「AI 帮我写」无需登录。点「复制提示词」，补上主题、读者、资料与篇幅，交给常用的 AI。
提示词里有两个独立成行的地址。[芦苇原文](https://wechat.yoru-and-akari.dev/skill.md)打不开或内容不全时，
AI 可以改读 [GitHub 原文](https://raw.githubusercontent.com/yoruuuchan/wechat-md-studio/master/skills/wechat-typesetter/SKILL.md)。
写稿只需要第一节，读完「交稿前检查」即可。两个链接都读不全时，点「复制完整 Skill」粘贴给 AI。写完把 Markdown 粘回编辑器。

「复制 Skill 地址」只复制芦苇原文地址。需要网页格式时可打开 [HTML 版](https://wechat.yoru-and-akari.dev/skill)。
[writing-skill.ts](../api/lib/writing-skill.ts) 在构建时直接嵌入仓库的
[wechat-typesetter/SKILL.md](../skills/wechat-typesetter/SKILL.md)，公开路由、网页复制和 MCP 读取共用它。
前半部分是可独立使用的写作规则与模板；后半部分保留 Remote MCP、Agent REST / Python 客户端能力。
它不包含任何访问令牌。
公开路由返回 UTF-8 `text/plain` 原始 Markdown，方便网页文本读取器读取；MCP 资源仍标记为
`text/markdown`。网站不为某个 AI 单独维护副本。

## 普通用户：AI 画图表

「AI 画图表」和「AI 帮我写」在编辑器左栏并排，交互相同，只是把内容交给外部图表 Skill 而不是本站写作 Skill：
提示词让 AI 先读 [diagram-design-zh](https://github.com/patrick-xin/diagram-design-zh) 的
[SKILL.md](https://github.com/patrick-xin/diagram-design-zh/blob/main/skills/diagram-design-zh/SKILL.md)，
按内容选图表类型、按其中的中文排版规范制图，并优先导出适合公众号正文的 PNG（Skill 的 doc-inline 尺寸、2 倍率）。

弹窗本身只讲一眼能看完的话：顶部三张成品示例（架构图 / 流程图 / 柱状图）点开进入
[上游在线画廊](https://patrick-xin.github.io/diagram-design-zh/)看全部 45 种类型，下面一个提示词框加「复制提示词」，
再加一个 Skill 地址与「复制 Skill 地址」，末尾一行署名。示例图是打包进仓库的本地文件，
许可与取用方式见 [NOTICE](../LICENSES/NOTICE.md) 第六节——不热链上游图床，国内网络也不受影响。

这个 Skill 不在本仓库、也不在本站图床：芦苇只提供入口、复制动作和来源致谢，不接入模型 API，没有图表编辑器，
也不代理生成服务。作者 patrick-xin（MIT），其中文排版规则基于英文原版
[cathrynlavery/diagram-design](https://github.com/cathrynlavery/diagram-design)（Cathryn Lavery）。
要把整个 Skill 装进能读本地 Skill 的 agent，按上游 README 的 `npx skills add …` 命令即可。

AI 交付的 PNG 由用户自己拖进编辑器或用工具栏上传，走现有图片链路进素材库并插到光标处；本入口不自动上传。

## 只让 AI 改一个平台

在顶栏切到目标平台，打开预览上方的「单独调整」（已经改过时显示「调整本版」），再选「AI 改编」。

- **复制提示词。** 查看提示词中的底稿，确认适合分享后交给自己的 AI。把返回的 Markdown 粘回窗口并应用，整稿只替换当前平台的调整。
- **直接连接。** 先应用手头的修改，再点「让我的 AI 直接改这个版本」。核对授权窗口里的平台名称，创建连接，再按下方标准接入信息配置客户端。连接只提供该版的稿名和 Markdown。当前版本中仍跟随底稿的文字也会发给客户端。请先在该版本隐藏不适合分享的段落。
- **改写之后。** AI 回写的正文成为该平台的独立版本。共享底稿、稿名和其他版本保持原样。所选封面如果已被移除，发布前需要重选或恢复默认。若底稿变化导致隐藏等调整无法匹配，浏览器暂停该版的自动同步，待核对后继续。

同一篇同时使用一个连接。更换授权范围时先撤销旧连接，再为目标版本创建新连接。平台使用独立的临时副本标识，切换预览不会扩大已有授权。

## 高级用户：授权当前稿件

1. 打开编辑器右栏「设置」→「高级功能」→「AI 直接编辑当前稿件」。未登录也能使用。
2. 点击「授权当前稿件并创建连接」，复制 MCP 配置，或分别复制地址与 Authorization。
3. 在自己的客户端接入，让 AI 先读写作 Skill、再读当前稿件，修改时回传读取到的 hash。
4. 浏览器保持打开时自动同步 AI 修改；本机输入也同步到临时副本。关闭后再打开同一篇会继续同步。
5. 双方都有未同步的改动时暂停，明确选择「两边都留 / 保留本机版本 / 采用 AI 版本」。
6. 「撤销授权」立即使令牌失效，并删除临时副本；本机完整正文继续保存和编辑。

创建时将当前正文上传到临时服务端副本，授权默认 24 小时。它不是站长的云端草稿箱，也不是公共分享链接。
底稿授权绑定创建连接时的游客与本机稿件 id。改底稿也会影响仍跟随底稿的内容。切换稿件不会改变已发出令牌的范围。
每篇需要单独授权。游客 Cookie 清除、令牌到期或被撤销后，需要重新创建连接。
本机索引保留连接 id、名称、已确认 hash 和可选的平台绑定。原始 Bearer 只保存在当前页面内存，刷新后需重新生成接入信息。
重新生成立即失效旧令牌，不延长授权期限。

## 标准接入信息

| 字段 | 值 |
|---|---|
| URL | `https://wechat.yoru-and-akari.dev/api/mcp` |
| 传输 | Streamable HTTP |
| 请求头 | `Authorization: Bearer <页面创建的单稿件令牌>` |
| 身份 | 单篇临时 Bearer，无需站长口令或 `AGENT_TOKENS` |

使用官方 `@modelcontextprotocol/sdk` 的无状态 HTTP transport。POST 支持 initialize、通知、tools 与 resources；
不保持 SSE 流或会话，GET / DELETE 返回 405。没有有效授权的请求返回 401。
SDK 客户端按 MCP 标准发送 `Accept: application/json, text/event-stream`。
客户端无需发送浏览器 Origin；发送时必须匹配公开站点 origin。

通用 JSON 示例（各客户端字段以其自身配置为准）：

```json
{
  "mcpServers": {
    "reed-current": {
      "type": "http",
      "url": "https://wechat.yoru-and-akari.dev/api/mcp",
      "headers": { "Authorization": "Bearer <单稿件令牌>" }
    }
  }
}
```

Kimi Code 的 MCP 配置支持 `url` 与 `headers`，可按其配置方式加入上述 server。
OpenCode 使用自己的 `mcp` / `type: remote` 格式：

```json
{
  "mcp": {
    "reed-current": {
      "type": "remote",
      "url": "https://wechat.yoru-and-akari.dev/api/mcp",
      "headers": { "Authorization": "Bearer <单稿件令牌>" },
      "oauth": false
    }
  }
}
```

Cherry Studio、Qoder、Claude Code 等按自身界面或配置填写 HTTP 地址和请求头。
令牌不放 URL，不写进聊天、截图、仓库或公开日志。

2026-10-10 已用 OpenCode 1.18.31 原生客户端完成真实接入：初始化、发现工具、读取完整 Skill、
读稿、带原 hash 改稿，打开的匿名浏览器自动收到新内容；同一流程也在公网服务通过。
验收用本地确定性模型响应驱动三个调用，MCP 请求由真实 OpenCode 进程发出，未使用用户模型账号。
其他客户端保留标准接入方式；尚未运行的客户端不计为实测通过。

ChatGPT 自定义连接可能额外要求 OAuth。核心 MCP 保持独立；若增加适配，应以
[yoruuuchan/chatgpt-mcp-connect](https://github.com/yoruuuchan/chatgpt-mcp-connect) 的已验证方案为基线，
完整验证 OAuth metadata / DCR / PKCE / token，再验证 initialize、tools/list 和真实工具调用。
本实现没有将 Bearer 接入等同于 ChatGPT 连接器验收。

客户端事实参考：[Kimi Code MCP 文档](https://www.kimi.com/code/docs/en/kimi-code-cli/customization/mcp.html)、
[OpenCode MCP 文档](https://opencode.ai/docs/mcp-servers/)、
[官方 TypeScript SDK](https://ts.sdk.modelcontextprotocol.io/server)。

## 工具、资源与并发契约

| 工具 | 参数与结果 |
|---|---|
| `read_writing_skill` | 无参数；返回完整 Skill 文本 |
| `read_current_document` | 无参数；返回 `connection` 与 `doc: {name, content, hash, updatedAt}` |
| `update_current_document` | 完整 `content`、必需 `baseHash`、可选 `name`；成功返回 `{ok:true, doc}` |

资源包括公开 Skill URI 和 `mopai://document/current`。后者是保留兼容的资源标识，展示标题使用芦苇；
客户端配置里的 `reed-current` 是可自选的连接名，原有连接名也能继续使用。所有工具 / 资源都重新验证当前令牌。
完整标识说明见 [品牌与兼容](branding.md)。
工具没有稿件 id 选择器、列表、删除、上传图片、通用 workspace 或 `force` 入口。
需加图片时在网页上传，再让 AI 保留正文里的 `img:<key>` 短引用。

稿件 hash 与已有 Agent API 相同：名称与正文共同计算的 sha256 前 16 位，只改名称也会推进版本。更新以读到的 `doc.hash` 作为 `baseHash`，
SQLite 在同一事务里检查版本和授权、执行 CAS 写入。MCP 冲突返回 `isError: true` 与
`{ok:false, error:"conflict", current}`；浏览器 PUT 冲突返回 HTTP 409。
AI 必须重新读稿与合并后再决定，不能拿新 hash 盲目覆盖人工修改。

浏览器每 2 秒检查当前授权稿件，输入约 700ms 后尝试同步。三方比较本机正文 / 名称、已确认版本与服务端版本：
只远端变化时拉取，只本机变化时 CAS 推送，两边变化时提示冲突。每次网络 / hash 等待后重新检查本机输入，
迟到的响应不会盖掉正在输入的正文。网络失败保留本机状态，恢复后重试。
撤销时若最终服务端正文与本机不同，额外保留一篇「AI 版本」，不丢本机正文。

浏览器 Cookie API（同源，`Cache-Control: no-store`）：

| 方法 | `/api/remote-mcp` 下的路径 | 用途 |
|---|---|---|
| POST | `/connections` | `{localDocId,name,content}` 创建；已存在时只读回，不覆盖、不重发旧令牌 |
| GET | `/connections/:localDocId` | 读取此游客的这一篇，失效 / 不存在返回 null |
| PUT | `/connections/:localDocId` | `{connectionId,name,content,baseHash}` CAS 同步 |
| POST | `/connections/:localDocId/rotate` | `{connectionId}` 换令牌，旧令牌立即失效 |
| DELETE | `/connections/:localDocId` | `{connectionId}` 撤销，返回最终副本供本机保留 |

## 数据升级与部署

启动沿用 [connection.ts](../api/queries/connection.ts) 的幂等升级，在现有 SQLite 增加
`remote_mcp_connections` 表与索引，无需手动执行 `db:migrate`，不改变现有 `docs` 列的位置。
临时正文复用 `docs`，`ownerId=0`、独立随机服务端 id、`source=mcp`、`savedAt=null`；
站长 docs / Agent API 只读写 ownerId=1，临时授权副本不会混入站长草稿箱。
访客值沿用 `visitorKey`，令牌仅存 SHA-256 哈希。
撤销在事务内删除授权和正文。到期立即拒绝访问，生产启动及每分钟删除过期副本。

生产应将 `PUBLIC_BASE_URL` 设为公开 HTTPS origin，确保接入地址与浏览器 Origin 验证正确。
新增可选配置 `REMOTE_MCP_TTL_HOURS=24`（1–168）和 `REMOTE_MCP_TOTAL_BYTES=52428800`；
每游客最多 5 条有效连接，每可信来源最多 20 条有效连接、每 UTC 日最多实际新建 40 条，
全站最多 200 条，创建 / 换令牌每 IP 每分钟最多 10 次。来源由 S05 的真实对端 / 可信代理
归一化结果哈希后持久化，数据库不保存原始 IP；更换 Cookie 不能刷新活跃数或当日新建数。
撤销和到期立即释放活跃槽，但当天已经消耗的新建次数不退回；进程重启后从数据库继续计数。
同一 NAT 或办公室出口正常可同时容纳四名各用满 5 条连接的访客，全天可新建 40 条；
超过后给出明确提示，而不是挤掉已有有效副本。
这些上限与匿名图片额度独立；超额不覆盖现有正文。
`/skill.md` 与 `/api/mcp` 需要边缘可访问，不能被登录墙、HTML challenge 或代理重定向替代。
不需要模型密钥、额外 OAuth secrets 或新域名。

验证入口为 [cdp-verify-remote-mcp.mjs](../scripts/cdp-verify-remote-mcp.mjs)；
相邻测试覆盖 Skill 同源、游客 / 稿件隔离、CAS、撤销、到期、额度与旧数据库升级。
