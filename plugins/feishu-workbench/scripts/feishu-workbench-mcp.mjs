import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const pluginVersion = JSON.parse(
  await readFile(
    new URL('../.codex-plugin/plugin.json', import.meta.url),
    'utf8',
  ),
).version;
const pmConfigPath =
  process.env.PM_COPILOT_CONFIG_PATH ??
  join(homedir(), '.config', 'pm-copilot', 'config.json');

const editSchema = {
  type: 'object',
  required: ['operation'],
  additionalProperties: false,
  properties: {
    operation: {
      type: 'string',
      enum: ['replace_text', 'insert_after', 'delete'],
    },
    blockId: { type: 'string' },
    afterBlockId: { type: 'string' },
    content: { type: 'string' },
  },
};

const tools = [
  {
    name: 'feishu_workspace_overview',
    description:
      '读取飞书多维表格中的项目、文档、原型版本和最近同步异常。只读。',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {},
    },
  },
  {
    name: 'feishu_sync_workbench',
    description:
      '根据当前项目、文档、原型和同步记录生成或刷新飞书文档里的总览工作台面板。',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {},
    },
  },
  {
    name: 'feishu_project_context',
    description:
      '读取项目、文档索引、当前原型和最近版本；可选读取一份文档的 block 树。用于 Codex 继续已有项目。',
    inputSchema: {
      type: 'object',
      required: ['project_id'],
      additionalProperties: false,
      properties: {
        project_id: { type: 'string' },
        document_id: { type: 'string' },
      },
    },
  },
  {
    name: 'feishu_create_project',
    description: '创建飞书云盘项目目录和多维表格项目记录。',
    inputSchema: {
      type: 'object',
      required: ['name'],
      additionalProperties: false,
      properties: {
        name: { type: 'string' },
        description: { type: 'string' },
        status: { type: 'string' },
      },
    },
  },
  {
    name: 'feishu_create_requirement',
    description:
      '在项目中创建飞书原生文档、写入 Markdown 正文，并登记文档与检索索引。',
    inputSchema: {
      type: 'object',
      required: ['project_id', 'title', 'markdown'],
      additionalProperties: false,
      properties: {
        project_id: { type: 'string' },
        title: { type: 'string' },
        markdown: { type: 'string' },
        category: { type: 'string' },
        status: { type: 'string' },
      },
    },
  },
  {
    name: 'feishu_read_document',
    description:
      '读取飞书文档的标题、修订和 block 树，返回可用于修改的 block id。',
    inputSchema: {
      type: 'object',
      required: ['document_id'],
      additionalProperties: false,
      properties: { document_id: { type: 'string' } },
    },
  },
  {
    name: 'feishu_update_document',
    description:
      '按 block 修改飞书文档。必须传入读取时的修订；不提供整篇覆盖。',
    inputSchema: {
      type: 'object',
      required: ['document_id', 'expected_revision', 'edits'],
      additionalProperties: false,
      properties: {
        document_id: { type: 'string' },
        expected_revision: { type: 'number' },
        edits: {
          type: 'array',
          minItems: 1,
          maxItems: 50,
          items: editSchema,
        },
      },
    },
  },
  {
    name: 'feishu_relayout_document',
    description:
      '把一篇需求文档重排为每个小节「图文穿插」的单栏排版。图片从本机 asset_root 下按 Markdown 相对路径读取。会清空正文后重建。',
    inputSchema: {
      type: 'object',
      required: ['document_id', 'markdown', 'asset_root'],
      additionalProperties: false,
      properties: {
        document_id: { type: 'string' },
        markdown: { type: 'string' },
        asset_root: { type: 'string' },
      },
    },
  },
  {
    name: 'feishu_sync_prototype',
    description:
      '上传单文件 HTML 原型到项目云盘，登记版本；传入 document_id 时在飞书文档中创建或替换可交互 HTML 小组件块。',
    inputSchema: {
      type: 'object',
      required: ['project_id', 'label', 'html'],
      additionalProperties: false,
      properties: {
        project_id: { type: 'string' },
        document_id: { type: 'string' },
        label: { type: 'string' },
        html: { type: 'string' },
        based_on_version_id: { type: 'string' },
      },
    },
  },
  {
    name: 'feishu_insert_capture',
    description:
      '把 PNG/JPEG 截图上传到飞书文档并插入指定 block 之后。base64 可带 data URL 前缀。',
    inputSchema: {
      type: 'object',
      required: ['document_id', 'anchor_block_id', 'base64'],
      additionalProperties: false,
      properties: {
        document_id: { type: 'string' },
        anchor_block_id: { type: 'string' },
        base64: { type: 'string' },
        caption: { type: 'string' },
      },
    },
  },
  {
    name: 'feishu_share_document',
    description:
      '把飞书文档设置为组织内获得链接可读、不可编辑，并验证权限结果。',
    inputSchema: {
      type: 'object',
      required: ['document_id'],
      additionalProperties: false,
      properties: { document_id: { type: 'string' } },
    },
  },
  {
    name: 'feishu_search',
    description:
      '在飞书多维表格的文档段落索引中检索，返回项目、文档、block 和段落依据。',
    inputSchema: {
      type: 'object',
      required: ['query'],
      additionalProperties: false,
      properties: {
        query: { type: 'string' },
        project_id: { type: 'string' },
        limit: { type: 'number' },
      },
    },
  },
  {
    name: 'feishu_bootstrap_workspace',
    description:
      '首次配置时创建多维表格、数据表和云盘根目录。用户令牌只从 FEISHU_WORKBENCH_USER_TOKEN 读取，不接受在对话中传入。',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        base_app_token: { type: 'string' },
        base_name: { type: 'string' },
        root_folder_token: { type: 'string' },
      },
    },
  },
];

