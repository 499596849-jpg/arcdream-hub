# XINHU 数字中枢 · v1.1.0

> 本地文件、工作区、记忆、整理、互通桥、单线程聊天、论文库、小说模式；优先通过 DSH 工具调用，网页只作可选查看。  
> 内置零依赖命令行 **`xinhu`**：终端 / 脚本 / AI 助手都能直接用。  
> 数据不出本机。  
> 官方域名：**www.xinhuwangluo.com**
> MIT 开源：https://github.com/499596849-jpg/arcdream-hub （含 `app/`、`xinhu` CLI 与 DSH 插件源码）


## v1.1.0 更新（2027-01-01）

- **内置 CLI（`xinhu`）**：零依赖、解压即用；`xinhu init <目录>` 加入工作区并开始索引；`status / search / read / recent / index / workspaces / memory / route / recall / thread / papers / novel / doctor / api` 全套命令；每条命令都支持 `--json`，方便 AI 助手和脚本解析；Hub 没开时需要的命令会自动在后台拉起。
- **三平台启动器**：Windows `xinhu.cmd` / `xinhu.ps1`，macOS / Linux `xinhu`；也可 `npm i -g .` 后直接 `xinhu`。
- **Node.js >= 22.5**：只用内置 `node:sqlite`，不再要求 Node 24（推荐 24 LTS）。
- **DSH 插件同步**：`dsh-xinhu-hub` 1.1.0 安装或升级时会把内置 Hub 的 `app/` 同步到最新（`data/` 不动），老用户升级插件后也能直接拿到 CLI。
- **发布包更干净**：打包脚本自动排除 `data/`、`*.bak*`、本机 `config.json`、日志、pid、数据库，并逐个 zip 复检、生成 `.sha256`。
- 兼容 DSH 0.3.0-rc.2 / 0.4.0-rc.2（已在 0.4.0-rc.2 上实测）。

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
- **不是官方成绩**：2.2 挑战赛已于 2026-12 结束、封存题赛后公开；本次用自搭网关直连 `deepseek-flash`（温度 0、关思考，判分用官方同一份 judge prompt），C_ref 与计分公式按官方全量口径；被测记忆系统是按共享记忆思路写的独立适配器（BM25 召回 + 最近 6 轮 + 改口同义扩展 + 记忆提示词，不调用模型），**不是把插件原样接进官方网关**；开发集调过 1 版，封存只跑 1 次。详见 [docs/benchmark-2.2.md](docs/benchmark-2.2.md)；v2.2 适配器见 [benchmark/README.md](benchmark/README.md)（未实测，推算约 48–50，不是成绩）。

- **v2.2 优化适配器（未实测）**：新增 [benchmark/](benchmark/) 与 [benchmark/README.md](benchmark/README.md)。修了自然榜 `NAT22-` 题号误判（封存集 86% 自然题原先用错提示词）、加近因加权、主榜 Top 16 + 最近 8 轮、聚合题 Top 40、提示词补全；开发集离线证据命中 70.2% / 46.7%（首版 65.6% / 39.3%）。**封存集还没重跑**；按开发集实测增幅推算综合约 48–50（预测，不是成绩）。

## 开源

- 仓库：https://github.com/499596849-jpg/arcdream-hub （MIT；`app/` 中枢、`xinhu` CLI、`plugin/dsh-xinhu-hub` 插件源码、`plugins/` 配套互通桥与小镇插件）
- Release：`XINHU-Hub-1.1.0.zip`（独立版，内置 CLI + 离线 PDF/DOCX 解析依赖）、`dsh-xinhu-hub-1.1.0.zip`（DSH 插件版，含 18 个工具）

## 插件截图

### XINHU 数字中枢
![XINHU 星图](screenshots/hub-starmap.png)
![小说模式](screenshots/hub-novel.png)
![论文模式](screenshots/hub-papers.png)

### 弧梦小镇
![小镇首页](plugins/dsh-arc-town/screenshots/town-home.png)
![小镇地图](plugins/dsh-arc-town/screenshots/town-map.png)
![小镇登录](plugins/dsh-arc-town/screenshots/town-login.png)

### 弧梦互通桥
![认路示例](plugins/dsh-arc-bridge/screenshots/bridge-route.png)
![搜索示例](plugins/dsh-arc-bridge/screenshots/bridge-search.png)
![记忆召回](plugins/dsh-arc-bridge/screenshots/bridge-recall.png)


