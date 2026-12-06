# 弧梦互通桥 · dsh-arc-bridge

![bridge-route.png](screenshots/bridge-route.png)
![bridge-search.png](screenshots/bridge-search.png)
![bridge-recall.png](screenshots/bridge-recall.png)



把 DSH 最近活跃的工作区和本地记忆库打通：认路、跨工作区搜索/读取、共用记忆召回。默认只读检索，写入必须由用户明确说“记住”。

## 功能

- `bridge_status`：中枢/记忆/工作区/人格状态
- `bridge_workspaces`：近期工作区列表
- `bridge_route`：一句指令 → 最可能的工作区、执行目录、样例文件
- `bridge_search`：跨工作区文件名/路径/正文搜索
- `bridge_recall`：共用记忆召回
- `bridge_remember`：用户明确说“记住”时写入共用记忆
- `bridge_read`：读取已索引工作区的文本文件
- `bridge_open`：在资源管理器打开文件/目录

## 安装

1. 解压到一个目录。
2. 在 DSH 插件管理里安装这个目录，或 `plugin_manager install_bundle` 指向目录。
3. 编辑同目录 `config.json`，填自己的 `workspaceRoot`、`hubRoot`、`memoryDbPath`、`personaCardPath`；不填则相关功能停用。
4. 重启/刷新 DSH。

## 配置说明

- `hubRoot`：中枢安装目录（可选）
- `hubBase`：中枢服务地址，默认 `http://127.0.0.1:8799`
- `workspaceRoot`：要识别的活跃工作区根目录
- `memoryDbPath`：共用记忆 SQLite 路径（可选）
- `personaCardPath`：人格卡 Markdown 路径（可选，只读）

隐私：插件默认只读检索；不要把含密钥、密码、私聊内容的文件放进 `workspaceRoot`。