function string(value, field) {
  if (typeof value !== 'string' || !value.trim())
    throw new Error(`${field} is required.`);
  return value.trim();
}

function revision(value) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1)
    throw new Error('expected_revision must be a positive integer.');
  return value;
}

function edits(value) {
  if (!Array.isArray(value) || !value.length)
    throw new Error('edits must be a non-empty array.');
  return value.map((raw) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
      throw new Error('Each edit must be an object.');
    const item = raw;
    const operation = string(item.operation, 'operation');
    if (!['replace_text', 'insert_after', 'delete'].includes(operation))
      throw new Error('Unsupported document edit operation.');
    return {
      operation,
      ...(typeof item.blockId === 'string' ? { blockId: item.blockId } : {}),
      ...(typeof item.afterBlockId === 'string'
        ? { afterBlockId: item.afterBlockId }
        : {}),
      ...(typeof item.content === 'string' ? { content: item.content } : {}),
    };
  });
}

async function repositoryRoot() {
  if (process.env.FEISHU_WORKBENCH_PACKAGE_ROOT?.trim())
    return resolve(process.env.FEISHU_WORKBENCH_PACKAGE_ROOT.trim());
  if (process.env.PM_COPILOT_REPOSITORY_ROOT?.trim())
    return resolve(process.env.PM_COPILOT_REPOSITORY_ROOT.trim());
  try {
    const value = JSON.parse(await readFile(pmConfigPath, 'utf8'));
    if (typeof value.repositoryRoot === 'string' && value.repositoryRoot.trim())
      return resolve(value.repositoryRoot);
  } catch {
    // The tool can still initialize and list tools before configuration.
  }
  throw new Error(
    'PM Copilot repository is not configured. Set FEISHU_WORKBENCH_PACKAGE_ROOT or repositoryRoot in ~/.config/pm-copilot/config.json.',
  );
}

async function packageFor() {
  const root = await repositoryRoot();
  const module = await import(
    pathToFileURL(
      join(root, 'packages', 'feishu-workbench', 'dist', 'index.js'),
    ).href
  );
  if (!module.FeishuWorkbench)
    throw new Error(
      'Feishu Workbench package is not built. Run pnpm build:workbench.',
    );
  return module;
}

async function workbench() {
  const module = await packageFor();
  let config;
  try {
    config = await module.loadConfig();
  } catch (error) {
    throw new Error(
      `Feishu Workbench is not configured. Run feishu_bootstrap_workspace or create ${process.env.FEISHU_WORKBENCH_CONFIG_PATH ?? '~/.config/pm-copilot/feishu-workbench.json'}. ${error instanceof Error ? error.message : ''}`.trim(),
    );
  }
  try {
    if (await module.ensureFreshToken(config)) await module.saveConfig(config);
  } catch {
    // 续期失败不阻塞本次调用，继续用现有 token
  }
  return { module, instance: new module.FeishuWorkbench(config), config };
}