## DSH 直接调用

安装 `dsh-xinhu-hub` 插件后，Hub 不是独立聊天入口，而是 DSH 的工具后端：

- `xinhu_thread_context` / `xinhu_thread_search`：单线程模式，按工作区读取最近对话或搜旧片段
- `xinhu_files_search` / `xinhu_file_read`：文件检索和限长读取
- `xinhu_papers_search`：论文片段检索
- `xinhu_novel_context` / `xinhu_novel_search`：当前小说的章节、角色、伏笔和片段
- `xinhu_bridge_*`：认路、共用记忆召回/记住、读文件

插件会在 `session/event` 里自动捕获 DSH 的 user/assistant 消息进单线程存档；工具只返回最近/命中的紧凑片段，不把全部历史或整份长文塞回模型，从而省 token。网页 `http://127.0.0.1:4787/` 仍可打开看索引、论文、小说和聊天存档，但不是必须入口。

## 这一版做了什么

v1.1.0 从「只能搜文件」升级成真正的本地数字中枢：

- **星图首页**：默认打开就是可交互的本地星图；工作区变星点、文件变星尘，实时星图统计、认路入口、最近活动；支持鼠标视差、节点悬停/点击和移动端
- **单线程模式**：按工作区自动归档 DSH 的 user/assistant 消息；`xinhu_thread_context` 只取最近对话，`xinhu_thread_search` 只回旧片段，避免重复塞历史
- **单线程聊天网页**：一个工作区、一条长期会话；支持助手名 / 人格 / 工作区 / OpenAI 兼容模型配置，作为可选备用入口
- **小说模式**：项目绑定、章节导入检索、角色卡、时间线、伏笔清单、名字一致性检查；聊天自动带当前小说设定和章节引用
- **论文库**：PDF / DOCX / TXT / MD 导入后抽取正文、按段落和章节切块；搜关键词直接出片段、出处和论文名
- **文件搜索**：文件名、路径、正文全文检索；预览文本、代码、图片、视频、音频；PDF 按安全下载 / 系统打开处理
- **工作区**：自动探测带项目标记的目录，让你选真正要管的地方；可加可移除，移除只清索引、不动文件
- **记忆区**：新建、编辑、搜索记忆；可导入 Markdown、TXT、JSON、JSONL 和整个目录
- **整理台**：大文件、长期未动、同名同大小候选；移动、重命名都可撤销
- **互通桥**：内置旧 dsh-arc-bridge 的最近工作区、认路、共用记忆召回/导入/记住；只读复用旧桥配置，不读取 DSH 会话
- **兼容旧资料**：旧部署的海拉/人设/事实只读检测、只读导入，原文件一个字节都不改
- **旧备份安全**：旧版 `data/backups/` 里的备份永远不会被本版删除、改名或轮换
- **新安装纯净**：压缩包里不含海拉、聊天、人设、预设、模型配置，也不含 `data/`

## 兼容策略（两手准备）

### 老用户：已经装了旧版、保留了海拉

- **只读检测**：会检测 `data/persona`、`data/facts.json`、`data/facts`、`data/shared.sqlite`
  以及根目录下的 `persona`、`facts.json`；旧 `data/hub.sqlite`、`data/sources.json`、
  `data/onboarding.json` 也会被识别成「旧数据」，只标记、不读取、不导入。
- **只读导入**：「记忆区 → 导入旧版资料（只读）」把可读的旧文本资料导入成锁定记忆，
  可以查、不能改、不能删；旧数据库文件不会被当成记忆导入。
- **数据隔离**：本版只用这三个自己的文件：
  `data/hub-v0922.sqlite`、`data/sources-v0922.json`、`data/onboarding-v0922.json`。
- **旧配置迁移**：只有 `data/sources-v0922.json` 不存在时，才**只读**读取一次旧
  `data/sources.json` 来生成新配置；旧文件原样保留，不会被改写。
- **旧资料不动**：检测到的旧目录和旧文件不会被写入、改名或删除；本版本也不恢复
  海拉、人设、预设、模型、语音等旧功能，不读取 DSH 的配置和会话。单线程聊天是独立的
  新功能，默认不绑定任何旧人设。
