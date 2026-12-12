# Codex + 飞书原生工作台

这条路线的 AI 对话留在 Codex，飞书保存项目索引、需求正文、原型文件和分享结果。仓库不再新增常驻 AI 后台或自定义 H5 工作台。

## 当前状态速览（2026-12-12）

- 应用：`总览` + `项目` 分组下 3 个项目页（Hyvo / SeaCraft / SeaArt 视频编辑器），全部原生组件，零 AI 额度。
- 数据：3 个项目 / 133 条需求 / 3 个原型版本，需求全部带「项目名称」「摘要」，来自原需求管理器的真实需求。
- 排版：133 篇需求全部按小节重排为「图文穿插」，263 张截图与原文一一对应；项目页左侧卡片直接显示摘要，右侧固定显示当前原型。
- 自检：`pnpm --filter @pm-copilot/feishu-workbench check` 全绿（含字段类型断言）。
- 插件：`feishu-workbench` 0.1.4 已作为个人插件安装并**在 Codex 会话内挂载成功**（2026-12-12 验证：`feishu_workspace_overview` 与 `feishu_project_context` 直接调用返回真实数据）；升级后仍需重启 Codex 才会加载新版本。
- 权限：应用对组织内链接可读；需求文档默认私有，按需单独分享。
- 已知限制：应用模式不支持自定义 CSS；看板不能渲染超链接字段；页内标签页不能脚本搬组件，多项目用「一项目一页」。

这条路线不使用妙搭作为主链路：妙搭免费额度只适合体验，完整应用运行和搭建 AI 不是长期免费能力。Codex 负责对话和生成，插件只调用飞书原生 OpenAPI。

飞书侧使用独立的「PM Copilot」企业自建应用（`cli_ab90c46962381c0c`），不要复用 Qiki 等个人助手应用的凭证、权限或重定向地址。

## 主入口

工作台主入口是飞书多维表格的**应用模式**，不是文档里的 HTML 面板：

- 顶部导航只保留 `总览` 和一个 `项目` 页面组；各项目页面收在组的下拉里，项目变多时导航不会被撑爆，也不再和首页项目卡片重复平铺。
- `总览` 页面全部使用飞书原生组件，**不调用「创建 AI 组件」**，因此不消耗 AI 额度，也不出现「AI 生成」角标。自上而下四段，允许纵向滚动、无横向滚动：
  1. 三张指标卡：项目总数、需求文档数、原型版本数。
  2. 三张原生图表：环形图（项目状态分布）、条形图（需求状态分布）、折线图（原型版本趋势，横轴为日期字段「创建日期」）。
  3. 项目卡片列表：每个项目一条，只保留项目描述、状态、最近同步、最近需求、负责人姓名，内部 uuid / open_id / 云盘 token 字段全部隐藏。
  4. 需求看板（按「状态」分列，卡片显示标题、最近同步、项目名称）+ 需求明细表 + 原型版本表；表格里 uuid 与 token 列已隐藏，原型表带「打开原型」链接。
- 看板与表格的「可见字段」要盯住三个容易漏的内部字段：`所属项目`（projectId uuid）、`原型版本`（版本 id）、`文档标识`（doc token）。它们默认可见，必须逐个手动隐藏，否则卡片上会出现长串标识。
- **看板不要开启「文档链接」**：该字段是超链接类型，看板卡片不支持渲染，一旦勾选整块看板会变成空白（表格里可以正常显示链接）。需要点开文档时走「需求明细」表的链接列。
- 项目页面（每个项目一页）：左侧是需求卡片列表（已按该项目过滤、按「最近同步」倒序，最新需求在最上面），右侧内嵌当前原型文件，可以直接输入和点击；两栏等高，整页控制在一屏内。
- 新增项目页的固定做法：复制一个已有项目页 → 改两处（左侧列表的筛选项改成该项目的「项目标识」，右侧内嵌网页改成该项目当前原型的文件链接）→ 在导航里把复制出来的「XX 副本」改成项目名。
- 原型历史不放项目页：项目页只放「当前原型」，保证一屏；历史版本统一在总览的「原型版本」表里看，点「打开原型」直达对应文件。
- 「边看边测」页（每个项目一页）：左侧内嵌该项目当前主需求文档，右侧内嵌当前原型，一屏内可边读文档边点原型。主需求文档是页面级静态配置，换一篇需求需要改左侧内嵌网页的 URL；飞书原生组件不支持按左侧列表选中记录动态切换 iframe。
- 当前页面清单（`pageId` 可直接拼在应用地址后面）：

