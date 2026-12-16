# 从 DevStudio 打开的会话落在哪个工作区

结论：**跟宿主侧栏新建会话一致——加入宿主自己的默认工作区**，插件不再自己决定目录、也不再自建工作区。
宿主代码按本机安装的 DSH 0.3.0-rc.1 核对，路径为
`~/dsh-runner/node_modules/@deepseek-ai/<包>/src/...`；插件侧路径相对本仓库。

## 现在的做法

1. **取宿主默认工作区**（`ensureIssueSession` 里的 `resolveHostWorkspace`）：
   - 宿主工作区 Remote `workspaceController` 的 `initializeDefault()` 返回首次使用的默认工作区
     （保留身份，目录策略是「资源库下的 `default-workspace`」）；
   - 用返回的 `workspaceId` 从 `workspaceRegistry.get(id)` 取实体；
   - 没有默认工作区（或没有该 Remote）时，退回 `workspaceRegistry.list()[0]`，即侧栏列表的第一行；
   - 两者都没有（部署没挂工作区）时返回空，走下文「没有工作区」分支。
2. **建会话的两步与宿主 `session.create({ workspaceId })` 完全相同**：
   `ctx.agents.create({ meta: { cwd: workspace.path } })` → `workspace.attachSession(sessionId)`。
   宿主自己的实现就是这两步（`dsh-api-session-controller/src/commands.ts:132`、`:145-155`）。
3. **不传 `workspaceId` 的原因**：`ctx.agents.create` 没有 `workspaceId` 参数；带 `workspaceId` 的入口是
   宿主给客户端用的 `session.create` RPC。按 path 建 + attach 得到的 `SessionHeader.cwd` 与工作区记账
   与之一致（attach 只比较 header cwd 与工作区路径，`dsh-workspace/src/entity.ts:123-159`）。

## 「默认工作区」在宿主里的确切定义

- 持久化状态里叫 `defaultWorkspaceId`，在**首次使用创建工作区**时写入（`dsh-workspace/src/spec.ts:53-55`、
  `dsh-workspace/src/index.ts:713`）；标题就是这个目录名，客户端按当前语言显示为「默认工作区」
  （`dsh-api-workspace-controller/src/default-workspace.ts`）。
- `initializeDefault` 的语义（`dsh-workspace/src/index.ts:361-380`）：已有 `defaultWorkspaceId` 就直接返回该条；
  否则仅在「注册表为空且没有任何会话历史」时按宿主目录策略创建，其他情况返回空。
- 它**不等于「当前选中的工作区」**：后者只存在浏览器端（`dsh-client-ui-workspace/src/client/navigation.ts:182-184`，
  localStorage `dsh.sessions.current`），宿主没有对应服务；客户端的「最近使用」也是纯前端函数
  （`navigation.ts:622-642`），不在宿主侧。所以插件能给到的最接近宿主行为的落点就是上面的默认工作区。

## 没有工作区时

- 插件**不传 `cwd`、不 attach**：`SessionHeader.cwd` 为空，`workingDirectory.get()` 返回宿主默认目录
  （`defaultDirectory`，未配置时为 `process.cwd()`，`dsh-working-directory/src/index.ts:119-121`、`:163-165`）；
  会话在侧栏「未分组」，工具照旧在该目录工作。
- 旧的插件配置 `workspace.root` / `workspace.projectMap` 已删除，插件不再按项目映射目录，也不再调用
  `workspaceRegistry.create` 自建工作区。

## 重开与移动

- 重开只按绑定复用会话，不再重算目录；工作区成员关系一旦记账就不再校验，所以配置变化不会迁移旧会话。
- 宿主侧能改目录的只有它自己的移动操作（`workingDirectory.set`：执行主机选择
  `dsh-tool-exec-host/src/selection.ts:131-142`、worktree `dsh-experimental-worktree/src/index.ts:282`），
  且移动不改 `header.cwd`、不改工作区归属。
- 复用一个绑定前会先用宿主持久化 `sessionPersistence.stat(id)` 确认这条会话还在：
  确认不存在（用户删了会话、历史被清空）就丢掉旧绑定并当场重建；这个服务不可用或探测失败时一律保留绑定。

## 「点打开会话没反应」：日志点与判读

日志写在 `$DSH_HOME/devstudio/logs/devstudio-YYYY-MM-DD.log`（按本地日期分文件；
`DSH_HOME` 未设置时为 `~/.dsh`）。文件只收 warn/error 和关键操作（`OP` 行），普通 `info`
只进宿主控制台，避免被浏览日志淹没；Authorization/Cookie、`Bearer`/`token`、
预签名 URL 参数和 URL userinfo 在写入前都会脱敏。

