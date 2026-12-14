# 在 DSH 桌面端安装 DevStudio

本文面向另一台机器上的 DSH 桌面端（GUI），不需要懂代码。插件产物是
`devstudio-dsh-coding-0.1.7.tgz`，安装后可在桌面端「插件 → 已安装插件」里看到
DevStudio 卡片。

## 1. 前置条件

- DSH 桌面端版本 **0.3.x**（插件声明兼容范围 `>=0.3.0-rc.1 <0.4.0`）。
- 桌面端已能正常打开本地会话；插件安装由桌面端内置的包管理能力完成。
- 把 `devstudio-dsh-coding-0.1.7.tgz` 复制到目标机器任意可读目录，例如
  `~/Downloads/devstudio-dsh-coding-0.1.7.tgz`。
- 目标机器能访问公司 CODING 网关；访问令牌需要具备项目和事项的读取权限，
  以及评论、改状态、关联所需的写权限。
- 如果改用 DSH CLI 安装，需要 Node.js >= 22.19 和 pnpm；桌面端正常安装不需要
  单独准备 Node/pnpm。

> 默认 Harness home 是 `~/.dsh`；如果桌面端启动时设置了 `DSH_HOME`，下面所有
> `~/.dsh` 路径都以实际 `DSH_HOME` 为准。

## 2. 桌面端支持的安装来源

| 来源 | 桌面端入口 | 是否推荐 |
| --- | --- | --- |
| 本地压缩包（tarball） | 插件页 → **添加插件** → 粘贴 `.tgz` 的绝对路径 | **推荐**，目标机器不需要源码和构建环境 |
| 本地目录 | 插件页 → **添加插件** → 粘贴包含 `package.json` 和 `lib/` 的目录绝对路径 | 仅开发机；需要目录里已有构建产物 |
| Git 仓库 | 插件页 → **添加插件** → 粘贴 Git 地址 | 仓库必须包含构建后的 `lib/`，否则安装后无法加载 |
| npm 包名/版本 | 插件页 → **添加插件** → 输入包名和版本 | 仅在已发布到目标环境可访问的 npm/私有源时可用 |
| 自定义插件索引 | 先在「实验性插件」启用 **自定义插件索引**，再到 **发现** 标签添加索引 URL | 索引格式只支持 npm 和 Git 版本，**不支持 tarball/本地目录** |

## 3. 用 tarball 安装（推荐步骤）

1. 打开 DSH 桌面端，点击左侧栏 **插件**。
2. 在页面上方点击 **添加插件**；也可以点它右侧的箭头，选择 **安装第三方插件**。
3. 在安装对话框里粘贴 tarball 的**绝对路径**，例如：

   ```text
   /Users/<你的用户名>/Downloads/devstudio-dsh-coding-0.1.7.tgz
   ```

4. 点 **安装**。桌面端会先读取包信息，再执行安装。
5. 安装完成后点 **立即启用**；如果没有这个按钮，回到 **已安装插件**，找到
   **DevStudio** 卡片并打开开关。
6. 成功标志：
   - **已安装插件**里出现 DevStudio 卡片，包名为 `@devstudio/dsh-coding`；
   - 卡片状态为 **运行中**；
   - 左侧栏出现 **DevStudio** 面板入口。
7. 如果桌面端提示需要重启，或卡片一直未运行：完全退出 DSH 桌面端（不是只关窗口），
   重新打开；已安装和启用状态会保留。

## 4. 打开配置页

1. **插件 → 已安装插件 → DevStudio** 卡片，点进去。
2. 在详情页的 **连接 / 运行模式** 配置区填写：
   - **运行模式**：切换为 **真实 CODING**
   - **团队**：公司 CODING 团队标识（公开云会替换网关里的 `{team}`）
   - **网关地址**：默认 `http://tpl.coding.udp.cntaiping.com/open-api`，通常保持默认；走公有云再改成 `https://{team}.coding.net/open-api`
   - **鉴权方式**：Token
   - **凭据引用**：保留 `CODING_ACCESS_TOKEN`，或改成你们约定的名称
   - **Git 主机 / 代码存放目录**：`coding_git` 的凭据注入主机，以及从 CODING
     拉取的代码默认存放目录（留空自动：有会话工作区就放工作区的
     `.devstudio/git`，没有就放用户目录下的 `.dsh/devstudio/git`，如 Windows 的
     `C:\Users\<用户名>\.dsh\devstudio\git`、macOS/Linux 的
     `~/.dsh/devstudio/git`；填写时只接受绝对路径，填相对路径会直接报错）
   - **令牌用户名**：与访问令牌配套使用；真实模式必填，Mock 模式可留空
   - **访问令牌**：粘贴 CODING 访问令牌
   - **Action 白名单 / 返回字符上限**：一般保持默认；白名单默认包含 12 个 Action
3. 点 **保存**。令牌只写入凭据库，不会写入 `cordis.patch.yml`，也不会回显。
4. 如果配置页提示需要重载插件，按第 3 步第 7 点退出并重新打开桌面端。

配置落点（排查时使用）：

