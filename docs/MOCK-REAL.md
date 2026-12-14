# CODING Mock / Real 切换说明

## 1. 配置项完整清单

所有字段都写在 Profile 的 `cordis.patch.yml` 中 `- id: devstudio` 的 `config`
下。除特别标注外均可省略，省略时使用默认值。

### `coding`

| 字段 | 默认值 | 必填 | 说明 |
| --- | --- | --- | --- |
| `mode` | `mock` | 否 | `mock` 使用 `document.yaml` 结构的 Mock 响应；切真实数据填 `real` |
| `gateway` | `http://tpl.coding.udp.cntaiping.com/open-api` | 否 | 真实 CODING 网关基址，等价于 `baseUrl`。默认指向公司内部网关；走公有云时填 `https://{team}.coding.net/open-api` 并配置 `team`；末尾 `/` 会自动去掉 |
| `team` | `''` | 公有云必填 | 公有云用于替换 `gateway` 中的 `{team}`；私有网关不含占位符时可留空 |
| `authMode` | `token` | 否 | `token` 使用 `Authorization: token <令牌>`；`oauth` 使用 `Authorization: Bearer <令牌>` |
| `tokenRef` | `CODING_ACCESS_TOKEN` | 否 | DSH 凭据名称，不是令牌本身；真实模式按该名称解析令牌 |
| `pageSize` | `50` | 否 | 迭代、事项列表的分页大小 |
| `maxPages` | `10` | 否 | 列表最多翻页数 |
| `timeoutMs` | `15000` | 否 | 单次网关请求超时，单位毫秒 |
| `gitHost` | `e.coding.udp.cntaiping.com` | 否 | `coding_git` 只对该主机注入凭据，其它主机一律拒绝 |
| `gitRoot` | 空（自动） | 否 | 从 CODING 拉取的代码的默认存放目录，只接受绝对路径。留空：有会话工作区时用 `<工作区>/.devstudio/git`，否则用用户目录下的 `.dsh/devstudio/git`（Windows `C:\Users\<用户名>\.dsh\devstudio\git`，macOS/Linux `~/.dsh/devstudio/git`）；填相对路径会直接报错 |

### `cache`

均为可选项，单位毫秒，只影响缓存新鲜度，不影响数据契约。

| 字段 | 默认值 |
| --- | --- |
| `projectsTtlMs` | `600000`（10 分钟） |
| `iterationsTtlMs` | `300000`（5 分钟） |
| `issuesTtlMs` | `120000`（2 分钟） |
| `detailTtlMs` | `60000`（1 分钟） |
| `relationsTtlMs` | `300000`（5 分钟） |

### `workspace`

| 字段 | 默认值 | 必填 | 说明 |
| --- | --- | --- | --- |
| `root` | `.` | 否 | 本地工作区根目录，用于确定打开会话时的工作区。缓存与会话绑定不跟随它，固定存放在 `$DSH_HOME/devstudio/cache`（默认 `~/.dsh/devstudio/cache`） |
| `projectMap` | `{}` | 否 | CODING 项目名到本地目录的映射，用于多项目工作区 |

### 顶层

| 字段 | 默认值 | 必填 | 说明 |
| --- | --- | --- | --- |
| `version` | `0.1.8` | 否 | 健康检查与日志中展示的插件版本，通常无需修改 |

### 网关地址覆盖

- 默认网关是公司内部地址 `http://tpl.coding.udp.cntaiping.com/open-api`，通常不需要改。
- 走公有云时把 `coding.gateway` 改成 `https://{team}.coding.net/open-api`，并填写
  `coding.team`；`{team}` 会被自动替换。
- 其它私有部署或自定义域名直接把 `coding.gateway` 改成完整 API 根地址，例如
  `https://coding.example.com/open-api`。基址不含 `{team}` 时，`coding.team`
  可以留空。
- `CodingClient` 会先请求该基址；当基址以 `/open-api` 结尾时，还会自动尝试
  `.../open-api/<Action>` 和 `.../open-api?action=<Action>` 两种兼容路径。
- 该字段已经是插件配置项，无需修改代码或额外增加 `baseUrl` 字段。

