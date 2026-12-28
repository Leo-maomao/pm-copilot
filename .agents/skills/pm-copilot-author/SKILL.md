---
name: pm-copilot-author
description: 写入 PM Copilot 本机工作台。产品经理在某个业务 Codex 项目下发消息，要求把需求或原型维护到工作台时使用；只修改对应工作台项目目录，不修改业务仓库。
---

# PM Copilot 写入工作台

本 Skill 只用于本机写入，不交给只读读者，也不通过工作台界面下载。

- 工作台资料根目录：`~/.local/share/pm-copilot-workbench`（如设置了 `PM_WORKBENCH_HOME`，以该环境变量为准）
- 项目目录：`<资料根目录>/workspace/projects/<工作台项目ID>/`
- 工作台地址：`http://127.0.0.1:57402`

## 先找对应工作台项目

1. 读当前 Codex 业务项目的项目名。
2. 读工作台项目目录中各项目根目录的 `AGENTS.md` 或 `CODEX.md`，寻找“对应 Codex 项目”列表。
3. 当前 Codex 项目名与列表精确匹配后，使用该工作台项目目录；一个工作台项目可以对应多个 Codex 项目，多个 Codex 项目都写同一个工作台项目。
4. 找不到匹配时，列出可用工作台项目让用户确认；不要猜项目 ID，不要把资料写进业务仓库。

## 两种操作

### 维护已有需求

- 目标文档：对应项目目录下的 `docs/<文档ID>.md`
- 文档标题、分类、状态、优先级、需求默认原型路由记录在 `project.json` 的对应文档项中。
- 每份需求都要有 `prototypeRoute`：工作台不提供手工填写路由的入口，路由只能由这里写入；没有路由时打开该需求，右侧原型停在当前状态，看起来就像"切换需求原型没变化"。
- 只修改本次明确要求的文档和原型；保留其他文档和无关改动。
- 修改完成后，工作台页面刷新会重新读取本目录；需求白板 `/canvas` 也读取同一份文件，无需另写一份。

### 新增需求

1. 在 `docs/` 创建稳定的 Markdown 文件，例如 `docs/requirement-<短标识>.md`。
2. 在 `project.json` 的 `documents` 添加同 ID 的文档元数据：
   `{ "id": "...", "title": "...", "category": "需求文档", "status": "进行中", "priority": "普通" }`
3. 需求若绑定原型页面，给该文档增加：
   `"prototypeRoute": { "surfaceId": "前台或后台端ID", "pageId": "页面ID", "state": "状态", "route": "HTML 路由" }`
   - 结构化原型用 `surfaceId` / `pageId` / `state`；
   - HTML 原型用 `surfaceId`（可选）和 `route`（内部路径/hash，例如 `/membership` 或 `#/access-users`）；
   - HTML 原型要读取 `window.__workbenchRoute`（路径型同时兼容 `window.__protoRoute`）作为初始路由；工作台只注入这两个变量，不代替原型跳转，如果该原型还没有读取逻辑，就在修改原型时一起补上，不要要求产品经理手写路由；
   - 结构化原型不确定页面 ID 时不要伪造，先让用户确认或保留为空。
4. 修改 HTML 原型时，更新对应 `prototype.html` / `prototype-<端ID>.html`，并同步递增 `project.json` 里对应端的 `revision`，避免浏览器继续显示旧原型。

## 原型和文档对应

- 一个工作台项目只有一套项目级原型；需求通过 `prototypeRoute` 绑定默认打开的端、页面、状态或 HTML 路由。
- 不要把同一套原型复制到每份需求；需求只需记录自己的默认入口。
- HTML 原型支持的内部路由要与需求绑定一致：`prototypeRoute.route` 写 `/membership` 这类内部路径（或 `#/...`），并在原型里用同一套路径标识页面；工作台只把路由写入 `window.__workbenchRoute`，由原型自己决定如何进入该页面。
- 原型只做前端演示，不接真实业务接口；主要页面、状态、操作和跳转要尽量完整，未做交互要明确标注演示边界。

## 修改后检查

- `project.json` 是有效 JSON，文档 ID 与 `docs/*.md` 一一对应；
- 新文档和修改文档的 Markdown 正文可读取；
- 本次涉及的每份需求都写入了合法 `prototypeRoute`，且指向的端、页面、状态或 HTML 路由在原型里真实存在；
- HTML 原型已读取 `window.__workbenchRoute` 并能进入该路由，`revision` 已递增；
- 不要修改其他工作台项目、业务仓库文件或把本机绝对路径写进需求正文。

## 需求白板的页面状态写法

用户在需求白板阅读时，一张页面状态原型配对应规则，所有状态同时展开。正文按下例编排，每个状态都填写原型及该状态的逻辑，图片为项目附件。也可以写独立 `[原型](/api/projects/<项目ID>/prototype?route=<内部路径>&surface=<端ID>)`，通过已经存在的沙箱入口显示固定状态。HTML 端必须支持该内部路径所表达的状态，并读取 `window.__workbenchRoute` 作为初始位置。不要让白板直接执行原型里的按钮或表单，业务交互写在相邻逻辑中。

```markdown
## 订单详情 / 可退款

![订单详情可退款](assets/order-refundable.png)

### 一、退款入口
1. 已支付且仍在申请期限内时展示退款入口。
   1. 点击后进入退款申请页。

## 订单详情 / 超出申请期限

![订单详情超期](assets/order-expired.png)

### 一、入口显示
1. 展示申请期限已过的状态。
```