async function callTool(name, args) {
  if (name === 'feishu_bootstrap_workspace') {
    const module = await packageFor();
    const token = process.env.FEISHU_WORKBENCH_USER_TOKEN?.trim();
    if (!token)
      throw new Error(
        'FEISHU_WORKBENCH_USER_TOKEN is required to bootstrap the workspace.',
      );
    const config = await module.bootstrapWorkspace({
      userAccessToken: token,
      ...(typeof args.base_app_token === 'string'
        ? { baseAppToken: args.base_app_token }
        : {}),
      ...(typeof args.base_name === 'string'
        ? { baseName: args.base_name }
        : {}),
      ...(typeof args.root_folder_token === 'string'
        ? { rootFolderToken: args.root_folder_token }
        : {}),
    });
    return module.redactedConfig(config);
  }
  const { instance } = await workbench();
  if (name === 'feishu_workspace_overview') return instance.overview();
  if (name === 'feishu_sync_workbench') return instance.syncWorkbench();
  if (name === 'feishu_project_context')
    return instance.projectContext({
      projectId: string(args.project_id, 'project_id'),
      ...(typeof args.document_id === 'string'
        ? { documentId: args.document_id }
        : {}),
    });
  if (name === 'feishu_create_project')
    return instance.createProject({
      name: string(args.name, 'name'),
      ...(typeof args.description === 'string'
        ? { description: args.description }
        : {}),
      ...(typeof args.status === 'string' ? { status: args.status } : {}),
    });
  if (name === 'feishu_create_requirement')
    return instance.createRequirement({
      projectId: string(args.project_id, 'project_id'),
      title: string(args.title, 'title'),
      markdown: string(args.markdown, 'markdown'),
      ...(typeof args.category === 'string' ? { category: args.category } : {}),
      ...(typeof args.status === 'string' ? { status: args.status } : {}),
    });
  if (name === 'feishu_read_document')
    return instance.readDocument(string(args.document_id, 'document_id'));
  if (name === 'feishu_update_document')
    return instance.updateDocument({
      documentId: string(args.document_id, 'document_id'),
      expectedRevision: revision(args.expected_revision),
      edits: edits(args.edits),
    });
  if (name === 'feishu_relayout_document')
    return instance.relayoutDocument({
      documentId: string(args.document_id, 'document_id'),
      markdown: string(args.markdown, 'markdown'),
      assetRoot: string(args.asset_root, 'asset_root'),
    });
  if (name === 'feishu_sync_prototype')
    return instance.syncPrototype({
      projectId: string(args.project_id, 'project_id'),
      ...(typeof args.document_id === 'string'
        ? { documentId: args.document_id }
        : {}),
      label: string(args.label, 'label'),
      html: string(args.html, 'html'),
      ...(typeof args.based_on_version_id === 'string'
        ? { basedOnVersionId: args.based_on_version_id }
        : {}),
    });
  if (name === 'feishu_insert_capture')
    return instance.insertCapture({
      documentId: string(args.document_id, 'document_id'),
      anchorBlockId: string(args.anchor_block_id, 'anchor_block_id'),
      base64: string(args.base64, 'base64'),
      ...(typeof args.caption === 'string' ? { caption: args.caption } : {}),
    });
  if (name === 'feishu_share_document')
    return instance.shareDocument(string(args.document_id, 'document_id'));
  if (name === 'feishu_search')
    return instance.search({
      query: string(args.query, 'query'),
      ...(typeof args.project_id === 'string'
        ? { projectId: args.project_id }
        : {}),
      ...(typeof args.limit === 'number' ? { limit: args.limit } : {}),
    });
  throw new Error(`Unknown tool: ${name}`);
}

async function handle(message) {
  if (message.method === 'notifications/initialized') return undefined;
  if (message.method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id: message.id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'feishu-workbench', version: pluginVersion },
      },
    };
  }
  if (message.method === 'tools/list')
    return { jsonrpc: '2.0', id: message.id, result: { tools } };
  if (message.method !== 'tools/call') return undefined;
  try {
    const payload = await callTool(
      message.params?.name,
      message.params?.arguments ?? {},
    );
    return {
      jsonrpc: '2.0',
      id: message.id,
      result: { content: [{ type: 'text', text: JSON.stringify(payload) }] },
    };
  } catch (caught) {
    const text =
      caught instanceof Error ? caught.message : 'Unexpected MCP failure.';
    return {
      jsonrpc: '2.0',
      id: message.id,
      result: {
        content: [
          { type: 'text', text: JSON.stringify({ ok: false, error: text }) },
        ],
        isError: true,
      },
    };
  }
}

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', async (chunk) => {
  buffer += chunk;
  const lines = buffer.split('\n');
  buffer = lines.pop() ?? '';
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      const response = await handle(JSON.parse(line));
      if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
    } catch {
      process.stdout.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error.' } })}\n`,
      );
    }
  }
});