| 日志行 | 含义 |
| --- | --- |
| `OP … issue conversation open` | 开始打开：`project`、`issueCode`、`team`、`mode` |
| `OP … issue conversation reused` | 复用已有会话：`sessionId`、`live`（是否还有活 Agent）、`verified`（宿主是否确认该会话存在） |
| `OP … stale issue conversation binding dropped` | 绑定的会话已不在宿主里，丢弃绑定并重建 |
| `OP … session workspace resolved` | 工作区解析结果：`source` = `default` / `registry-head` / `none`，以及 `workspaceId`、`path` |
| `OP … issue conversation created` | 新建成功：`sessionId`、`workspaceId` |
| `OP … issue session title written` | 标题写入：`applied=false` 表示宿主没有 sessionTitle 服务或改名被拒 |
| `WARN … issue conversation open failed` | 失败：`stage` 指出失败节点，`code` 是错误码，`error` 是原因 |

`stage` 依次是 `binding` → `binding-verify` → `auth` → `issue` → `workspace` →
`model` → `preset` → `agent-create` → `workspace-attach` → `binding-write` → `title` → `context`。

判读顺序：

1. 只有 `issue conversation open`，没有后续行：中途异常，看同时间段的
   `WARN coding gateway request failed` / `WARN image fetch failed` 与 `open failed` 的 `stage`。
2. `stage=model`：没选 provider/model；`stage=auth`：真实模式缺令牌；
   `stage=agent-create`：宿主建 Agent 失败（模型或预设不可用）；`stage=issue`：取事项失败。
3. 有 `issue conversation created` 但没有后续：失败在 attach / 绑定写入 / 标题 / 上下文，看 `stage`。
4. 服务端整链正常、界面还是不动：属于前端交棒失败。修复后详情面板会显示
   「会话已创建，但 DSH 没有打开它：…」；浏览器控制台里对应的是
   `sessions.retain: unknown session <id>`（客户端会话目录还没收录这个 id）。

## 依据

| 位置 | 说明 |
| --- | --- |
| [launcher.ts](../src/runs/launcher.ts) `resolveHostWorkspace` / `attachSession` / `storedSessionExists` | 取宿主默认工作区，path 建会话后 attach；复用前校验会话仍在 |
| [logging.ts](../src/logging.ts) | 按天文件 sink、`op` 关键操作通道、输出前脱敏 |
| [client/index.tsx](../src/client/index.tsx) `openSessionInChat` | 交棒失败时刷新会话目录重试，仍失败则上抛给面板显示 |
| `dsh-workspace/src/index.ts:361-380` | `initializeDefault`：默认工作区身份与首次使用语义 |
| `dsh-workspace/src/index.ts:385-400` | `get` / `list`：按 id 取实体、按注册表顺序列出 |
| `dsh-workspace/src/entity.ts:123-159` | `attachSession` 用 header cwd 校验工作区路径 |
| `dsh-workspace/src/spec.ts:44-55` | 持久化状态里的 `defaultWorkspaceId` |
| `dsh-api-workspace-controller/src/index.ts:105-115` | 宿主 Remote `initializeDefault`，内含 Documents 目录策略 |
| `dsh-api-workspace-controller/src/default-workspace.ts` | 默认工作区目录名与本地化标题 |
| `dsh-api-session-controller/src/commands.ts:113-160` | 宿主建会话：`cwd = workspace?.path ?? cwd ?? defaultCwd`，再 attach |
| `dsh-session-persistence/src/index.ts:212-226` | `stat`：不读事件日志、不取写锁的存在性观察 |
| `dsh-api-session-controller/src/client/sessions/manager.ts:140-148` | `resolveTarget` 对客户端未知 id 抛 `sessions.retain: unknown session` |
| `dsh-client-ui-workspace/src/client/navigation.ts:182-184` | 「当前会话/工作区」只存在浏览器 localStorage |
| `dsh-client-ui-workspace/src/client/navigation.ts:622-642` | 「最近使用的工作区」是前端函数，宿主无对应服务 |
| [git.ts](../src/tools/git.ts) | `coding_git` 落点改为只看宿主会话目录 + 共享 DSH 目录，不再读 `workspace.*` |

## 回传日志

复现「没反应」后，把当天的 `devstudio-YYYY-MM-DD.log` 连同事项的 `project/issueCode`
和大致时间点回传即可；服务端能定位到 `stage`，前端问题按第 4 条对照浏览器控制台。

