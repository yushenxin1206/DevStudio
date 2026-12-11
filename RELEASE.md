# 一键发布

`npm run release -- <版本号>` 完成「升版本号 → 构建 → 打包 → SHA-256 → 全新 DSH_HOME 安装 → 断言 → 输出结果」，中途无需人工介入。

## 用法

```bash
# 发布新版本，产物写入仓库同级的 release/ 目录
npm run release -- 0.1.5

# 只验证流程、写临时输出目录（不覆盖已有包，适合复现或演练）
npm run release -- 0.1.4 --out /tmp/release-check
```

- 版本号必须是 `x.y.z` 或带预发布后缀的形式。
- 默认输出目录是 `release/`；同名 `.tgz` 或 `.sha256` 已存在时直接拒绝，绝不覆盖旧包。
- `DSH_BIN` 可指定 `dsh` 可执行文件；未设置时依次尝试 PATH 中的 `dsh` 与 `~/dsh-runner/node_modules/.bin/dsh`。

## 版本同步范围

脚本会读取当前 `package.json` 版本，并把 `VERSION_FILES` 中所有旧版本字符串替换为新版本：

- `package.json`
- `package-lock.json`
- `src/config.ts`（schema 默认值与 normalize 默认值）
- `docs/INSTALL.md`
- `docs/INSTALL-DESKTOP.md`
- `docs/MOCK-REAL.md`

## 打包排除项

- 不含 `skills/`（无示例 skill）
- 不含 `.map`
- 不含 `node_modules`
- 发布 manifest 不含 `dependencies`
- 不写本机绝对路径、凭据或令牌；`yaml` 仍打进 `lib/index.js`

## 自动断言

| 断言 | 说明 |
| --- | --- |
| 插件加载日志版本 | 启动日志包含 `plugin loaded v<版本>` |
| health 正常且版本一致 | `data.ok === true` 且 `data.version === <版本>` |
| 配置页默认网关与令牌用户名字段 | 安装后的 `lib/client.js` 同时含内部网关默认值与「令牌用户名」文案 |
| 两个工具已注册 | 安装产物注册了 `coding_open_api`、`coding_git`，默认版本与网关正确 |
| `/api/skills` 注册诊断 | 返回 `registration.provider` 布尔值与 `registration.runtime` 结构 |
| yaml 已打进产物 | 服务端产物含 yaml 解析器，且无外部 `require("yaml")` |

## 失败行为

- 任一阶段失败立即停止，打印失败阶段与原始输出（会自动脱敏 `token=`、`Bearer`、`Authorization: Basic`）。
- 版本号文件回滚到执行前的状态，删除本次已生成的半成品 `.tgz` / `.sha256`。
- 退出码非零，可直接用于 CI。

## 临时目录

暂存目录、`DSH_HOME`、启动日志都放在系统临时目录，成功或失败都会清理，不会写进仓库。

## 0.1.4 复现结果

用 `npm run release -- 0.1.4 --out /tmp/release-014-run` 复跑，产物与手工发布的包字节一致：

```text
包大小：155724 字节（155.7 kB，13 个文件）
SHA-256：20134eb4bb4113409b40618d74b7f7032198a461e1ff1ddf5416635a66ab6038
```

`npm pack` 在文件内容、权限、mtime 一致时输出稳定，因此同版本重复打包可得到相同字节。
