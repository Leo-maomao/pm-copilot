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
description: 读取产品经理需求白板里的需求、逻辑规则、配图与原型。当用户提到查看某个项目的需求、PRD、白板、产品文档、原型、验收标准，或要求按需求实现、核对实现时使用；数据只读。
---

# PM Copilot 需求白板

产品经理在本机运行需求白板工作台，把项目资料、需求文档、配图和原型发布到局域网。你通过下面的只读 HTTP 接口读取，不需要登录。

- 白板地址：\`${baseUrl}\`（入口 \`${baseUrl}/canvas\`）
- 只读：任何 POST / PUT / DELETE 都会被拒绝，不要尝试修改。
- 该地址是产品经理电脑的局域网 IP。请求失败（连接被拒绝）或返回 404 时，先向用户确认当前地址，不要猜测。
- 工作台只有需求白板一套界面；正文是 Markdown，白板按其中的标题层级呈现分区、页面状态和规则卡片。

## 使用流程

1. 先取目录：\`curl -s "${baseUrl}/api/workspace?bodies=0"\`。返回 JSON，\`projects\` 数组里每项有 \`id\`、\`name\`、\`description\`、\`categories\`，以及 \`documents\` 数组（\`id\`、\`title\`、\`category\`、\`status\`、\`priority\`、\`updatedAt\`、\`prototypeRoute\`）。**不要在这一步拉正文。**
2. 按项目名、分类或标题关键词定位目标文档。存在多个候选时，列出候选让用户选，不要自己挑一个。
3. 取单篇正文：\`curl -s "${baseUrl}/api/projects/<项目ID>/documents/<文档ID>"\`。返回 \`{ "project": { "id", "name" }, "document": { "id", "title", "category", "status", "priority", "body", ... }, "link" }\`，\`body\` 是 Markdown 全文。
4. 按白板结构理解正文：
   - \`## 主题\` 是功能域或动作分组（如「发布快应用」「全局规范」）；\`## 全局规范\` 是跨页面共用规则。
   - \`### 界面对象 / 状态\` 是一个白板状态单元；标题下第一段可以是该状态的原型或截图，后面跟 \`#### 规则主题\` 和有序列表。
   - \`![说明](assets/<文件名>)\` 是该状态的配图，图片地址为 \`${baseUrl}/api/assets/<项目ID>/<文件名>\`。需要看图时用图片查看工具打开；Markdown 里其他写法（如 \`assets/xxx\`）同理取文件名。
   - \`[原型](/api/projects/<项目ID>/prototype?surface=<端ID>&route=<内部路径>)\` 是该状态绑定的 HTML 原型入口，直接以浏览器打开该地址即可看到对应原型状态（路由由原型读取 \`window.__workbenchRoute\` 生效）。
5. 需要时取原型：目录里项目的 \`prototype.surfaces\`（结构化原型）或 \`htmlPrototype\`（离线 HTML 原型）列出可用的端。
   - 结构化原型某端某页：\`${baseUrl}/preview/<项目ID>/<端ID>?page=<页面ID>&state=<状态>\`
   - 离线 HTML 原型：\`${baseUrl}/api/projects/<项目ID>/prototype\`（可加 \`?surface=<端ID>&route=<内部路径>\`）
   - 需求级默认原型入口记录在文档的 \`prototypeRoute\`（\`surfaceId\` / \`pageId\` / \`state\` / \`route\`）；单个状态以正文里的原型行为准。
   - 给用户看的白板页面：\`${baseUrl}/canvas/r/<项目ID>/<文档ID>\`
6. \`GET ${baseUrl}/api/version\` 返回 \`{ "version": "..." }\`，同一轮任务里内容可能变化，需要最新内容时重新读取单篇文档。

## 结果怎么用

- 实现或核对代码时，以正文中的规则、操作、异常和验收为准；遇到「待确认」「待定」的条目要明确列出，不要替产品做决定。
- 引用需求时给出文档标题、所属项目，以及 \`/canvas/r/<项目ID>/<文档ID>\` 页面链接，方便用户点开。
- 正文是 Markdown，保留标题层级和编号；配图、原型链接一并说明位置。
- 接口没有返回的内容就是没有，不要编造。请求失败如实说明原因。

## 接口速查

| 用途 | 请求 |
| --- | --- |
| 项目与文档目录（无正文） | \`GET /api/workspace?bodies=0\` |
| 单篇文档全文 | \`GET /api/projects/<项目ID>/documents/<文档ID>\` |
| 内容版本 | \`GET /api/version\` |
| 配图 | \`GET /api/assets/<项目ID>/<文件名>\` |
| 离线 HTML 原型 | \`GET /api/projects/<项目ID>/prototype[?surface=<端ID>&route=<内部路径>]\` |
| 结构化原型页面 | \`GET /preview/<项目ID>/<端ID>?page=<页面ID>&state=<状态>\` |
| 给用户的需求白板 | \`${baseUrl}/canvas/r/<项目ID>/<文档ID>\` |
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
- 页面入口：${baseUrl}/canvas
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