- **备份隔离**：本版自己的数据库备份放在 `data/backups/v104/`，最多保留 5 份；
  `data/backups/` 下旧版本留下的 `*.sqlite` 备份**不会被本版轮换、改名或删除**。
- **配置损坏也留底**：`sources-v0922.json` / `onboarding-v0922.json` 读不出来时，
  会先复制一份 `.bak` 到 `data/backups/` 再继续，不会静默覆盖。

### 新用户：全新下载

- 没有海拉、没有人设、没有预设、没有模型 Key，也没有 `data/`
- 首次打开不会自动扫盘、也不会自动选工作区：先让你选要管的地方
- **只有点「跳过」时才使用默认根并开始建索引**（默认根可能包括
  项目目录、桌面、文档、下载；不想扫就自己选目录）
- 核心就是文件 + 工作区 + 记忆 + 整理 + 互通桥 + 单线程聊天 + 论文库 + 小说模式；聊天要自己填模型 API Key

## 极懒人用法

### 方式一：双击

1. 装 **Node.js 22.5 或更高**（推荐 24 LTS；本版用到 Node 自带的 `node:sqlite`）
2. 双击 **`启动数字中枢.cmd`**
3. 浏览器自动打开 `http://127.0.0.1:4787/`
4. 首次按向导选工作区，然后自动建索引

### 方式二：桌面快捷方式

双击 **`创建桌面快捷方式.cmd`**，桌面出现「XINHU 数字中枢」。

### 方式三：命令行

```bash
# 从源码运行：先装依赖（Release zip 已内置 node_modules，可跳过）
npm install
node app/server.mjs
# 或
npm start
```

停止：关闭命令窗口，或 `Ctrl+C`。

- 默认端口 `4787`，被占用会自动往后找（最多试 20 个）
- 只监听 `127.0.0.1`
- 排障时可以设环境变量 `XINHU_HUB_NO_BROWSER=1`，启动后不自动开浏览器

### 方式四（推荐给 AI 助手 / 脚本）：内置 CLI

```bash
xinhu init D:\my-project      # 首次：把目录加入工作区并开始索引（不写目录=当前目录）
xinhu status                  # 版本、索引、工作区、记忆概况
xinhu search 周报 --json       # 全文检索，返回一个 JSON 对象
xinhu read "D:\my-project\docs\plan.md" --max-chars 3000
xinhu recent                  # 最近索引到的文件
xinhu doctor                  # 自检
```

- Windows 用 `xinhu.cmd` 或 `xinhu.ps1`；macOS / Linux 用 `./xinhu`；也可直接 `node app/cli.mjs ...`
- Hub 没开时，需要它的命令会自动在后台拉起（`--no-start` 可禁止）
- 给 AI 助手：所有命令加 `--json` 拿结构化结果；先 `status`，再 `search` / `read`，不要一次读整份长文
- 完整命令：`xinhu --help`；端口 `--port` 或 `XINHU_HUB_PORT`，地址 `--url` 或 `XINHU_HUB_URL`

## 九个区域

### 星图首页

按初版「弧梦数字中枢」的星云关系网重做，默认全屏进入：

- 顶部命令栏：品牌、节点/文件/工作区/记忆/索引/同步指标、搜索、全屏和视图菜单
- 全屏 Canvas 星云关系网：工作区、文件、记忆、互通桥分层聚簇，带连线、轨道、星尘和流星
- 点击节点查看详情；文件节点跳到文件搜索，记忆节点跳到记忆区
- 底部日期轴：最近 7 天活跃节点，可点击高亮当天
- 星图内隐藏旧页头/导航，保持初版沉浸感；通过右上角 ☰ 切换其他功能区
- 移动端：顶部指标换行、日期轴横向滚动、星云自适应缩放

### 单线程聊天

给“养鱼”陪聊用的单线程模式：

- 一个工作区、一条长期会话；默认助手名“本地助手”，可改成任意名字
- 顶栏导航 `💬 单线程` 进入；左侧显示助手名 / 工作区 / 消息数
- 支持 DeepSeek / OpenAI / 自定义 OpenAI 兼容接口：Base URL、模型名、API Key
- Key 只保存在本机：`data/chat-secret.key` 本地密钥 + AES-256-GCM 加密 `data/hub-v0922.sqlite`
- 消息落 SQLite，刷新 / 重启后继续；可清空会话
- 设置里可以改人格文本、绑定一个工作区；不恢复海拉，也不读取 DSH 人设
- 模型未配置时会提示先填 Key；填完可“测试连接”