Agent 没有 Mock 开关，始终通过 `ctx.agents.create()` / `resume()` 运行真实 DSH
Agent。缺少模型时 `POST /devstudio/api/sessions` 返回 `DSH_UNAVAILABLE`；真实模式
缺少令牌时返回 `AUTH_REQUIRED`。两条路径都不会伪造 Agent 回答。

## 2. 切真实数据的最小清单

可以在「插件 → 已安装插件 → DevStudio」详情页的配置区直接修改下列字段并保存；
保存会写回当前 Profile 的 `cordis.patch.yml`，并立即重建数据源连接。也可以手动编辑
Profile 的 `cordis.patch.yml`。

1. 在 Profile 的 `cordis.patch.yml` 中把 `coding.mode` 改为 `real`，或在插件详情页切换数据源。
2. 公有云填写 `coding.team`；私有部署填写完整 `coding.gateway`。
3. 确认 `coding.authMode` 与令牌类型匹配（默认 `token`）。
4. 项目列表需要用户 ID：插件会用当前令牌调用 `DescribeCodingCurrentUser` 取
   `User.Id` 并按连接缓存，无需手工配置；该调用失败时项目列表直接返回
   「获取当前用户失败」和上游错误。
4. 在 **插件 → 已安装插件 → DevStudio → 连接** 填写「令牌用户名」和「访问令牌」，
   用户名与令牌保存在同一个 `coding.tokenRef` 凭据引用下。用户名不是机密，保存后会
   回显；令牌只写不回显。真实模式用户名必填，Mock 模式可留空。保存时令牌写入
   `$DSH_HOME/.credentials.yaml`，不写入 `cordis.patch.yml`。手改配置文件时仍只改
   `tokenRef` 名称；如需直接维护凭据文件，可编辑其 `refs:` 段，但不推荐手改。
   需要读项目、迭代、事项、评论、关联；如果使用写工具，还需要评论、改状态、关联
   对应权限。
5. 如果是手改 Profile 补丁，重启 DSH 使其生效；在插件详情页保存的 volatile
   配置会立即生效并重建数据源。
6. 打开 `/devstudio/api/health`，确认 `mode` 为 `real` 且
   `auth.configured` 为 `true`；随后在 DevStudio 中应能看到真实项目列表。

公有云示例：

```yaml
- id: devstudio
  config:
    coding:
      mode: real
      team: your-coding-team
      gateway: http://tpl.coding.udp.cntaiping.com/open-api
      authMode: token
      tokenRef: CODING_ACCESS_TOKEN
```

私有部署示例：

```yaml
- id: devstudio
  config:
    coding:
      mode: real
      gateway: https://coding.example.com/open-api
      authMode: token
      tokenRef: CODING_ACCESS_TOKEN
```

## 3. 验证成功

```bash
# 用启动日志里的 token 换取 Cookie，然后查询健康状态
TOKEN=$(grep -o 'token=[A-Za-z0-9_-]*' /tmp/dsh-web.log | tail -1 | cut -d= -f2)
curl -c /tmp/ds-cookies.txt "http://127.0.0.1:5181/?token=$TOKEN" -o /dev/null
curl -b /tmp/ds-cookies.txt http://127.0.0.1:5181/devstudio/api/health
```

期望返回：

```json
{"data":{"ok":true,"version":"0.1.8","mode":"real","auth":{"configured":true}}}
```

- `auth.configured: false` 或 `AUTH_REQUIRED`：凭据名称与 `coding.tokenRef` 不一致，
  或凭据未配置值。
- `FORBIDDEN`：令牌缺少项目/事项权限。
- `UPSTREAM_ERROR` / `NETWORK_OFFLINE`：检查 `coding.gateway` 是否是完整的 API
  根地址，以及网络是否能访问该域名。

业务代码、前端和路由在 Mock 与真实模式之间不需要改动。

## 4. 共用契约

`src/coding/api.ts` 是唯一数据边界：

```ts
interface CodingApi {
  call<T>(action, body): Promise<{ Response: T; RequestId?: string }>
}
```

- `MockCodingClient` 返回与网关一致的 `Response` 信封和 PascalCase 字段。
- `CodingClient` 返回同一信封，并把 HTTP/业务错误转换为 `CodingError`。
- `readResponse()` 统一解包 `Response` 并把 `Response.Error` 转换为内部错误码。

