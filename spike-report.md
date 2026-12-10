# M0 骨架验证报告

日期：2026-12-04
DSH 版本：`@deepseek-ai/dsh@0.2.2-rc.5`
Node：v26.0.0
包管理：npm 11（插件安装需要 pnpm，测试时用本地 `pnpm@10.34.9` 加入 PATH）

## 验证结论

| 项 | 结果 | 证据 |
|---|---|---|
| DSH web 启动 | 通过 | `dsh --profile devstudio-test --no-open --port 5181` 启动成功 |
| 组合包安装 | 通过 | `dsh plugin --profile ... add <checkout>` 写入 `dsh.profile.bundles` |
| 配置层合并 | 通过 | `--dump-config` 出现 `# == @devstudio/dsh-coding` 与 `id: devstudio` |
| Host 插件加载 | 通过 | 日志 `[devstudio] plugin loaded v0.1.0`，无未激活条目 |
| webServer 路由 | 通过 | `GET /devstudio/api/health` 返回 200 与 `{ok:true,version:"0.1.0"}` |
| 信任围栏 | 通过 | 带 token cookie 返回 200；无 cookie 由 `requestRejection` 拦截 |
| Client bundle 注册 | 通过 | index 启动图中出现 `@devstudio/dsh-coding`，`/plugins/??@devstudio/dsh-coding/client.js&rev=...` 返回 200 |
| Client 渲染 | 通过 | 侧边栏出现 DevStudio；面板渲染 项目/迭代/事项/详情 四列 |
| 工具注册 | 通过（无报错） | 插件加载即调用 `ctx.tools.register`，未抛错 |
| skills / commands 注册 | 通过（无报错） | 4 个 skill 与 5 个命令注册未抛错 |
| 真实 CODING 调用 | 未验证 | 测试 profile 未配置 `CODING_ACCESS_TOKEN` |
| Agent create/followup | 未验证 | 测试 profile 未配置模型；需要实际模型凭据 |
| ctx.storage | 未采用 | 见下方“降级选择” |

## 实测到的 API 偏差与适配

1. **CODING 网关**
   文档示例是 `POST https://{team}.coding.net/open-api`，`Action` 放在 JSON body。
   实现以 body 为主，遇到 404/405 再尝试 `/open-api/<Action>` 与 `?action=` 两种历史形式。
2. **事项列表参数**
   使用 `PageNumber` / `PageSize` / `Conditions[]` / `SortKey` / `SortValue`；
   不是方案初稿里的 `Offset` / `Limit`。
3. **迭代标识**
   迭代只有 `Code`（数字），没有稳定 `Id`；归一化后 `id` 取 `Id ?? Code`，`code` 一律转字符串。
4. **响应外层差异**
   项目在 `Response.Data.ProjectList`；事项详情在 `Response.Issue`；
   评论在 `Response.CommentList`；关联在 `Response.Issues`（入参是 `RequirementCode`）。
   归一化层同时兼容完整信封与已解包的 `Response`。
5. **webServer 路由形态**
   `register({ kind, path, resource })` 面向 Fetch `Request/Response`，但只回答 GET/HEAD；
   本项目需要 POST，因此注册 Node 风格的 `handler(req, res)`。
6. **Cordis 服务访问**
   未在 `inject` 声明的服务即使使用可选链也会抛
   `cannot get property "systemPrompt" without inject`。
   `credentials` / `connection` / `systemPrompt` / `logger` 改用 `ctx.get(name)` 读取，
   避免让插件依赖可选的部署能力。
7. **侧边栏与主面板**
   `sidebar.panellist` 用 `id`，`main` 用 `key`，两者必须相同（`devstudio`）；
   `label` 是函数；点击侧边栏由侧边栏自己负责切换主面板。
8. **Client bundle 协议**
   必须是 `window.__ModuleLoader__.load({ id, factory: require => ... })`，
   `id` 等于包名。构建脚本用 esbuild CJS + banner/footer 生成，平台模块
   （react、cordis、ui-slots 等）保持 external。
9. **Agent API**
   `ctx.agents.create({ sessionId, meta: { cwd } })`，返回 `{ agent, dispose }`；
   没有 `handle.sessionId`。消息用 `agent.followup(UserMessage)`。
   本包不运行时 import `@deepseek-ai/*`，`UserMessage` 按 `{ id, role, content, source }` 本地构造。
