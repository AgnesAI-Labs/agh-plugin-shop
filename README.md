# agh-plugin-shop

AGH 插件商店的 agent 侧能力：在公共 npm registry 上检索以 `agh-plugin` / `agnes-plugin`
为关键字的插件，查看本机已安装清单与来源，安装、启用并重载 AGH 插件。界面半边的浏览器商店页
依赖上游 harness 的第二套客户端运行时与客户端插槽，AGH 不提供该运行时，因此这里保留与宿主
无关、可跨宿主复用的插件生命周期能力，并全部收敛到文档化的 `agh plugins` CLI。

## 安装

```sh
agh plugins add <本包 tgz 或目录> --yes
agh plugins enable agh-plugin-shop --yes
agh plugins reload
```

## 工具

| 工具 | 作用 | 只读 | 外部系统 |
|---|---|---|---|
| `plugin_shop_catalog` | 按关键字检索插件目录，返回名称、版本、描述、许可与链接 | 是 | 是（npm registry） |
| `plugin_shop_installed` | 列出已安装插件（`agh plugins tree list --json`，失败时退回 `generations --json`） | 是 | 否 |
| `plugin_shop_provenance` | 读取一个已安装插件的来源与审查信息 | 是 | 否 |
| `plugin_shop_install` | 安装插件（`agh plugins add <spec> --yes`，建议钉版本） | 否 | 是 |
| `plugin_shop_enable` | 信任并启用已安装插件，可选顺带 reload | 否 | 否 |
| `plugin_shop_reload` | 重载插件运行时 | 否 | 否 |

`AGH_BIN` 可指定 CLI 可执行文件，默认使用 PATH 上的 `agh`。子进程环境会剥离所有
TOKEN / API_KEY / SECRET / CREDENTIAL / PASSWORD 变量。

所有失败都以可读文本加 `isError: true` 返回，不会抛出未捕获异常；目录不可达、CLI 缺失或
审查拒绝都会原样给出原因，且不会修改已安装插件。

## 与上游包的差异

- 保留：按目录浏览/检索、已安装清单、来源核对、安装、启用、重载。
- 未移植：浏览器商店页与客户端 React 组件（依赖上游 harness 的客户端运行时与插槽协议）、
  宿主进程内的重启/自更新 RPC（AGH 的重启由宿主自身生命周期管理，插件不应杀掉宿主）。
- 上游目录是作者自建的静态索引；这里改为检索公共 npm registry 的插件关键字，避免依赖单一
  静态站点。

## 技能

包内附带 `plugin-shop` 技能，说明检索、安装、启用、重载的安全用法。
