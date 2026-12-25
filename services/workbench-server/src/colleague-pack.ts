import { deflateRawSync } from 'node:zlib';

/** A minimal single-level ZIP writer; no dependency is added for two files. */
function crc32(bytes: Buffer) {
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++)
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ -1) >>> 0;
}

function zip(files: readonly { path: string; content: string }[]) {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.path, 'utf8');
    const data = Buffer.from(file.content, 'utf8');
    const compressed = deflateRawSync(data);
    const crc = crc32(data);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    name.copy(local, 30);
    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    locals.push(local, compressed);
    centrals.push(central);
    offset += local.length + compressed.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, directory, end]);
}

function skill(baseUrl: string) {
  return `---
name: pm-copilot-requirements
description: 读取产品经理工作台里的需求与产品资料。当用户提到查看某个项目的需求、PRD、产品文档、原型、验收标准，或要求按需求实现、核对实现时使用；数据只读。
---

# PM Copilot 需求

产品经理在本机运行工作台，把项目资料、需求文档和原型发布到局域网。你通过下面的只读 HTTP 接口读取，不需要登录。

- 工作台地址：\`${baseUrl}\`
- 只读：任何 POST / PUT / DELETE 都会被拒绝，不要尝试修改。
- 该地址是产品经理电脑的局域网 IP。请求失败（连接被拒绝）或返回 404 时，先向用户确认当前地址，不要猜测。

## 使用流程

1. 先取目录：\`curl -s "${baseUrl}/api/workspace?bodies=0"\`。返回 JSON，\`projects\` 数组里每项有 \`id\`、\`name\`、\`description\`、\`categories\`，以及 \`documents\` 数组（\`id\`、\`title\`、\`category\`、\`status\`、\`priority\`）。**不要在这一步拉正文。**
2. 按项目名、分类或标题关键词定位目标文档。存在多个候选时，列出候选让用户选，不要自己挑一个。
3. 取单篇正文：\`curl -s "${baseUrl}/api/projects/<项目ID>/documents/<文档ID>"\`。返回 \`{ "project": { "id", "name" }, "document": { "id", "title", "category", "status", "priority", "body" }, "link" }\`，\`body\` 是 Markdown 全文。
4. 需要时取原型：目录里项目的 \`prototype.surfaces\`（结构化原型）或 \`htmlPrototype\`（离线 HTML 原型）列出可用的端。
   - 结构化原型某端某页：\`${baseUrl}/preview/<项目ID>/<端ID>?page=<页面ID>&state=<状态>\`
   - 离线 HTML 原型：\`${baseUrl}/api/projects/<项目ID>/prototype\`（可加 \`?surface=<端ID>\`）
   - 页面上给用户看的链接：\`${baseUrl}/r/<项目ID>/<文档ID>\`
5. 正文里的 \`![说明](assets/<文件名>)\` 是配图，地址为 \`${baseUrl}/api/assets/<项目ID>/<文件名>\`。需要看图时用图片查看工具打开该地址；Markdown 里其他写法（如 \`assets/xxx\`）同理取文件名。
6. \`GET ${baseUrl}/api/version\` 返回 \`{ "version": "..." }\`，同一轮任务里内容可能变化，需要最新内容时重新读取单篇文档。

## 结果怎么用

- 实现或核对代码时，以正文中的规则、操作、异常和验收为准；遇到「待确认」「待定」的条目要明确列出，不要替产品做决定。
- 引用需求时给出文档标题、所属项目，以及 \`/r/<项目ID>/<文档ID>\` 页面链接，方便用户点开。
- 正文是 Markdown，保留标题层级和编号；配图链接一并说明位置。
- 接口没有返回的内容就是没有，不要编造。请求失败如实说明原因。

## 接口速查

| 用途 | 请求 |
| --- | --- |
| 项目与文档目录（无正文） | \`GET /api/workspace?bodies=0\` |
| 单篇文档全文 | \`GET /api/projects/<项目ID>/documents/<文档ID>\` |
| 内容版本 | \`GET /api/version\` |
| 配图 | \`GET /api/assets/<项目ID>/<文件名>\` |
| 离线 HTML 原型 | \`GET /api/projects/<项目ID>/prototype[?surface=<端ID>]\` |
| 结构化原型页面 | \`GET /preview/<项目ID>/<端ID>?page=<页面ID>&state=<状态>\` |
| 给用户的需求页面 | \`${baseUrl}/r/<项目ID>/<文档ID>\` |
`;
}

function readme(baseUrl: string) {
  return `# PM Copilot 需求 Skill

把整个 \`pm-copilot-requirements\` 文件夹放到你的 Agent 的 skills 目录，装好后直接说「看一下 <项目名> 的需求」即可。

| Agent | 放到哪里 |
| --- | --- |
| Codex | \`~/.codex/skills/\` |
| Claude Code | \`~/.claude/skills/\` |
| 其他支持 skills 的 Agent | 对应的 skills 目录 |

- 工作台地址：${baseUrl}
- 页面入口：${baseUrl}
- 只读：不能编辑或删除内容。
- 打不开时先确认你和产品经理在同一个局域网，并确认地址里的 IP 是否变了（换了网络会变，找产品经理重新下载一份即可）。
`;
}

