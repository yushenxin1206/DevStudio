# 从 DevStudio 打开的会话落在哪个工作区

结论依据的宿主代码按本机安装的 DSH 0.3.0-rc.1 核对，路径为
`~/dsh-runner/node_modules/@deepseek-ai/<包>/src/...`；插件侧路径相对本仓库。

## 结论

1. **落点只由插件配置决定，不看宿主当前选中的工作区。**
   `ensureIssueSession` 用 `resolveWorkspaceRoot(config, project)` 算出目录：先取
   `workspace.projectMap[project]`（按项目映射），没有映射再用 `workspace.root`，默认值是
   `'.'`。两者都过 `resolveRoot`：绝对路径原样使用，相对路径按 `process.cwd()` 解析。
   见 [`resolveWorkspaceRoot`](../src/runs/launcher.ts#L49-L52)、
   [`workspace.root` 默认值](../src/config.ts#L94)、
   [`resolveRoot`](../src/paths.ts#L10-L13)。
   默认 `'.'` 因此等于宿主进程的启动目录：桌面端是 DSH 进程的启动目录（本仓库注释与测试按
   profile 目录描述，如 `~/.dsh/profiles/desktop`），CLI 下是执行 `dsh` 时的当前目录。

2. **这个目录同时是会话 header 的 cwd，也是 DSH 里的一个工作区。**
   创建会话时把它写成 `meta.cwd`（[launcher.ts](../src/runs/launcher.ts#L217-L220)），宿主据此
   记录 `SessionHeader.cwd`；随后同一目录被 `workspaceRegistry.create(path)` 建成工作区并
   `attachSession(sessionId)` 把会话挂进去
   （[`attachToWorkspace`](../src/runs/launcher.ts#L300-L321)）。

3. **宿主会话的 cwd 是创建时的一次性记录，不随「工作区选择」变化。**
   `SessionHeader.cwd` 是 `readonly`，语义是「会话创建时所在的工作目录」，恢复会话时按持久化
   header 重建（`@deepseek-ai/dsh-session/src/types.ts:107-112`、
   `@deepseek-ai/dsh-agent/src/index.ts:140-158`）。宿主的 `ctx.workingDirectory` 只是以
   `header.cwd` 作为投影初值，此后仅 `workspace-root/change` 事件能改名目录
   （`@deepseek-ai/dsh-working-directory/src/index.ts:131`、`:163`、`:224`、`:249`）；这类
   事件只由宿主自己的移动操作产生（执行主机选择
   `@deepseek-ai/dsh-tool-exec-host/src/selection.ts:131-142`、worktree 切换
   `@deepseek-ai/dsh-experimental-worktree/src/index.ts:282`），侧栏里切换/新建工作区不会为
   已有会话产生该事件。

4. **重新打开也不会迁移。** 重开路径会用**当前**配置重算一次目录并再次 attach
   （[launcher.ts](../src/runs/launcher.ts#L164-L170)），但工作区成员关系在 `attachSession`
   时按 header cwd 校验一次，已记账的会话之后直接跳过校验（`@deepseek-ai/dsh-workspace/src/entity.ts:123-159`）。
   配置改成别的目录时，新建出的目标工作区不记账该会话，校验因 cwd 不匹配失败，而这条路径是
   `required=false`，错误被吞掉，会话仍留在原工作区。

5. **实际效果**：默认配置下所有 DevStudio 会话都落在同一个「宿主启动目录」工作区里，不是用户
   的工程目录，也不跟随用户在侧栏里选中的工作区。`coding_git` 正是因为这个原因把这个 cwd 判为
   「不是工作区」（[git.ts](../src/tools/git.ts#L223-L233)，以及
   [git-service.test.mjs](../test/git-service.test.mjs#L304-L333) 的用例）。

## 依据：插件侧

| 位置 | 说明 |
| --- | --- |
| [`resolveWorkspaceRoot`](../src/runs/launcher.ts#L49-L52) | 项目映射优先，否则 `workspace.root` |
| [`resolveRoot`](../src/paths.ts#L10-L13) | 相对路径按 `process.cwd()` 解析 |
| [`workspace.root` 默认 `'.'`](../src/config.ts#L94) | 未配置时的落点 |
| [创建会话 `meta.cwd`](../src/runs/launcher.ts#L217-L220) | 目录成为会话 header 的 cwd |
| [`attachToWorkspace`](../src/runs/launcher.ts#L300-L321) | attach 校验失败时，重开路径静默忽略 |
| [重开路径](../src/runs/launcher.ts#L164-L170) | 用当前配置重算目录再 attach，不迁移 |
| [`sessionWorkingDirectory`](../src/tools/git.ts#L174-L196) | 插件里唯一读宿主「当前目录」的地方，只服务 `coding_git`，不参与建会话 |

## 依据：宿主侧

| 位置 | 说明 |
| --- | --- |
| `@deepseek-ai/dsh-agent/src/index.ts:70-79` | `CreateAgentOptions.meta.cwd` 是「已验证的绝对 cwd」，随会话落库 |
| `@deepseek-ai/dsh-session/src/types.ts:107-112` | `SessionHeader.cwd` 为 `readonly`，含义是「创建时的工作目录」 |
| `@deepseek-ai/dsh-agent/src/index.ts:140-158` | resume 先加载持久化数据再重建会话，cwd 来自 header |
| `@deepseek-ai/dsh-working-directory/src/index.ts:131` | 工作目录投影以 `header.cwd` 为初值 |
| `@deepseek-ai/dsh-working-directory/src/index.ts:163`、`:224`、`:249` | `get` 读投影；`set`/`commit` 追加 `workspace-root/change` 才会移动 |
| `@deepseek-ai/dsh-tool-exec-host/src/selection.ts:131-142` | 执行主机选择是写 `workspace-root/change` 的路径之一 |
| `@deepseek-ai/dsh-workspace/src/entity.ts:123-159` | `attachSession` 按 header cwd 校验，已记账会话跳过校验 |
| `@deepseek-ai/dsh-workspace/src/index.ts:341-347` | `create(path)` 规范化路径并要求目录已存在 |
| `@deepseek-ai/dsh-api-session-controller/src/commands.ts:132` | 宿主自己建会话时 cwd 取「工作区路径 > 请求 cwd > 默认目录」 |
| `@deepseek-ai/dsh-api-session-controller/src/index.ts:127` | 上述默认目录是 `process.cwd()` |
| `@deepseek-ai/dsh-client-ui-workspace/src/client/navigation.ts:309-338` | 打开已有会话只做界面跳转；选工作区只影响新建的空白会话 |

## 如果以后要跟随宿主选择（本次未改行为）

- 创建会话前向宿主要目录：走宿主自己的建会话路径（`session.create({ workspaceId })`，
  `commands.ts:132`），或从当前活动工作区/`ctx.workingDirectory` 取目录后再建 Agent。
- 或在会话建立后响应宿主的目录变更事件，而不是按插件配置重算。