| 页面 | pageId |
| --- | --- |
| 总览 | `pge5GZNjzUQpYsXj` |
| Hyvo | `pge4kPhtK9ATaNE5` |
| SeaCraft | `pgecE5kUWA6wjPV5` |
| SeaArt 视频编辑器 | `pgeS5CLCGz96bflQ` |
| Hyvo · 边看边测 | `pgeFnGZfYTrbZmyp` |
| SeaCraft · 边看边测 | `pgenFoYSRgydICJO` |
| SeaArt · 边看边测 | `pgesc0W8q5vXaIFt` |

应用本体的分享状态已在 2026-12-12 验证：链接分享为「用户所属组织 / 组织内获得链接的人可阅读」，同事打开链接即是只读视图。需求文档本身仍默认「仅自己可见」，要给别人看时单独在文档里分享。

真实数据迁移（2026-12-12）：把原需求管理器 `requirements/` 下的三个项目全量导入——Hyvo 1 篇、SeaCraft 13 篇、SeaArt 视频编辑器 119 篇，共 133 篇需求、1994 条段落索引、3 个占位原型；测试用的演示项目与验收项目（含云盘文件）已全部清理，`check` 显示 `3 项目 / 133 需求 / 3 原型 / 133 条摘要` 全绿。需求正文按小节重建为「图文穿插」，263 张需求截图按所属小节嵌入（覆盖率 263/263），逐篇核对图片数与源文件一致；段落索引用批量接口写入。

- 需求表增加冗余字段「项目名称」（见 ADR 0049），卡片、看板、表格统一显示项目名，`所属项目` 只用于筛选。
- 项目记录的「最近同步」跟随该项目最近一次文档或原型操作更新，项目卡片显示的是真实活跃时间，不会停在建项目那一刻。
- 原始数据表页面不出现在导航里，数据仍由 Codex 通过 MCP 维护。

#### 总览页重建清单（自上而下）

| # | 组件 | 尺寸 | 数据源 | 关键配置 |
| --- | --- | --- | --- | --- |
| 1 | 指标卡 ×3 | 611×140 | 项目 / 需求文档 / 原型版本 | 统计记录总数；标题分别为项目总数、需求文档数、原型版本数 |
| 2 | 环形图「项目状态分布」 | 611×400 | 项目表 | 扇区分组=状态，扇区数值=统计记录总数 |
| 3 | 条形图「需求状态分布」 | 611×400 | 需求表 | 纵轴=状态，横轴=统计记录总数 |
| 4 | 折线图「原型版本趋势」 | 611×400 | 原型版本表 | 横轴=创建日期（日期分组），纵轴=统计记录总数 |
| 5 | 卡片列表「项目」 | 1865×634 | 项目表 | 卡片标题=项目名称；只留 项目描述/状态/最近同步/最近需求/负责人姓名；隐藏 负责人(open_id)、云盘目录、当前原型版本、项目标识 |
| 6 | 看板「需求看板」 | 1865×504 | 需求表 | 分组依据=状态；卡片只留 标题/最近同步/项目名称；排序=最近同步 降序；**不要勾选文档链接** |
| 7 | 表格「需求明细」 | 1865×322 | 需求表 | 显示 标题/分类/状态/分享状态/文档链接/最近同步/项目名称；排序=最近同步 降序 |
| 8 | 表格「原型版本」 | 1865×322 | 原型版本表 | 显示 版本说明/文件链接/创建时间 |

#### 项目页模板（复制即用）

- 左侧 卡片列表「需求文档」483×712：数据源需求表，筛选 `所属项目 = 该项目标识`，字段只留 状态/文档链接/最近同步/项目名称，排序 最近同步 降序。
- 右侧 内嵌网页 1288×712：填该项目当前原型的文件链接（`https://<租户>.feishu.cn/file/<token>`）。
- 两栏顶部对齐、等高，整页控制在一屏内。

多维表格的卡片不能嵌套另一张表的记录，所以项目记录里维护了一个 `最近需求` 摘要字段（`需求标题 · 状态`），由插件在创建需求、修改文档、同步原型后刷新，首页直接读这个字段。项目记录同时保存 `负责人`（open_id）与 `负责人姓名`，摘要刷新时会回填姓名。