`test/contract.test.mjs` 启动一个本地 HTTP 网关，把 Mock 的响应原样返回给
`CodingClient`，断言两条路径归一化后的项目、迭代、事项列表、详情、评论、关联和
附件 URL 完全一致，并断言同一个 `ResourceNotFound` 错误码。

## 5. 已对齐的 CODING 接口

| 用途 | Action | Mock 分页/参数 |
| --- | --- | --- |
| 当前用户 | `DescribeCodingCurrentUser` | 无入参，返回 `Response.User.Id` |
| 项目列表 | `DescribeUserProjects` | `UserId`（必填，插件自动获取）、`ProjectName`（可选，模糊筛选） |
| 迭代列表 | `DescribeIterationList` | `Offset` / `Limit`、`Status`、`Keywords` |
| 事项列表 | `DescribeIssueList` | `Offset` / `Limit`、`IssueType`、`Conditions`、`SortKey`、`SortValue` |
| 事项详情 | `DescribeIssue` | `ProjectName`、`IssueCode`、`ShowImageOutUrl` |
| 评论列表 | `DescribeIssueCommentList` | `ProjectName`、`IssueCode`、`ShowFileId` |
| 关联缺陷 | `DescribeRequirementDefectRelation` | `ProjectName`、`RequirementCode` |
| 附件地址 | `DescribeIssueFileUrl` | `ProjectName`、`IssueCode`、`FileId` |
| 状态列表 | `DescribeProjectIssueStatusList` | `ProjectName`、`IssueType` |
| 创建评论 | `CreateIssueComment` | `ProjectName`、`IssueCode`、`Content`、`ParentId` |
| 修改状态 | `ModifyIssue` | `ProjectName`、`IssueCode`、`StatusId` |
| 创建关联 | `CreateRequirementDefectRelation` | `ProjectName`、`RequirementCode`、`DefectCode` |

Mock 覆盖的完整字段：

- 当前用户：`User.Id/Status/Email/GlobalKey/Avatar/Name/NamePinYin/Phone/PhoneRegionCode/Region/TeamId`
- 项目：`Id/CreatedAt/UpdatedAt/Status/Type/MaxMember/Name/DisplayName/Description/Icon/TeamOwnerId/UserOwnerId/StartDate/EndDate/TeamId/IsDemo/Archived/ProgramIds`
- 迭代：`Name/Code/Goal/StartAt/EndAt/Assignee/Creator/Starter/Completer/Status/WaitProcessCount/ProcessingCount/CompletedCount/CompletedPercent/CreatedAt/UpdatedAt`
- 事项列表：`IssueListData` 的全部 output-required 字段，包括 `Iteration`、`IssueTypeDetail`、`IssueTypeId`
- 事项详情：`IssueDetail` 的全部 output-required 字段，包括 `Assignee`、`Creator`、`Files`、`Epic`、`Parent`、`Labels`、`CustomFields`、`ThirdLinks`、`Watchers`、`Project`
- 附件：`FileId/Name/Size/Type/Url`
- 评论：`CommentId/ParentId/Content/RawContent/CreatorId/CreatedAt/UpdatedAt/FileId`
- 关联事项：`IssueSimpleData` 全部 output-required 字段

## 6. 错误码

Mock 和真实客户端都使用文档中的 `Response.Error.Code`：

| CODING Code | 内部错误 | HTTP |
| --- | --- | --- |
| `AuthFailure` / `UnauthorizedOperation` | `AUTH_EXPIRED` | 401 |
| `OperationDenied` | `FORBIDDEN` | 403 |
| `ResourceNotFound` | `NOT_FOUND` | 404 |
| `InvalidParameter` / `InvalidParameterValue` / `MissingParameter` | `INVALID_ARGUMENT` | 400 |
| `RequestLimitExceeded` / `LimitExceeded` | `RATE_LIMITED` | 429 |
| 其他 | `UPSTREAM_ERROR` | 502 |

`CodingError.upstreamCode` 保留原始 CODING Code，便于排查。

## 7. 会话、上下文与写操作