### 小说模式

写小说用的本地工作台：

- **项目**：绑定一个已索引的小说目录，一个项目一条主线
- **章节**：导入 DOCX / PDF / TXT / MD，抽正文、按段落切块，记录字数、序号、草稿/修订/完成状态
- **检索**：搜章节片段、人物名、伏笔原句，返回章节、片段、原文出处
- **角色卡**：姓名、别名、身份、状态、性格/关系；别名可用于正文命中
- **时间线**：排序键 + 事件 + 关联章节；重复排序键会提示
- **伏笔**：未回收 / 已回收、埋设章节、回收章节、备注
- **一致性检查**：角色出场章节、疑似未登记姓名候选（需人工确认）、时间线重复、未回收伏笔
- **写作搭档**：单线程聊天自动带当前小说项目、角色卡、未回收伏笔和相关章节片段；回复带「引用」标签

已知边界：只做关键词检索和规则检查，不是语义理解；不做自动续写、不做自动改稿，正文改动后需要重新导入该章。

### 论文库

写论文用的本地片段检索：

- **导入**：PDF / DOCX / TXT / MD；必须放在已索引工作区里
- **抽取**：PDF 用 pdf-parse，DOCX 用 mammoth；扫描版 / 图片型 PDF 需要先 OCR（当前不内置 OCR）
- **切块**：按段落切，约 1300 字一块，保留 140 字重叠；识别 `# 标题`、`第X章`、摘要/结论等作为章节
- **搜索**：SQLite FTS5 关键词全文检索，返回论文名、章节、片段和原文路径；点「打开原文」直接看
- **聊天引用**：论文入库后，单线程聊天会自动检索相关片段注入上下文；回复里出现「论文引用」小标签，点开看原文
- **删除**：只删论文索引和片段，不动原文件
- 只做关键词检索，不是向量语义检索；长论文按章节切文件更稳

### 文件搜索

- 正文搜索：常见文本格式，单文件 260 KB 内参与全文索引
- 筛选：文档 / 代码 / 图片 / 音视频 / 压缩包
- 排序：相关度 / 最近修改
- 预览：文本、代码、图片、视频、音频；PDF / Office 文档不内嵌渲染，按安全下载 / 系统打开处理
  （PDF、HTML、SVG 等主动内容一律以附件流返回并带 `nosniff`，避免同源脚本执行）
- 操作：系统打开、打开所在文件夹、复制路径、移动、改名
- 移动 / 改名都必须二次确认，而且都能在整理台撤销；不允许动中枢自己的程序/数据目录，
  也不允许动磁盘根目录

### 工作区

- 自动探测带项目标记的目录（`AGENTS.md`、`README.md`、`.git`、`package.json`、`src` 等）
- 每个工作区显示文件数、大小、标记
- 可加入 / 移除 / 打开
- **移除工作区只清掉它的索引，不会删除磁盘上的任何文件**
- 只索引你选中的地方

### 记忆区

- 新建记忆，带标题、正文、标签；空记忆（标题和正文都为空）不会保存
- 搜索标题、正文、标签；支持编辑、删除
- 导入 `.md` / `.txt` / `.json` / `.jsonl` / 整个目录；坏行会跳过，不整份丢弃
- 旧版资料导入后为**只读锁定**，改/删都会被拒绝

### 整理台

- **大文件**：超过 80 MB
- **长期未动**：半年以上没改、超过 10 MB
- **同名同大小**：疑似重复，只给候选，不自动删
- **移动 / 重命名**：目标必须在已索引的工作区内；目标重名时自动加 `(2)` 后缀，
  绝不覆盖已有文件；每次移动和重命名都会写入操作记录
- **撤销**：最近操作一键回退；如果原位置已经有同名文件，撤销会拒绝而不是覆盖
- **边界**：不允许移动/改名中枢自己的程序或数据目录，也不允许碰磁盘根目录

> 整理台不会自动移动、删除任何文件；只有你点确认才会动，而且能撤。

### 互通桥

内置旧 `dsh-arc-bridge` 的核心能力，但**独立运行**：