`feishu_bootstrap_workspace` 对新库会把 `项目名称 / 版本说明 / 标题` 放在第一列当主字段；对已有库只补齐缺失字段，不重排、不删除。

### 应用模式的能力边界

以下是飞书应用模式本身的限制，不是配置遗漏：

- 卡片点击只能打开记录详情抽屉，不能跳转到另一个页面；项目入口因此放在 `项目` 页面组里。
- 「内嵌网页」的地址是组件级静态配置，一个页面只能固定一套原型；`前端 / 后台` 多套原型或按项目动态切换需要 aPaaS 或自建页面。
- 记录详情抽屉会列出表里的全部字段，不能按组件配置隐藏内部标识字段。

需要「点项目卡片直接进二级页」「按记录切换右侧原型」这类交互时，只能改用飞书低代码平台（aPaaS）。

### 主字段迁移（uuid 换名称）

多维表格的主字段（第一列）不能隐藏、不能删除，也不能在界面里换位，所以「项目标识 / 版本标识」目前仍是 uuid。换成人类可读名称要跑一次迁移脚本：

```sh
# 先看计划，不写入
node packages/feishu-workbench/scripts/migrate-primary-fields.mjs --dry-run
# 确认后执行
node packages/feishu-workbench/scripts/migrate-primary-fields.mjs --yes
```

脚本按「临时字段存 uuid → 主字段改写为名称 → 删除旧名称字段 → 两列改名」的顺序执行，完成后主字段是「项目名称 / 版本说明」，uuid 落到「项目标识 / 版本标识」，插件读取路径不变。需要本机 `~/.config/pm-copilot/feishu-workbench.json` 里的有效 user token（或 `FEISHU_WORKBENCH_USER_TOKEN`）。

当前工作区已经执行过迁移：项目表第一列是「项目名称」，原型版本表第一列是「版本说明」。

`文档链接`、`文件链接` 是**超链接字段**，插件写入时按字段类型自动写 `{ link, text }`（文本字段仍写字符串），读取时优先取 `link`。不要在界面上把它们改成纯文案，否则链接会丢；同步时会按文档 token 自动补回。

演示数据：`node packages/feishu-workbench/scripts/seed-demo.mjs` 会写入 3 个「演示 ·」项目（各 2 条需求 + 1 个原型），`--remove` 清理。删除只清多维表格记录，飞书文档和云盘文件保留。

重新授权只要一条命令（会起本地回调服务、打印授权链接，收到 code 后自动换 token 并写回配置）：

```sh
pnpm --filter @pm-copilot/feishu-workbench auth
# 加 --open 会用系统默认浏览器打开；--print-url 只打印链接不启动服务
```

飞书 user token 只有 2 小时。仓库里的 `ensureFreshToken()` 会在 token 快过期时用 refresh token 自动续期（MCP 每次调用前执行），前提是：开发者后台开通 `offline_access` 权限、重新授权一次让配置里出现 `userRefreshToken`，并在本机配置里保存 `appId` / `appSecret`。缺任何一项时退化为普通 token，不报错。`文档链接` 是文本字段、存完整 URL，不要把它改成纯文案；文档同步时若发现该值不是 http(s) 链接，会用文档 token 重新补回。

外观可调的是飞书原生能力：主题（默认/云蓝/清新/柔光/未来/科技）、侧边或顶部导航、页面背景、组件背景与描边、卡片标题和字段显隐。应用模式不支持任意 CSS；需要自定义样式要改用飞书低代码平台（aPaaS）。

### 字段类型升级（看板与趋势图需要）

原生「看板」按状态分列、「折线图」按时间聚合，都要求字段有正确的类型，纯文本撑不起来。跑一次幂等脚本即可：

```sh
node packages/feishu-workbench/scripts/migrate-view-fields.mjs --dry-run
node packages/feishu-workbench/scripts/migrate-view-fields.mjs --yes
```

脚本做两件事：给原型版本表补日期字段「创建日期」并用「创建时间」文本回填（新版本由同步逻辑写入毫秒时间戳）；把项目表、需求表的「状态」由文本改成单选，选项取现有值。重复执行不会重复建字段，也不会丢数据。

### 数据自检

