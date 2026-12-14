# 安装与本地运行

本文承接 README，包含依赖安装、DSH Profile 创建、启动与访问方式。数据源切换、插件配置页和凭据说明见 [MOCK-REAL.md](MOCK-REAL.md)。

## 环境要求

- Node.js >= 22.19（实测 v26.13.1）
- npm（实测 v11.20.0）
- DSH `0.2.2-rc.5` 或 `0.3.x`（插件要求 `>=0.2.0 <0.4.0`，0.2.0～0.3.x 均可运行）

## 1. 安装依赖并构建插件

```bash
cd /path/to/devstudio-dsh
npm install
npm run build        # 生成 lib/index.js 与 lib/client.js
npm run check        # 可选：构建 + 类型检查 + 测试
```

## 2. 安装 DSH CLI

独立目录安装，避免污染插件仓库：

```bash
export DSH_RUNNER="$HOME/dsh-runner"
mkdir -p "$DSH_RUNNER"
cd "$DSH_RUNNER"
npm init -y
npm install --no-audit --no-fund @deepseek-ai/dsh@0.2.2-rc.5 pnpm@10.34.9
export PATH="$DSH_RUNNER/node_modules/.bin:$PATH"
dsh --version        # 应输出 0.2.2-rc.5
```

`dsh plugin add` 会调用 pnpm，因此需要把 pnpm 一并装在同一个目录。

## 3. 创建 DSH Profile 并安装插件

```bash
export DSH_HOME="$HOME/.dsh-devstudio"
export PLUGIN_DIR="/path/to/devstudio-dsh"

# 用 web 模板创建 devstudio-test profile；--dump-config 只初始化不启动
dsh --profile devstudio-test --from-default-profile web --dump-config

# 以 link 方式安装本地插件（修改源码后重新 npm run build 即可生效）
dsh plugin --profile devstudio-test add "$PLUGIN_DIR"
```

## 4. 启动 DSH

```bash
dsh --profile devstudio-test --no-open --port 5181 > /tmp/dsh-web.log 2>&1 &
tail -f /tmp/dsh-web.log
```

看到以下两行即启动成功：

```text
[devstudio] plugin loaded v0.1.5 (gateway=http://tpl.coding.udp.cntaiping.com/open-api)
dsh web: http://127.0.0.1:5181/?token=<token>
```

## 5. 访问地址与 token

token 就是启动日志里 URL 的 `token` 查询参数。直接复制整条 URL 打开即可，
首次访问会写入 Cookie：

```text
http://127.0.0.1:5181/?token=<token>
```

也可以从日志提取并用命令行验证：

```bash
TOKEN=$(grep -o 'token=[A-Za-z0-9_-]*' /tmp/dsh-web.log | tail -1 | cut -d= -f2)
open "http://127.0.0.1:5181/?token=$TOKEN"

curl -c /tmp/ds-cookies.txt "http://127.0.0.1:5181/?token=$TOKEN" -o /dev/null
curl -b /tmp/ds-cookies.txt http://127.0.0.1:5181/devstudio/api/health
```

进入页面后，在左侧栏点击 **DevStudio** 即可打开工作台。

## 6. 修改端口与停止服务

```bash
dsh --profile devstudio-test --no-open --port 5182 > /tmp/dsh-web.log 2>&1 &
```

日志中的访问 URL 会同步变成 `http://127.0.0.1:5182/?token=...`。

停止服务：

```bash
lsof -ti tcp:5181 | xargs kill
```

## 7. Skill 的可见性前提（B 方案）

上传的 skill 落盘在 `$DSH_HOME/devstudio/skills`，由插件注册的 provider 在 agent
运行时提供给模型。因此：

- skill **依赖插件在 agent 所在进程里加载**。插件未加载、被停用或被卸载时，该进程
  里的 agent 看不到这些 skill；文件仍留在 `$DSH_HOME/devstudio/skills`，重新启用或
  重装插件后自动恢复，不需要重新上传。
- 配置页的 `/devstudio/api/skills` 只描述**当前页面连着的这个 dsh 进程**。如果页面
  连的实例和跑会话的实例不是同一个（同时开了两个 dsh web、桌面端另起了 runner、
  或 `DSH_HOME` / profile 不同），skill 不会出现在另一个实例的会话里。
- `hostCatalog.complete=false` 表示宿主注册表本次发现不完整（任一 provider 报错或
  返回 incomplete）。**DSH ≤0.2.1 在这种情况下会整条不下发 skill 目录**；0.2.2
  及以后（含 0.3.x）会下发已确认的 skill 并在目录里标注“发现不完整”。升级到
  0.2.2-rc.5 或 0.3.x 可以避免 0.2.1 的全有或全无行为。

### 现场快速判断“页面实例 ≠ agent 实例”

1. 打开配置页 Skills 区，记下 **宿主进程** 一行：`pid`、`profile`、`DSH_HOME`、
   `Web`、启动时间。
2. 在启动 agent 的终端确认进程：

   ```bash
   pgrep -fl "dsh --profile"
   ps -p <页面显示的 pid> -o pid,lstart,command
   ```

3. `pid`、`profile`、`DSH_HOME` 任意一项对不上，就不是同一个实例。
4. 再开一个新会话后重新打开配置页：`pid` 或启动时间若变化，说明页面已经连到另一个
   （或重启过的）实例。
5. 也可以直接看接口：

   ```bash
   curl -b /tmp/ds-cookies.txt http://127.0.0.1:5181/devstudio/api/skills
   ```

   - `host.pid` / `host.profile` / `host.dshHome`：页面实例身份；
   - `hostCatalog.available` / `complete` / `total`：宿主整体目录快照；
   - 如果 `host` 的 `sources.profileContext` 为 `false`，说明宿主没有提供 profile
     标识，只能拿到 `DSH_HOME` 和 pid。

## 下一步

- 在另一台机器的 DSH 桌面端安装：见 [INSTALL-DESKTOP.md](INSTALL-DESKTOP.md)。
- 插件配置页、Mock/真实数据切换与凭据：见 [MOCK-REAL.md](MOCK-REAL.md)。