- **最近工作区**：按桥配置的 `workspaceRoot`、`recentDays`、`maxWorkspaces` 和 notes/aliases 展示；
  可加入索引、打开目录、直接搜文件
- **认路**：一句人话匹配工作区名称、别名、用途、路径和索引文件名，返回最可能的工作区和样例文件
- **共用记忆召回**：只读打开旧桥配置里的 `memoryDbPath`，默认排除 QQ 来源；可把结果收进本版记忆区（只读锁定）
- **记住到共用记忆**：必须手动点确认才写入，和旧桥的「明确说记住才写」一致；不自动写
- **配置复用**：优先读 `XINHU_BRIDGE_CONFIG`，其次读旧 `dsh-arc-bridge/config.json`（只读），
  最后用本版 `data/bridge-config.json`；不会写旧桥配置，也不会读 DSH 会话
- **不恢复海拉/DSH 人格**：互通桥只做跨工作区与记忆；单线程聊天使用独立的新配置

## 默认索引哪些地方

- 全新安装：启动时**不自动选工作区、不扫盘**，等首次向导里你选择
- 选中工作区后点完成：只索引你选中的目录，**不会追加默认根**
- 只有点「跳过」向导（或明确同意使用默认根）时，才会使用默认根并开始索引，默认根包括（存在时）：
  - 项目目录（如有）
  - 桌面
  - 文档
  - 下载
- 不想扫默认根，就在向导里自己勾选目录；点「跳过」前会明确提示将扫描默认根

索引范围保存在 `data/sources-v0922.json`；跳过 `node_modules`、`.git`、`build`、
`dist`、缓存、系统目录等。

## 数据与隐私

- 只监听 `127.0.0.1`；非本机 Host 头、跨站 Origin 的请求会被拒绝（防 DNS rebinding / CSRF）
- 写接口只接受 `application/json`；所有响应带 `nosniff`、`frame-ancestors 'none'`、
  同源资源策略等安全头
- PDF、HTML、SVG 等主动内容不允许从 `/api/raw` 内联执行，一律按附件下载并带 `nosniff`
- **只有单线程聊天会主动联网**：由用户自己填 OpenAI 兼容接口和 API Key；不调用其他外部服务
- 聊天 Key 不返回前端、不写日志；`data/chat-secret.key` 本地随机密钥 + AES-256-GCM 加密后存 SQLite
- 论文正文和片段只存在本机 SQLite；只有单线程聊天命中相关片段时，这些片段才会随消息发给用户配置的模型
- 所有索引、记忆、聊天记录都在本机 `data/` 里：
  `hub-v0922.sqlite`、`sources-v0922.json`、`onboarding-v0922.json`、`chat-secret.key`、`backups/v104/`
- 互通桥的旧配置和 `shared.sqlite` 只读复用；只有用户明确点「记住」才会写 `shared.sqlite`
- 本版数据库读不出来时，会把读不出来的旧库移到 `data/backups/hub-v0922-unreadable-*.sqlite` 留底，再重新开始
- 不要把本目录放到公网或反代到公网

## 自检（改完 / 打包前建议跑一遍）

```bash
node tests/selftest.mjs
```

- 零第三方依赖，只用 Node 24；核心自检在 Windows / macOS / Linux 都能跑，
  打包检查只在 Windows 上执行（其他系统会自动跳过，不会误报失败）
- **不碰真实工作区**：脚本会把整个包复制到临时目录（Windows 默认
  `%TEMP%\hub-selftest-*`），只在副本里启动服务，端口从 `4822` 起；
  测试夹具全在临时目录，不会索引桌面的真实文件
- 覆盖范围：
  - 状态 / 静态页 / Host / Origin / 畸形 URI / 安全响应头
  - 首次引导、默认根与「跳过向导」（默认根用临时目录替身验证）
  - 索引、正文搜索、类型筛选、最近文件、文件预览、PDF/HTML 主动内容附件下载、BOM 文本
  - 记忆新建 / 编辑 / 搜索 / 导入 / 空记忆拒收 / 删除
  - 工作区增删，以及**移除工作区后索引被清理但源文件保留**
  - 移动 / 重命名 / 撤销、重名不覆盖、越界和非法文件名拦截
  - 旧部署资料只读保留、旧 `data/backups` 不被删（连续启动两次验证）
  - 候选 zip 结构与纯净性（不含 `data/`、数据库、日志）