工作台的组件依赖几条固定约定，改完数据或新增项目后跑一次只读自检：

```sh
node packages/feishu-workbench/scripts/check-layout-data.mjs
node packages/feishu-workbench/scripts/check-layout-data.mjs --json
# 等价写法
pnpm --filter @pm-copilot/feishu-workbench check
```

它会检查：每个项目是否有原型、每条需求是否有「项目名称」、状态值是否在 `规划中 / 进行中 / 已上线` 之内、每个原型版本是否有日期型「创建日期」、项目「最近同步」有没有落后于它最新的需求，以及**字段类型**——需求表「状态」必须是单选(3)、「项目名称」必须存在、原型版本「创建日期」必须是日期(5)，防止有人把字段改回文本让看板和趋势图悄悄失效。发现问题时逐条列出并以退出码 1 结束，方便接到发布流程里。

## 组成

- `packages/feishu-workbench`：飞书 Docx、Drive、Bitable 适配层和同步规则。
- `plugins/feishu-workbench`：Codex 本地 stdio MCP 插件。
- 飞书多维表格：`Projects`、`Documents`、`DocChunks`、`PrototypeVersions`、`Illustrations`、`SyncRuns`。
- 飞书云盘：`PM Copilot/<项目>/prototype` 和截图目录。
- 飞书文档：需求正文唯一权威。

### 在 Codex 里启用插件

插件以「个人插件」形式安装，仓库里的 `plugins/feishu-workbench` 是源，运行时副本在：

```
~/.codex/plugins/cache/personal/feishu-workbench/<version>/
```

启用需要在 `~/.codex/config.toml` 里有一条：

```toml
[plugins."feishu-workbench@personal"]
enabled = true
```

更新插件时把 `plugins/feishu-workbench/` 覆盖到对应版本目录，并确认 `packages/feishu-workbench/dist/index.js` 已构建（MCP 进程按 `~/.config/pm-copilot/config.json` 里的 `repositoryRoot` 加载它）。改完重启 Codex 才会挂载新的 MCP 工具；工具面可用 `initialize` + `tools/list` 自测，正常会列出 `feishu_workspace_overview`、`feishu_project_context`、`feishu_sync_prototype` 等。

多维表格里的表名和字段名都用中文（`项目`、`需求文档`、`标题`、`状态`…），代码内部仍用英文字段键，运行时读取字段定义解析成实际字段名，因此改显示名不会破坏插件写入。

## 首次配置

1. 在飞书开放平台创建企业自建应用，授予云文档、云空间、多维表格、图片和用户信息权限。
2. 将用户令牌放在可信本机环境变量 `FEISHU_WORKBENCH_USER_TOKEN`；不要写入仓库或对话。
3. 构建：

```sh
pnpm build:workbench
```

4. 在 Codex 中安装 `plugins/feishu-workbench` 插件，或通过仓库市场入口加载。
5. 调用 `feishu_bootstrap_workspace`。工具会创建多维表格、六张数据表和云盘根目录，配置写入 `~/.config/pm-copilot/feishu-workbench.json`，权限为 `0600`。

如已有表格，可在配置文件中填写 `baseAppToken`、`rootFolderToken` 和六张表的 `tables`。也可以用 `FEISHU_WORKBENCH_*` 环境变量覆盖，但不要把令牌写进文档。

## 使用

在 Codex 中直接对话，结束时明确说“同步到飞书”。插件工具包括：

| 工具 | 作用 |
| --- | --- |
| `feishu_workspace_overview` | 读取项目、文档、原型和同步异常 |
| `feishu_sync_workbench` | 生成或刷新飞书文档里的旧版 HTML 总览快照（日常入口是原生应用页，不需要调用） |
| `feishu_project_context` | 读取项目上下文、文档和最近原型版本 |
| `feishu_create_project` | 创建云盘目录和项目记录 |
| `feishu_create_requirement` | 创建飞书原生需求文档并登记 |
| `feishu_read_document` | 读取文档修订和 block 树 |
| `feishu_update_document` | 按 block 修改正文 |
| `feishu_relayout_document` | 把一篇需求文档重排为每个小节「图文穿插」 |
| `feishu_sync_prototype` | 上传单文件 HTML 原型并维护文档内 HTML 小组件块 |
| `feishu_insert_capture` | 上传截图并插入指定 block 后 |
| `feishu_share_document` | 设置组织内获得链接只读 |
| `feishu_search` | 跨项目检索文档段落 |
| `feishu_bootstrap_workspace` | 首次创建多维表格和云盘目录 |

