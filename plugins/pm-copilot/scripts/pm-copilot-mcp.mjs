import { execFile } from 'node:child_process';
import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const configPath =
  process.env.PM_COPILOT_CONFIG_PATH ??
  join(process.env.HOME ?? '', '.config', 'pm-copilot', 'config.json');

const pluginVersion = JSON.parse(
  await readFile(
    new URL('../.codex-plugin/plugin.json', import.meta.url),
    'utf8',
  ),
).version;

const tools = [
  {
    name: 'configure_pm_copilot',
    description:
      '首次安装时配置产品助理仓库的绝对路径。仅写入当前用户本机配置，不会修改需求内容。',
    inputSchema: {
      type: 'object',
      required: ['repository_root'],
      properties: {
        repository_root: { type: 'string' },
        library_root: {
          type: 'string',
          description: '可选的本机需求库绝对路径。省略时沿用已有配置。',
        },
      },
    },
  },
  {
    name: 'inspect_project_requirements',
    description:
      '读取当前项目在统一需求库中的已有需求、章节和图示路径。开发类补全或正文修改前必须先调用。',
    inputSchema: {
      type: 'object',
      required: ['project_root'],
      properties: {
        project_root: {
          type: 'string',
          description: '当前目标项目的绝对路径。',
        },
      },
    },
  },
  {
    name: 'complete_implemented_requirement',
    description:
      '将已在管理器创建且已贴图的需求补充为基于当前项目代码的正式需求。根据实现复杂度组织最小必要的多级结构。所有已有图示必须被明确归属，工具不会移动或删除图片文件。',
    inputSchema: {
      type: 'object',
      required: ['project_root', 'title', 'sections'],
      properties: {
        project_root: { type: 'string' },
        requirement_id: { type: 'string' },
        target_title: { type: 'string' },
        expected_revision: {
          type: 'string',
          description:
            'inspect返回的revision，冲突时停止并重新读取核对。旧版调用可省略。',
        },
        title: { type: 'string' },
        sections: { $ref: '#/$defs/sections' },
      },
      $defs: {
        sections: {
          type: 'array',
          description:
            '独立展示内容块列表。每个元素对应一个文件级章节和一组图示归属，不是正文中的“一、二、三”主题；同一需求内部的多个主题必须放在同一个元素的 description 中。',
          minItems: 1,
          items: {
            type: 'object',
            required: ['title', 'description', 'image_paths'],
            properties: {
              title: { type: 'string' },
              description: { type: 'string' },
              image_paths: { type: 'array', items: { type: 'string' } },
            },
          },
        },
      },
    },
  },
  {
    name: 'create_text_requirement',
    description:
      '为当前项目创建无图示的正式需求，适用于 Bug 修复或纯文本产品需求。根据需求复杂度组织主题、一级事项和必要的嵌套事项。',
    inputSchema: {
      type: 'object',
      required: ['project_root', 'title', 'sections'],
      properties: {
        project_root: { type: 'string' },
        requirement_id: { type: 'string' },
        title: { type: 'string' },
        sections: { $ref: '#/$defs/sections' },
      },
      $defs: {
        sections: {
          type: 'array',
          description:
            '独立展示内容块列表。每个元素对应一个文件级章节和一组图示归属，不是正文中的“一、二、三”主题；同一需求内部的多个主题必须放在同一个元素的 description 中。',
          minItems: 1,
          items: {
            type: 'object',
            required: ['title', 'description'],
            properties: {
              title: { type: 'string' },
              description: { type: 'string' },
            },
          },
        },
      },
    },
  },
  {
    name: 'update_requirement_content',
    description:
      '更新当前项目中已有需求的标题和正文。根据需求复杂度保留最小必要的多级结构。所有已有图示路径必须在提交的章节中保留且明确归属；不会修改状态、创建时间或图片文件。',
    inputSchema: {
      type: 'object',
      required: ['project_root', 'sections'],
      properties: {
        project_root: { type: 'string' },
        requirement_id: { type: 'string' },
        target_title: { type: 'string' },
        expected_revision: {
          type: 'string',
          description:
            'inspect返回的revision，冲突时停止并重新读取核对。旧版调用可省略。',
        },
        title: { type: 'string' },
        sections: { $ref: '#/$defs/sections' },
      },
      $defs: {
        sections: {
          type: 'array',
          description:
            '独立展示内容块列表。每个元素对应一个文件级章节和一组图示归属，不是正文中的“一、二、三”主题；同一需求内部的多个主题必须放在同一个元素的 description 中。',
          minItems: 1,
          items: {
            type: 'object',
            required: ['title', 'description', 'image_paths'],
            properties: {
              title: { type: 'string' },
              description: { type: 'string' },
              image_paths: { type: 'array', items: { type: 'string' } },
            },
          },
        },
      },
    },
  },
];