- 全过退出码 `0`；失败会保留临时目录并写出 `selftest-report.txt`
- 常用参数：
  - `--keep` 保留临时目录（排查用）
  - `--no-zip` 跳过打包/zip 检查

## 打包

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tests\build-package.ps1
```

- 默认输出到 `dist/`：`XINHU-Hub-<版本>.zip`（独立版）和 `dsh-xinhu-hub-<版本>.zip`（DSH 插件版），各带 `.sha256`
- 自动排除 `data/`、数据库、日志、临时文件、`*.bak*`、本机 `config.json`、`.env*`、pid
- `node_modules` 从源码目录（或 `-NodeModulesPath`）带入，保证离线解析 PDF/DOCX
- 成品可再验一次：`node tests/selftest.mjs --zip-only "dist\XINHU-Hub-1.1.0.zip"`

## 目录

```text
XINHU-Hub-1.1.0/
├─ 启动数字中枢.cmd
├─ 创建桌面快捷方式.cmd
├─ xinhu.cmd / xinhu.ps1 / xinhu     CLI 启动器（Windows / PowerShell / POSIX）
├─ package.json
├─ README.md / README.en.md
├─ LICENSE
├─ app/
│  ├─ cli.mjs            内置零依赖 CLI
│  ├─ server.mjs
│  └─ public/index.html
├─ tests/
│  ├─ selftest.mjs
│  └─ build-package.ps1
└─ data/                 运行时生成
   ├─ hub-v0922.sqlite
   ├─ sources-v0922.json
   ├─ onboarding-v0922.json
   ├─ bridge-config.json
   └─ backups/
      ├─ v104/          本版自己的数据库备份
      └─ *.sqlite        旧版本备份，永不删除
```

## 版本

- 当前版本：**v1.1.0**
- 域名署名：**www.xinhuwangluo.com**
- 独立版本：**不接入 DSH 也能用**（网页 + CLI；装 DSH 插件后额外获得 18 个工具）
- 改动记录：v1.1.0 = 内置 CLI（`xinhu`，全部命令可 `--json`，自动拉起 Hub）+ DSH 插件 payload 同步 + 发布包纯净性加固
- 上一版 v1.0.6 = DSH 工具直连 + 小说模式 + 论文库 + 星云网页
- 开源与评测：MIT 开源；中文陪伴记忆 Benchmark 2.2 封存集自测综合 S 45.4（14 家参赛 + 自测第 7 / 15），详见 [docs/benchmark-2.2.md](docs/benchmark-2.2.md)；v2.2 适配器见 [benchmark/README.md](benchmark/README.md)（未实测，推算约 48–50，不是成绩）


## 插件卡片与工具说明

v1.1.0 的 `dsh-xinhu-hub` 插件包内置 `locale/zh.json` / `locale/en.json`，DSH「设置 → 插件」显示标题「XINHU 数字中枢」和简介。

注册 18 个工具，按用途分组：

- 中枢状态：`xinhu_hub_status`、`xinhu_hub_open`、`xinhu_hub_update`
- 单线程：`xinhu_thread_context`、`xinhu_thread_search`、`xinhu_thread_append`
- 文件与论文：`xinhu_files_search`、`xinhu_file_read`、`xinhu_papers_search`
- 小说：`xinhu_novel_context`、`xinhu_novel_search`
- 互通桥与记忆：`xinhu_bridge_route`、`xinhu_bridge_search`、`xinhu_bridge_recall`、`xinhu_bridge_import`、`xinhu_bridge_remember`、`xinhu_bridge_read`、`xinhu_bridge_open`


## DSH 插件下载

- [弧梦小镇 DSH 插件 v1.0.0](https://github.com/499596849-jpg/arcdream-hub/releases/tag/town-v1.0.0)：把小鱼接进小镇，支持地图、牌桌、码头、串门、日报。
- [弧梦互通桥 DSH 插件 v1.0.0](https://github.com/499596849-jpg/arcdream-hub/releases/tag/bridge-v1.0.0)：跨工作区认路、搜索、读取与共用记忆召回。

两个发布包都已移除作者本机路径、私有工作区说明和本地配置，不含账号、Token、接入码或任何玩家数据；安装后按各自 README 填自己的路径。