`feishu_sync_workbench` 仍会在根目录维护《PM Copilot 工作台》文档，把总览生成为 HTML 小组件块，作为分享给外部的只读快照。日常使用请打开多维表格应用（侧边导航里的 `总览` 和项目页），那里是原生组件，不需要复制链接。

### 需求文档排版

真实需求文档统一采用「H2 小节 + 图文穿插」：本节图片按顺序放到对应 H3 子需求之前，图后紧跟这一节的说明；没有 H3 的小节，图片和正文段落交替出现。图片按原始比例缩放，横图最大 720px 宽，长截图最大 900px 高。重排只用原生标题、段落、列表和图片 block，不嵌入 HTML。

批量重排：

```sh
# 先看计划
node packages/feishu-workbench/scripts/relayout-requirements.mjs --dry-run
# 全部重排
node packages/feishu-workbench/scripts/relayout-requirements.mjs --yes
# 只重排一个项目，或只跑前 N 篇
node packages/feishu-workbench/scripts/relayout-requirements.mjs --yes --project SeaCraft
node packages/feishu-workbench/scripts/relayout-requirements.mjs --yes --limit 5
# 多进程分片（每个进程处理 1/4）
node packages/feishu-workbench/scripts/relayout-requirements.mjs --yes --project "SeaArt 视频编辑器" --shard 0/4
```

重排会清空并重建正文，文档 ID、URL、分享权限不变；完成后自动刷新修订号、摘要、段落索引和项目最近同步。

需求表的「摘要」字段由正文第一句生成，项目页卡片直接展示。新增或修改需求时插件会自动维护；老库可跑一次幂等回填：

```sh
node packages/feishu-workbench/scripts/ensure-summary-field.mjs --dry-run
node packages/feishu-workbench/scripts/ensure-summary-field.mjs --yes
```

## 边界

- Codex 对话不同步到飞书；飞书只保存结果。
- 默认不自动监听 Codex，也不在后台运行；读取可以随时发生，写入需要用户明确触发。
- 原型使用单文件 HTML 存云盘，并通过飞书文档 `add_ons`（block type 40）小组件块嵌入需求正文；应用里的右栏用「内嵌网页」组件指向原型文件的云盘地址，可直接交互。
- 「内嵌网页」地址是组件级静态配置：新版本原型需要同步更新该地址，左栏点选需求不会自动切换右栏原型；这一层能力需要 aPaaS 才能做到。
- 文档修改使用读取到的修订值；外部编辑、block 删除或并发变化时停止，不整篇覆盖。
- 真实飞书权限、图片上传、分享和协作查看仍需使用真实账号验收；模拟测试不能代替线上联调。

## 常见故障对照

| 现象 | 大概率原因 | 处理 |
| --- | --- | --- |
| 需求看板整块空白 | 卡片「可见字段」勾了 `文档链接`（超链接字段看板渲不出来） | 取消勾选；跳转走需求明细表的链接列 |
| 卡片/表格出现长串 uuid | `所属项目`、`原型版本`、`文档标识` 被设为可见 | 在组件「可见字段」里逐个隐藏 |
| 折线图没有横轴或时间错乱 | 原型版本「创建日期」被改回文本 | 跑 `migrate-view-fields.mjs --yes` 补日期字段并回填 |
| 看板分组列变少/变乱 | 需求表「状态」被改回文本 | 同上脚本升级为单选；`check` 会提前报出来 |
| 项目页右侧空白 | 内嵌网页地址没换成该项目原型，或原型文件被删 | 重新填 `https://<租户>.feishu.cn/file/<token>` |
| Codex 里看不到 `feishu_*` 工具 | 插件没装到个人插件目录，或装完没重启 | 检查 `~/.codex/plugins/cache/personal/feishu-workbench/<version>/` 与 `config.toml` 的 `enabled = true`，然后重启 Codex |
| `check` 报数据问题 | 缺原型 / 缺项目名 / 状态越界 | 按输出逐条修；缺项目名可重跑回填脚本 |

## 验证

```sh
pnpm --filter @pm-copilot/feishu-workbench test
pnpm test:workbench
pnpm check
pnpm test
pnpm build
```
