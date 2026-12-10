# DevStudio DSH 插件

CODING 项目与事项工作台：浏览项目/迭代/事项，打开事项唯一的常驻对话；事项详情只读。
Agent 通过 `coding_open_api` 调用白名单内的 CODING 接口，写操作是否弹出确认跟随 DSH
的权限设置。默认使用 `document.yaml` 结构的 Mock 数据，可在插件配置页切换到真实 CODING。

## 文档

- [安装与本地运行](docs/INSTALL.md)
- [在 DSH 桌面端安装](docs/INSTALL-DESKTOP.md)
- [数据源切换、插件配置页与凭据](docs/MOCK-REAL.md)