- 打开对话：`POST /devstudio/api/sessions` 按 `项目 + 事项编号` 查找绑定；不存在时
  才 `ctx.agents.create()` 并保存绑定。同一事项重复打开永远复用同一个 session。
- 工作区：创建后调用 `ctx.workspaceRegistry.create(root).attachSession(sessionId)`，
  让原生 Chat 能看到并打开该会话；未提供的宿主（如单测）会跳过这一步。
- 上下文：创建 Agent 后按会话注册一条系统提示段落（`agent.ctx` 作用域，
  `devstudio.issue-context`），只含「项目名称」「事项类型」和「事项编号（Issue code）」。它不进入
  对话记录、不唤醒回合，也不写标题、描述、评论或关联；文本只陈述事实，不要求模型
  立即查询。宿主没有 `systemPrompt` 服务时退化为一则来源为
  `{ kind: 'devstudio', form: 'snapshot', sections }` 的上下文消息，Web 端按上下文
  条目渲染，不会显示成用户发言。会话被恢复/清理/压缩时通过 `agent/created` 重新注册。
- 工具：只注册一个 `coding_open_api`，入参是 `{ Action, params }`。`params` 是
  JSON 字符串，解析成对象后原样透传给 CODING，不改名、不补齐；解析失败或结果不是
  对象时直接报参数错误。缺少业务参数时按上游错误返回，由模型根据注入的项目名称、
  事项类型和事项编号自行组装。
- Git：另注册只读工具 `coding_git`，支持 clone/fetch/pull/ls-remote/status/log/
  branch/checkout/switch；不支持 push 或任何写远端操作。它只在 `gitHost` 匹配时
  由服务端注入用户名和令牌，地址与输出都不含凭据，且所有仓库必须位于 `gitRoot` 下。
- Action 白名单：配置项 `coding.actionWhitelist`，默认是第 5 节的 12 个 Action。
  可在插件配置页逐行编辑；不在白名单中的 Action 会在发请求前直接拒绝。
- 返回值：统一为 `{ action, data, truncated? }`；`data` 是 CODING 原始 `Response`
  的 JSON 字符串，不做字段归一化。超过 `coding.maxResultChars`（默认 100000，可在
  配置页修改）时截断，标记 `truncated`，并在字符串末尾追加「已截断」说明。错误保留
  内部 `code`、上游错误码和 `RequestId`。
- 写后缓存：`callOpenApi` 成功后发出 `devstudio/openapi-write` 事件，由缓存侧订阅
  并失效对应事项/评论/关联缓存；通用调用路径本身不直接清缓存。
- 审批：`Describe*` 直接放行；写操作跟随宿主权限预设——`read-only` 拒绝，
  `workspace-write`/`custom` 弹确认，`danger-full-access` 直接执行，`auto` 交给
  自动审查；拿不到预设时回退到宿主审批策略（`never` 放行，其余确认）。
- 重试：读 Action 保留客户端重试和地址回退；写 Action 只发一次请求，避免重复提交。
- 审计：写操作在没有人工确认的情况下执行时（完全权限、auto 放行或 `policy=never`），
  记录一条 info 日志，只含 Action 名和时间戳，不记录参数、响应或令牌。
- 会话恢复：`SessionRuntime` 优先使用 `ctx.agents.get()`，必要时调用
  `ctx.agents.resume()`；失败返回 `DSH_UNAVAILABLE`。

## 8. 测试与验证

```bash
cd /path/to/devstudio-dsh
npm run check
```

重点测试：

- `test/contract.test.mjs`：Mock 与真实 HTTP 客户端共用请求/响应/错误契约
- `test/mock.test.mjs`：完整字段、Offset/Limit 分页、文档错误码
- `test/e2e.test.mjs`：Mock CODING + 真实 Agent 的浏览、会话复用、上下文注入、
  写前确认与写后读回
- `test/routes.test.mjs`：会话路由、错误码、Mock 附件预览

当前环境没有 CODING 令牌，因此真实网关未实测；也没有真实模型令牌，浏览器验证
使用本地脚本化 Mock 模型跑通「打开事项 → 打开对话 → Agent 自取详情并回答」。