export function colleaguePack(baseUrl: string) {
  return zip([
    { path: 'pm-copilot-requirements/SKILL.md', content: skill(baseUrl) },
    { path: 'pm-copilot-requirements/README.md', content: readme(baseUrl) },
  ]);
}

function authorSkill(baseUrl: string, home: string) {
  return `---
name: pm-copilot-author
description: 写入 PM Copilot 本机工作台。产品经理在某个业务 Codex 项目下发消息，要求把需求或原型维护到工作台时使用；只修改对应工作台项目目录，不修改业务仓库。
---

# PM Copilot 写入工作台

本 Skill 只用于本机写入，不要把它交给只读读者。

- 工作台资料根目录：\`${home}\`
- 项目目录：\`${home}/workspace/projects/<工作台项目ID>/\`
- 工作台地址：${baseUrl}

## 先找对应工作台项目

1. 读当前 Codex 业务项目的项目名。
2. 读工作台项目目录中各项目根目录的 \`AGENTS.md\` 或 \`CODEX.md\`，寻找“对应 Codex 项目”列表。
3. 当前 Codex 项目名与列表精确匹配后，使用该工作台项目目录；一个工作台项目可以对应多个 Codex 项目，多个 Codex 项目都写同一个工作台项目。
4. 找不到匹配时，列出可用工作台项目让用户确认；不要猜项目 ID，不要把资料写进业务仓库。

## 两种操作

### 维护已有需求

- 目标文档：对应项目目录下的 \`docs/<文档ID>.md\`
- 文档标题、分类、状态、优先级、需求默认原型路由记录在 \`project.json\` 的对应文档项中。
- 只修改本次明确要求的文档和原型；保留其他文档和无关改动。
- 修改完成后，工作台页面刷新会重新读取本目录。

### 新增需求

1. 在 \`docs/\` 创建稳定的 Markdown 文件，例如 \`docs/requirement-<短标识>.md\`。
2. 在 \`project.json\` 的 \`documents\` 添加同 ID 的文档元数据：
   \`{ "id": "...", "title": "...", "category": "需求文档", "status": "进行中", "priority": "普通" }\`
3. 需求若绑定原型页面，给该文档增加：
   \`"prototypeRoute": { "surfaceId": "前台或后台端ID", "pageId": "页面ID", "state": "状态", "route": "HTML 路由" }\`
   - 结构化原型用 \`surfaceId\` / \`pageId\` / \`state\`；
   - HTML 原型用 \`surfaceId\`（可选）和 \`route\`（内部路径/hash，例如 \`/membership\` 或 \`#/access-users\`）；
   - HTML 原型通过 \`window.__workbenchRoute\` 读取路由，路径型同时兼容 \`window.__protoRoute\`；
   - 不确定时不要伪造页面 ID，先让用户确认或保留为空。
4. 修改 HTML 原型时，更新对应 \`prototype.html\` / \`prototype-<端ID>.html\`，并同步递增 \`project.json\` 里对应端的 \`revision\`，避免浏览器继续显示旧原型。

## 原型和文档对应

- 一个工作台项目只有一套项目级原型；需求通过 \`prototypeRoute\` 绑定默认打开的端、页面、状态或 HTML 路由。
- 不要把同一套原型复制到每份需求；需求只需记录自己的默认入口。
- 原型只做前端演示，不接真实业务接口；主要页面、状态、操作和跳转要尽量完整，未做交互要明确标注演示边界。

## 修改后检查

- \`project.json\` 是有效 JSON，文档 ID 与 \`docs/*.md\` 一一对应；
- 新文档和修改文档的 Markdown 正文可读取；
- 原型页面/路由确实存在，HTML 原型 \`revision\` 已更新；
- 不要修改其他工作台项目、业务仓库文件或把本机绝对路径写进需求正文。
`;
}

function authorReadme(baseUrl: string, home: string) {
  return `# PM Copilot 写入 Skill

把整个 \`pm-copilot-author\` 文件夹放到本机 Codex 的 skills 目录（通常为 \`~/.codex/skills/\`），之后在对应业务项目下直接说「把这条需求维护到工作台」即可。

- 仅限本机使用：包含这台电脑的工作台资料根目录，不要发给同事。
- 工作台地址：${baseUrl}
- 资料根目录：${home}
- 它只修改工作台项目目录里的文档、原型和配置，不修改业务仓库。
- 第一次使用前，先在工作台项目编辑弹窗中填写对应的 Codex 项目名。
`;
}

export function authorPack(baseUrl: string, home: string) {
  return zip([
    { path: 'pm-copilot-author/SKILL.md', content: authorSkill(baseUrl, home) },
    {
      path: 'pm-copilot-author/README.md',
      content: authorReadme(baseUrl, home),
    },
  ]);
}