10. **存储**
    `ctx.storage` 的域存储需要 schema + backend 打开，超出缓存需求。
    当前用 `.devstudio/cache` 下的文件 KV，实现与方案 §7.6 相同的 `KV` 接口，
    后续可替换为 `ctx.storage` 而不影响缓存与绑定逻辑。

## 降级选择

- **存储**：文件 KV（`src/kv.ts`）。理由见上；接口保持可替换。
- **凭据**：通过 `ctx.get('credentials')` 读取，缺失时视为未配置，不阻塞插件加载。
- **信任围栏**：读取 `ctx.get('connection')`；缺失时跳过（仅限未启用该能力的部署）。
- **CODING 迭代筛选**：按文档发送 `Conditions: [{Key:'ITERATION', Value}]`；
  真实语义（Id 还是 Code）待有令牌后验证，未做本地二次过滤。

## 未覆盖 / 下一步

1. 在「插件 → 已安装插件 → DevStudio → 连接」中填写真实 CODING 访问令牌后跑通
   `projects → iterations → issues → detail → comments → relations`。
2. 配置模型后验证 `agents.create` + `followup`，以及 `openSession` 后原生 Chat 的可见性。
3. 用真实响应校准 `ITERATION` 条件、评论分页与附件 URL 字段。
4. M2 的产物面板（会话打开后 Markdown 渲染）与 M3 的审批状态机端到端测试。

## 演示数据与审批闭环（2026-12-06）

当前环境没有真实 CODING 令牌与模型，因此默认走完整 Mock 链路，保证开箱即用；
真实链路保留在同一个 `CodingApi` 边界后面，切换只改配置。

| 开关 | 默认 | 说明 |
|---|---|---|
| `coding.mode` | `mock` | `mock` 使用内置确定性数据；`real` 走真实网关（需 `coding.tokenRef`） |
| `agent.mode` | `auto` | `mock` 固定演示 Agent；`real` 固定真实 Agent；`auto` 在 Mock CODING 下用演示 Agent，真实模式下创建失败则回退演示 Agent |

Mock 覆盖：

- 项目、迭代、事项列表（按迭代/类型/状态/关键字过滤与分页）
- 事项详情、附件元数据、评论（HTML 清洗）、需求关联缺陷
- 附件 URL 与 `/devstudio/api/mock/attachments/<fileId>` 纯文本预览
- 缓存 key 带模式前缀，避免 Mock/真实数据互相污染

审批闭环：

- `POST /api/runs`：Mock 模式直接生成 analyze 产物，状态为 `waiting_approval`
- `GET /api/runs/:sessionId`：绑定 + manifest
- `GET /api/runs/:sessionId/artifacts/:stage`：读取指定阶段最新版本内容
- `POST /api/runs/:sessionId/stage`：`start` / `approve` / `reject` / `retry`
- 通过后自动推进到下一阶段并生成产物；打回/重试生成新版本并保留历史
- 客户端新增“Agent 产物”页签：阶段时间线、Markdown 原文、审批按钮与打回意见

验证结果：

| 项 | 结果 | 证据 |
|---|---|---|
| Mock 浏览链路 | 通过 | `test/mock.test.mjs` 覆盖 projects→iterations→issues→detail→comments→relations→attachment |
| Mock 阶段推进 | 通过 | start→approve→reject(v2)→approve→…→approved，manifest 共 4 个已批版本 |
| 插件级开箱流程 | 通过 | `test/e2e.test.mjs` 以 DSH 同款 `apply + webServer` 走通全链路，无需令牌/模型 |
| 路由 | 通过 | 新增 health.mode、Mock 附件 raw 响应、产物读取路由测试 |
| DSH 运行时 | 通过 | `dsh@0.2.2-rc.5` 加载 `[devstudio] plugin loaded v0.1.0`，health 返回 `mode=mock` |
| 浏览器演示 | 通过 | 侧边栏 DevStudio → 3 个项目/2 个迭代/事项 #101 → 分析 → 产物页签 → 通过后时间线推进 |
| 构建/类型/测试 | 通过 | `npm run check`：29 项测试全部通过 |

尚未验证：真实 CODING 响应、真实模型下的 Agent 产物。