function error(message) {
  throw new Error(message);
}

function projectDirectory(value) {
  if (
    typeof value !== 'string' ||
    !value ||
    value === '.' ||
    value === '..' ||
    value === '.manager' ||
    value.includes('\0') ||
    /[\\/]/.test(value)
  ) {
    error('Project origin mapping is invalid.');
  }
  return value;
}

function text(value, field) {
  if (typeof value !== 'string' || !value.trim())
    error(`${field} is required.`);
  return value.trim();
}

function slug(value) {
  const normalized = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return normalized || 'requirement';
}

function requirementId(value) {
  const id = text(value, 'requirement_id');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) {
    error('requirement_id must be kebab-case.');
  }
  return id;
}

async function readConfig() {
  let value;
  try {
    value = JSON.parse(await readFile(configPath, 'utf8'));
  } catch {
    error(
      'PM Copilot repository is not configured. Set repositoryRoot in ~/.config/pm-copilot/config.json.',
    );
  }
  if (
    !value ||
    typeof value.repositoryRoot !== 'string' ||
    !value.repositoryRoot.trim()
  ) {
    error('PM Copilot config must contain repositoryRoot.');
  }
  const repositoryRoot = resolve(value.repositoryRoot);
  try {
    await readFile(
      join(repositoryRoot, 'packages', 'core', 'dist', 'index.js'),
    );
  } catch {
    error(
      'PM Copilot repository is missing packages/core/dist/index.js. Run pnpm build in the configured repository.',
    );
  }
  return repositoryRoot;
}

async function configureRepository(args) {
  const repositoryRoot = resolve(text(args.repository_root, 'repository_root'));
  try {
    await readFile(
      join(repositoryRoot, 'packages', 'core', 'dist', 'index.js'),
    );
  } catch {
    error(
      'PM Copilot repository is missing packages/core/dist/index.js. Run pnpm build in the selected repository first.',
    );
  }
  const library = await libraryFor(repositoryRoot);
  const patch = { repositoryRoot };
  if (args.library_root !== undefined)
    patch.libraryRoot = resolve(text(args.library_root, 'library_root'));
  await library.configureLocalConfig(patch, { configPath });
  return { ok: true, configured: true };
}

async function libraryFor(repositoryRoot) {
  return import(
    pathToFileURL(
      join(repositoryRoot, 'packages', 'library', 'src', 'index.mjs'),
    ).href
  );
}

async function libraryRootFor(repositoryRoot) {
  return (await libraryFor(repositoryRoot)).resolveLibraryRoot(repositoryRoot, {
    configPath,
  });
}

async function coreFor(repositoryRoot) {
  return import(
    pathToFileURL(join(repositoryRoot, 'packages', 'core', 'dist', 'index.js'))
      .href
  );
}