```text
~/.dsh/profiles/desktop/cordis.patch.yml      # profile 配置
~/.dsh/.credentials.yaml                      # 令牌，refs 下按凭据引用保存
~/.dsh/profiles/desktop/node_modules/@devstudio/dsh-coding   # 安装后的插件目录
```

### clone 落点排查

`coding_git` 每次调用都会通过宿主 logger 打一行 `[devstudio] git roots …`，记录它问过哪些工作区来源、
每个来源的原始值和判定结果、以及最终落点。这行只含会话 id 与文件路径，不含令牌。

日志位置：桌面端写进主进程日志目录（macOS 一般是 `~/Library/Logs/` 下以 DSH 桌面端命名的目录，以本机安装为准）；
用 `dsh --profile …` 启动 web 端时就是该进程的标准输出（例如 `> /tmp/dsh-web.log` 的那个文件）。

按下面的字样判断走了哪条分支：

| 日志片段 | 含义 |
| --- | --- |
| `configured=/绝对路径` + `kind=configured` | 配置页填了「代码存放目录」，只用它 |
| `source=workingDirectory` + `kind=workspace` | 用宿主给出的会话当前工作区（桌面端把会话移到别的目录也会跟随） |
| `source=session-header` + `kind=workspace` | 宿主没有工作区服务，退到会话原始项目目录 |
| `source=projectMap` + `kind=workspace` | 用绑定项目在 `projectMap` 里映射的目录 |
| `source=workspace.root` + `kind=workspace` | 用配置里显式填写的 `workspace.root` |
| `[absolute=yes hostCwd=yes]` | 该来源给的目录就是宿主进程 cwd（等于没有工作区），会被跳过 |
| `[absolute=no …]` / `value=none` | 该来源给的是相对路径或没有值，会被跳过 |
| `source=none` + `kind=default` | 所有来源都没有可用工作区，落到 `~/.dsh/devstudio/git` |

## 5. 确认插件加载成功和 health 正常

按顺序检查：

1. **插件卡片**：DevStudio 卡片显示 **运行中**，不是「未运行 / 需重启」。
2. **DevStudio 面板**：左侧栏点 **DevStudio**，能看到项目/迭代/事项；如果仍显示
   Mock 数据，回到配置页确认「运行模式」已保存为真实 CODING。
3. **health**：在桌面端开发者工具的控制台执行：

   ```js
   await (await fetch('/devstudio/api/health')).json()
   ```

   期望看到类似：

   ```json
   {
     "data": {
       "ok": true,
       "version": "0.1.7",
       "mode": "real",
       "auth": { "configured": true }
     }
   }
   ```

   如果 `auth.configured` 为 `false`，回到配置页重新保存访问令牌；
   如果 `mode` 仍为 `mock`，确认配置页保存成功并重启桌面端。

## 6. Skill 的可见性前提

上传的 skill 由插件 provider 提供，文件在 `$DSH_HOME/devstudio/skills`。插件停用或
卸载后，这些 skill 对 agent 不可见，但文件仍在；重新启用或重装后恢复，不需要重新
上传。桌面端如果同时开了多个实例，配置页只代表当前页面连着的那个进程；判断方法和
完整说明见 [INSTALL.md 的「Skill 的可见性前提」](INSTALL.md#7-skill-的可见性前提)。

## 7. 已知限制

- **真实 CODING 未在当前环境实测**：本机没有公司 CODING 令牌，已验证的是 Mock
  数据、真实 Agent 会话、通用 Action 调用契约、审批和截断逻辑。真实网关的团队
  权限、私有部署路径、限流和附件地址需要在目标环境联调确认。
- **Mock / 真实切换**：配置页「运行模式」在 Mock 与真实 CODING 之间切换；Mock
  不访问网络，真实模式必须配置令牌。切换会重建连接，失败时保留旧连接并在页面提示。
- **Action 白名单**：默认 12 个 CODING Action；白名单外的 Action 会在发请求前被拒绝。
  真实环境如果还需要其他接口，先在配置页加入白名单。
- **用户 ID**：项目列表使用 `DescribeUserProjects`，所需的数字用户 ID 由插件调用
  `DescribeCodingCurrentUser` 自动获取并按连接缓存，无需配置；该调用失败时项目列表
  直接报「获取当前用户失败」和上游错误。
- **Git 能力**：`coding_git` 仅提供读操作（clone/fetch/pull/ls-remote/status/log/
  branch/checkout/switch），不支持 push 或写远端；仓库必须位于配置的代码存放
  目录内，凭据只对配置的 Git 主机注入，不会写入 remote URL 或 `.git/config`。
- **返回数据**：工具返回 CODING 原始 `Response` 的 JSON 字符串，不做字段归一化；
  超过 `coding.maxResultChars`（默认 100000）会截断并标记 `truncated`，需要完整数据
  时用 PageSize / Limit 分页或缩小查询范围。
- **升级**：tarball 安装的插件不会自动更新；重新安装新 tarball 后按提示重启。
- **自定义索引**：只接受索引格式 1 的 npm/Git 版本，不支持 tarball 或本地目录；
  启用实验性「自定义插件索引」后才显示「发现」标签。
- **桌面端与 CLI 的 profile 独立**：桌面端管理的是 `desktop` profile；不要用 CLI
  的 `web` profile 状态判断桌面端是否安装成功。
