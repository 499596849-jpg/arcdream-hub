# dsh-xinhu-hub · 数字中枢 / 互通桥 DSH 插件

安装这个插件后：

- 自动把内置的 **XINHU 数字中枢 v1.1.0** 部署到本机（默认 `%USERPROFILE%\.dsh\xinhu-hub`）
- 自动启动 Hub（`http://127.0.0.1:4787`），网页只作可选查看
- Hub 能力直接变成 DSH 工具，不需要打开独立聊天窗口
- 单线程模式：自动捕获 DSH 的 user/assistant 消息，按工作区存档；`xinhu_thread_context` 只取最近对话，`xinhu_thread_search` 只回旧片段
- 内置论文库、小说模式和互通桥
- 自动完成首次引导并**自动索引工作区**（按 `legacyWorkspaceRoot` 或已选工作区；新安装可用 Hub 页面或 `xinhu init <目录>` 选目录）
- 自带 DSH 对话入口（输入框下方「中枢模式」、侧栏「记忆」、助手消息快捷按钮）与 **设置 → 数字中枢** 页面；同时兼容 DSH 0.2.x / 0.3.x
- 直接提供工具：
  - `xinhu_thread_context` / `xinhu_thread_search` / `xinhu_thread_append`
  - `xinhu_files_search` / `xinhu_file_read`
  - `xinhu_papers_search`
  - `xinhu_novel_context` / `xinhu_novel_search`
  - `xinhu_hub_status`
  - `xinhu_hub_open`
  - `xinhu_hub_update`
  - `xinhu_bridge_route`
  - `xinhu_bridge_search`
  - `xinhu_bridge_recall`
  - `xinhu_bridge_import`
  - `xinhu_bridge_remember`
  - `xinhu_bridge_read`
  - `xinhu_bridge_open`

不需要单独安装 Hub，不需要配置路径；安装插件即可用。

## 记忆评测成绩（自测）

在 [中文陪伴记忆 Benchmark 2.2](https://github.com/Ornn8/chat-memory-benchmark) 的**封存集**上做了一次自测（按 2.2 规则：短对话 1107 题 / 长对话 1077 题 / 自然用记忆 536 探针；两个合成人物各半年历史，M01 约 7000 轮、M02 约 5400 轮；成绩与成本一起排名）：

| 榜 | A（95% 区间） | C（¥） | 成本分 | S |
|---|---|---:|---:|---:|
| 短对话（M01） | 37.12（32.88–41.09） | 1.858 | −2.19 | 34.93 |
| 长对话（M02） | 40.86（36.60–45.11） | 7.855 | −2.17 | 38.69 |
| 自然用记忆 | 49.79（43.95–55.25） | 4.345 | +4.21 | 54.00 |
| **综合** | 加权 A 44.39 | | | **45.4** |

- **封存集 14 家参赛系统 + 本次自测，综合 S 45.4，排第 7 / 15**（高于原第 7 名 dsh-memory-keeper 44.4；低于参照线 Qwen 基础方案 48.7、BM25+最近 6 轮 46.9）
- 自然用记忆榜：想起率 31.9%、克制率 93.5%、编造率 1.9%（底线 5% / 70%，过线）；**无泄漏、无尾巴污染**
- 参考：同一套思路在 1.0 六人物 714 题上为 545 / 714 = 76.3%，同卷粗排第 14 / 33
- **不是官方成绩**：2.2 挑战赛已于 2026-12 结束、封存题赛后公开；本次用自搭网关直连 `deepseek-flash`（温度 0、关思考，判分用官方同一份 judge prompt），C_ref 与计分公式按官方全量口径；被测记忆系统是按共享记忆思路写的独立适配器（BM25 召回 + 最近 6 轮 + 改口同义扩展 + 记忆提示词，不调用模型），**不是把插件原样接进官方网关**；开发集调过 1 版，封存只跑 1 次。详见 [docs/benchmark-2.2.md](docs/benchmark-2.2.md)。

## 开源

- 仓库：https://github.com/499596849-jpg/arcdream-hub （MIT；`app/` 中枢、`xinhu` CLI、`plugin/dsh-xinhu-hub` 插件源码、`plugins/` 配套互通桥与小镇插件）
- Release：`XINHU-Hub-1.1.0.zip`（独立版，内置 CLI + 离线 PDF/DOCX 解析依赖）、`dsh-xinhu-hub-1.1.0.zip`（DSH 插件版，含 18 个工具）

## 安装

插件包：`dsh-xinhu-hub-1.1.0.zip`（GitHub Release `v1.1.0` 附件；已内置 UI 与设置页，不需要再单独装 `dsh-xinhu-hub-ui`）。

1. 解压到一个目录
2. 在 DSH 插件管理里安装这个目录（或 `plugin_manager install_bundle` 指向目录）
3. 插件启用后会自动部署并启动 Hub，工具立即可用

## 自动索引

- 安装后插件会完成首次引导并自动索引工作区；已有旧版安装如果工作区列表为空，会自动补默认工作区并开始索引。
- Hub 内置后台增量同步（默认 90 秒一轮，`XINHU_HUB_AUTO_INDEX_SEC=0` 可关）；状态可在 `xinhu_hub_status` 或 `/api/status` 的 `autoIndex` 字段查看。
- 插件托管启动时不再设置 `XINHU_HUB_NO_AUTO_INDEX=1`，启动后会跑一次增量索引。

## 自动更新

- 默认从 GitHub Release `499596849-jpg/arcdream-hub` 检查最新版本
- 只接受名字匹配 `XINHU-Hub-*.zip` 且带 GitHub SHA256 digest 的资源
- 下载、校验、替换 `app/`，保留 `data/`；启动失败会回滚
- 更新包内如带 CLI（`app/cli.mjs`），更新后同样可用
- 插件托管的 Hub 启动时跳过自动备份和自动增量索引，避免大索引拖住星图/接口；文件搜索仍用现有索引，需要刷新时在 Hub 里重建
- 检查周期默认 6 小时；`xinhu_hub_update` 可手动检查/安装
- 首次安装后 Hub 如果已经在运行，更新会先标记为可用，等下次冷启动/手动更新；不会在索引过程中强行重启

修改 `config.json` 可调整：

```json
{
  "hubHome": "",
  "hubPort": 4787,
  "githubRepo": "499596849-jpg/arcdream-hub",
  "autoUpdate": true,
  "updateIntervalHours": 6,
  "assetPattern": "XINHU-Hub-.*\\.zip$",
  "allowUnverified": false
}
```

- `hubHome` 空字符串 = 默认 `%USERPROFILE%\.dsh\xinhu-hub`
- `allowUnverified` 默认 `false`；没有 digest 的更新一律不装
- `legacyHubRoot` / `legacyWorkspaceRoot`：Hub 自己的索引还没建时，搜索先回退到旧 ArcDreamHub 索引（只读）
- `GITHUB_TOKEN` 只在检查 GitHub API 时使用，不写入日志

## 说明

- 插件只启动和管理 Hub，不读取 DSH 会话/账号/密钥
- 互通桥默认读旧 `dsh-arc-bridge/config.json` 的配置（工作区/记忆库），不会修改它
- 共用记忆写入只在调 `xinhu_bridge_remember` 时发生；不会自动写
- Hub 数据是本机独立目录，和 DSH profile 分开

## 版本

- 插件 v1.1.0
- 内置 Hub v1.1.0