async function projectKey(projectRoot) {
  const root = resolve(text(projectRoot, 'project_root'));
  try {
    const { stdout } = await execute('git', [
      '-C',
      root,
      'config',
      '--get',
      'remote.origin.url',
    ]);
    const remote = stdout
      .trim()
      .replace(/\/$/, '')
      .replace(/\.git$/, '');
    const name = remote.split(/[/:"]/).filter(Boolean).at(-1);
    if (name) return name;
  } catch {
    // A project without an origin is intentionally grouped by its directory name.
  }
  return basename(root);
}

async function requirementRoot(repositoryRoot, key) {
  const libraryRoot = await libraryRootFor(repositoryRoot);
  const managerDirectory = join(libraryRoot, '.manager');
  for (const transaction of ['project-rename.json', 'project-delete.json']) {
    try {
      if ((await stat(join(managerDirectory, transaction))).isFile()) {
        error(
          'Project transaction recovery is pending. Restart the manager first.',
        );
      }
    } catch (caught) {
      if (
        caught instanceof Error &&
        caught.message ===
          'Project transaction recovery is pending. Restart the manager first.'
      ) {
        throw caught;
      }
      if (caught?.code !== 'ENOENT') {
        error('Project transaction recovery cannot be read.');
      }
    }
  }
  const aliasesFile = join(libraryRoot, '.manager', 'project-origins.json');
  let content;
  try {
    content = await readFile(aliasesFile, 'utf8');
  } catch (caught) {
    if (caught?.code === 'ENOENT') return join(libraryRoot, key);
    error('Project origin mapping cannot be read.');
  }
  let origins;
  try {
    const value = JSON.parse(content);
    origins = value?.origins;
  } catch {
    error('Project origin mapping is invalid.');
  }
  if (!origins || typeof origins !== 'object' || Array.isArray(origins)) {
    error('Project origin mapping is invalid.');
  }
  const entries = Object.entries(origins).filter(([directory, origin]) => {
    if (typeof origin !== 'string' || !origin) {
      error('Project origin mapping is invalid.');
    }
    projectDirectory(directory);
    return origin === key;
  });
  if (entries.length > 1) error('Project origin mapping is ambiguous.');
  if (entries.length === 1) {
    const root = join(libraryRoot, projectDirectory(entries[0][0]));
    try {
      if (!(await stat(root)).isDirectory()) {
        error('Mapped project directory is missing.');
      }
    } catch (caught) {
      if (
        caught instanceof Error &&
        caught.message === 'Mapped project directory is missing.'
      ) {
        throw caught;
      }
      error('Mapped project directory is missing.');
    }
    return root;
  }
  return join(libraryRoot, projectDirectory(key));
}

/**
 * The manager names requirement directories, the plugin looks them up by the Git
 * repository name, and `project-origins.json` bridges the two. Directories that
 * contain the key are the usual reason a lookup fails, so name them.
 */
async function similarProjectDirectories(repositoryRoot, key) {
  try {
    return (
      await readdir(await libraryRootFor(repositoryRoot), {
        withFileTypes: true,
      })
    )
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
      .filter((name) => name !== key && name.includes(key));
  } catch {
    return [];
  }
}

function missingProjectDirectory(key, similar) {
  const head = `No requirement directory is mapped to this project: ${key}.`;
  if (similar.length === 1) {
    return `${head} The library has "${similar[0]}"; if that is the same project, record "${key}" as its Git origin in the manager.`;
  }
  if (similar.length > 1) {
    return `${head} Similar directories: ${similar.join(', ')}. Record the Git origin of the right one in the manager.`;
  }
  return `${head} Create the project in the manager first.`;
}

async function loadRequirements(repositoryRoot, key, core, options = {}) {
  const root = await requirementRoot(repositoryRoot, key);
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch (caught) {
    if (caught?.code !== 'ENOENT') {
      error('The project requirement directory cannot be read.');
    }
    const similar = await similarProjectDirectories(repositoryRoot, key);
    // Writing the first requirement legitimately starts a new directory, but a
    // directory that merely contains the key means the project already exists
    // under the manager's name: creating a second one splits the project in two.
    if (options.allowMissingDirectory && similar.length === 0) return [];
    error(missingProjectDirectory(key, similar));
  }
  const requirements = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const filename = join(root, entry.name, 'requirement.md');
    try {
      const content = await readFile(filename, 'utf8');
      const document = core.parseRequirementMarkdown(content);
      if (document.id !== entry.name) continue;
      requirements.push({
        directory: join(root, entry.name),
        document,
        filename,
        content,
      });
    } catch {
      // A malformed document is not a valid write target.
    }
  }
  return requirements;
}

function selectRequirement(requirements, args) {
  const id =
    typeof args.requirement_id === 'string' ? args.requirement_id.trim() : '';
  const targetTitle =
    typeof args.target_title === 'string' ? args.target_title.trim() : '';
  if (!id && !targetTitle) error('requirement_id or target_title is required.');
  const matches = requirements.filter(({ document }) =>
    id ? document.id === id : document.title === targetTitle,
  );
  if (!matches.length) error('No matching requirement was found.');
  if (matches.length > 1)
    error('Requirement target is ambiguous. Use requirement_id.');
  return matches[0];
}

function contentSections(
  core,
  input,
  existingImages,
  requireImageMapping,
  allowImages,
  validateDescriptions = true,
) {
  if (!Array.isArray(input) || !input.length)
    error('sections must not be empty.');
  const sections = input.map((section, index) => {
    if (!section || typeof section !== 'object')
      error(`sections[${index}] is invalid.`);
    const title = typeof section.title === 'string' ? section.title.trim() : '';
    if (typeof section.description !== 'string')
      error(`sections[${index}].description must be a string.`);
    const description = validateDescriptions
      ? text(section.description, `sections[${index}].description`)
      : section.description.trim();
    const paths = section.image_paths ?? [];
    if (
      !Array.isArray(paths) ||
      paths.some((path) => typeof path !== 'string')
    ) {
      error(`sections[${index}].image_paths is invalid.`);
    }
    return {
      title,
      description,
      images: paths.map((path) => ({ path: path.trim() })),
    };
  });
  const mapped = sections.map((section) => ({
    ...section,
    images: section.images.map((image) => ({
      path: image.path,
      alt:
        existingImages.find((existing) => existing.path === image.path)?.alt ??
        (image.path
          .split('/')
          .at(-1)
          ?.replace(/\.[^.]+$/, '') ||
          '需求图示'),
    })),
  }));
  core.validateRequirementSections(
    validateDescriptions
      ? mapped
      : mapped.map((section) => ({ ...section, description: '' })),
    {
      allowImages,
      ...(requireImageMapping
        ? { expectedImagePaths: existingImages.map((image) => image.path) }
        : {}),
    },
  );
  return mapped;
}

function responseDocument(projectKey, document) {
  return {
    id: document.id,
    project_key: projectKey,
    status: document.status,
    title: document.title,
  };
}

async function inspect(args) {
  const repositoryRoot = await readConfig();
  const core = await coreFor(repositoryRoot);
  const key = await projectKey(args.project_root);
  const requirements = await loadRequirements(repositoryRoot, key, core);
  const library = await libraryFor(repositoryRoot);
  return {
    ok: true,
    project_key: key,
    requirements: requirements.map(({ document, content }) => ({
      revision: library.contentRevision(content),
      id: document.id,
      title: document.title,
      status: document.status,
      sections: document.sections.map((section) => ({
        title: section.title,
        description: section.description,
        image_paths: section.images.map((image) => image.path),
      })),
    })),
  };
}

function assertUniqueTitle(requirements, title, target) {
  if (
    requirements.some(
      (candidate) => candidate !== target && candidate.document.title === title,
    )
  ) {
    error('A requirement with this title already exists.');
  }
}

async function completeImplemented(args, repositoryRoot) {
  const library = await libraryFor(repositoryRoot);
  const core = await coreFor(repositoryRoot);
  const key = await projectKey(args.project_root);
  const requirements = await loadRequirements(repositoryRoot, key, core);
  const target = selectRequirement(requirements, args);
  library.assertRevision(target.content, args.expected_revision);
  const images = target.document.sections.flatMap((section) => section.images);
  if (!images.length)
    error(
      'The selected requirement has no images. Create the requirement and add visuals in the manager first.',
    );
  const title = text(args.title, 'title');
  assertUniqueTitle(requirements, title, target);
  // The timeline belongs to creation: a content update never rewrites it.
  const document = {
    ...target.document,
    title,
    status: 'defined',
    sections: contentSections(core, args.sections, images, true, true),
  };
  await library.writeAtomic(
    target.filename,
    core.updateRequirementMarkdown(target.content, document),
  );
  return { ok: true, requirement: responseDocument(key, document) };
}

async function createText(args, repositoryRoot) {
  const library = await libraryFor(repositoryRoot);
  const core = await coreFor(repositoryRoot);
  const key = await projectKey(args.project_root);
  const requirements = await loadRequirements(repositoryRoot, key, core, {
    allowMissingDirectory: true,
  });
  const title = text(args.title, 'title');
  if (requirements.some(({ document }) => document.title === title))
    error('A requirement with this title already exists.');
  const id = args.requirement_id
    ? requirementId(args.requirement_id)
    : `${slug(title)}-${Date.now().toString(36)}`;
  if (requirements.some(({ document }) => document.id === id))
    error('A requirement with this id already exists.');
  const root = await requirementRoot(repositoryRoot, key);
  try {
    await stat(join(root, id));
    error('A requirement directory with this id already exists.');
  } catch (caught) {
    if (
      caught instanceof Error &&
      caught.message === 'A requirement directory with this id already exists.'
    ) {
      throw caught;
    }
    if (caught?.code !== 'ENOENT') {
      error('Requirement directory cannot be checked.');
    }
  }
  const timestamp = new Date().toISOString();
  const document = {
    id,
    title,
    status: 'defined',
    createdAt: timestamp,
    updatedAt: timestamp,
    updatedAtTimestamp: Date.parse(timestamp),
    sections: contentSections(core, args.sections, [], false, false),
  };
  await library.writeAtomic(
    join(root, id, 'requirement.md'),
    core.createRequirementMarkdown(document),
  );
  return { ok: true, requirement: responseDocument(key, document) };
}

async function updateContent(args, repositoryRoot) {
  const library = await libraryFor(repositoryRoot);
  const core = await coreFor(repositoryRoot);
  const key = await projectKey(args.project_root);
  const requirements = await loadRequirements(repositoryRoot, key, core);
  const target = selectRequirement(requirements, args);
  library.assertRevision(target.content, args.expected_revision);
  const title =
    typeof args.title === 'string' && args.title.trim()
      ? args.title.trim()
      : target.document.title;
  assertUniqueTitle(requirements, title, target);
  // The timeline belongs to creation: a content update never rewrites it.
  const document = {
    ...target.document,
    title,
    sections: contentSections(
      core,
      args.sections,
      target.document.sections.flatMap((section) => section.images),
      true,
      true,
      false,
    ),
  };
  await library.writeAtomic(
    target.filename,
    core.updateRequirementMarkdown(target.content, document),
  );
  return { ok: true, requirement: responseDocument(key, document) };
}

async function callTool(name, args) {
  if (name === 'configure_pm_copilot') return configureRepository(args);
  if (name === 'inspect_project_requirements') return inspect(args);
  const writes = {
    complete_implemented_requirement: completeImplemented,
    create_text_requirement: createText,
    update_requirement_content: updateContent,
  };
  if (writes[name]) {
    const repositoryRoot = await readConfig();
    const library = await libraryFor(repositoryRoot);
    const root = await library.resolveLibraryRoot(repositoryRoot, {
      configPath,
    });
    return library.withLibraryLock(root, () =>
      writes[name](args, repositoryRoot),
    );
  }
  error('Unknown tool.');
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
        serverInfo: { name: 'pm-copilot', version: pluginVersion },
      },
    };
  }
  if (message.method === 'tools/list') {
    return { jsonrpc: '2.0', id: message.id, result: { tools } };
  }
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
    const messageText =
      caught instanceof Error ? caught.message : 'Unexpected MCP failure.';
    return {
      jsonrpc: '2.0',
      id: message.id,
      result: {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ ok: false, error: messageText }),
          },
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
