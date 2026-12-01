import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import {
  mkdir,
  open,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createRequirementMarkdown,
  parseRequirementMarkdown,
  type RequirementDocument,
  type RequirementImage,
  type RequirementSection,
  type RequirementStatus,
  requirementStatuses,
  updateRequirementMarkdown,
} from '@pm-copilot/core';

import {
  assertRevision,
  configureLocalConfig,
  contentRevision,
  RevisionConflictError,
  readLocalConfig,
  resolveLibraryRoot,
  withLibraryLock,
} from '../../../packages/library/src/index.mjs';
import { readImageDimensions } from './image-dimensions.js';

type LoadedRequirement = Readonly<{
  assetDirectory: string;
  assetKey: string;
  revision: string;
  observedVersion: number;
  document: RequirementDocument;
}>;
type ProjectRequirements = Readonly<{
  projectName: string;
  requirements: readonly LoadedRequirement[];
}>;
type CommittedRequirement = Readonly<{
  version: number;
  requirement?: Pick<LoadedRequirement, 'assetKey' | 'revision' | 'document'>;
}>;

const managerPort = 57391;
const requirementReceiptMediaType =
  'application/vnd.pm-copilot.requirement-receipt+json';
const port =
  process.env.NODE_ENV === 'test'
    ? Number.parseInt(process.env.PM_COPILOT_PORT ?? String(managerPort), 10)
    : managerPort;
const host = process.env.PM_COPILOT_HOST ?? '0.0.0.0';
const workspaceRoot = resolve(
  fileURLToPath(new URL('../../..', import.meta.url)),
);
const libraryRoot = await resolveLibraryRoot(workspaceRoot);
const localConfig = await readLocalConfig();
const editorPasscode =
  typeof localConfig.editorPasscode === 'string' && localConfig.editorPasscode
    ? localConfig.editorPasscode
    : randomBytes(18).toString('base64url');
if (localConfig.editorPasscode !== editorPasscode) {
  await configureLocalConfig({ editorPasscode });
}
const passcodeDigest = createHash('sha256')
  .update(editorPasscode)
  .digest('hex');
const unlockFailures = new Map<string, { count: number; expiresAt: number }>();
const staticRoot = join(workspaceRoot, 'apps/manager-web/dist');
const contentTypes: Readonly<Record<string, string>> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.svg+xml': 'image/svg+xml',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.apng': 'image/apng',
};
let snapshotVersion = Date.now() * 1000;
let indexVersion = snapshotVersion;
let projects: readonly ProjectRequirements[] = [];
let assets = new Map<string, string>();
let targets = new Map<string, string>();

function nextIndexVersion(): number {
  // Preserve the existing boot-time ordering on ordinary server restarts
  // without allowing a long-running process to outrun the wall clock.
  indexVersion = Math.max(indexVersion + 1, Date.now() * 1000);
  return indexVersion;
}
const editorSessions = new Set<string>();
const editorSessionsFilename = join(
  libraryRoot,
  '.manager',
  'editor-sessions.json',
);
const projectOriginsFilename = join(
  libraryRoot,
  '.manager',
  'project-origins.json',
);
const projectRenameFilename = join(
  libraryRoot,
  '.manager',
  'project-rename.json',
);
const projectDeleteFilename = join(
  libraryRoot,
  '.manager',
  'project-delete.json',
);
const projectOrigins = new Map<string, string>();
let projectOriginsError: string | undefined;

function inside(parent: string, target: string): boolean {
  const path = relative(parent, target);
  return path !== '' && !path.startsWith('..') && !path.includes('/../');
}
function slug(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'requirement'
  );
}
function assetKey(projectKey: string, id: string): string {
  return `${projectKey}:${id}`;
}
function now(): string {
  return new Date().toISOString();
}
function isStatus(value: unknown): value is RequirementStatus {
  return (
    typeof value === 'string' &&
    requirementStatuses.some((item) => item.id === value)
  );
}
function readCookie(
  request: import('node:http').IncomingMessage,
  name: string,
): string | undefined {
  const value = request.headers.cookie
    ?.split(';')
    .map((item) => item.trim().split('='))
    .find(([key]) => key === name)?.[1];
  if (!value) return undefined;
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
}
function canEdit(request: import('node:http').IncomingMessage): boolean {
  const session = readCookie(request, 'requirement_manager_editor');
  return Boolean(session && editorSessions.has(session));
}
function safeFilename(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const filename = value.trim();
  return filename && filename === filename.split(/[\\/]/).at(-1)
    ? filename
    : undefined;
}
function requirementDirectory(projectKey: string, id: string): string {
  return join(libraryRoot, projectKey, id);
}
function projectExists(projectName: string): boolean {
  return projects.some((project) => project.projectName === projectName);
}
function safeProjectName(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const projectName = value.trim();
  if (
    !projectName ||
    projectName === '.' ||
    projectName === '..' ||
    projectName === '.manager' ||
    projectName.includes('\0') ||
    /[\\/]/.test(projectName)
  ) {
    return undefined;
  }
  return projectName;
}
function json(
  response: import('node:http').ServerResponse,
  value: unknown,
  statusCode = 200,
  contentType = 'application/json',
): void {
  response.writeHead(statusCode, {
    'Cache-Control': 'no-store',
    'Content-Type': `${contentType}; charset=utf-8`,
  });
  response.end(JSON.stringify(value));
}

async function writeAtomic(filename: string, content: string): Promise<void> {
  await mkdir(resolve(filename, '..'), { recursive: true });
  // Two writes to the same file in the same millisecond would otherwise share a
  // temporary name, and the first rename would make the second one fail.
  const temporary = `${filename}.${process.pid}-${randomBytes(6).toString('hex')}.tmp`;
  const file = await open(temporary, 'wx');
  try {
    try {
      await file.writeFile(content, 'utf8');
    } finally {
      await file.close();
    }
    await rename(temporary, filename);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}
async function loadEditorSessions(): Promise<void> {
  try {
    const value: unknown = JSON.parse(
      await readFile(editorSessionsFilename, 'utf8'),
    );
    if (
      !value ||
      typeof value !== 'object' ||
      !('sessions' in value) ||
      !('passcodeDigest' in value) ||
      value.passcodeDigest !== passcodeDigest
    )
      return;
    const sessions = (value as { sessions?: unknown }).sessions;
    if (!Array.isArray(sessions)) return;
    for (const session of sessions) {
      if (typeof session === 'string' && /^[a-f0-9]{48}$/.test(session))
        editorSessions.add(session);
    }
  } catch {
    /* A missing local editor-session store means every browser starts read-only. */
  }
}
let editorSessionWrite: Promise<void> = Promise.resolve();

function persistEditorSession(session: string): Promise<void> {
  const write = editorSessionWrite.then(async () => {
    const sessions = [...editorSessions, session];
    await writeAtomic(
      editorSessionsFilename,
      `${JSON.stringify({ passcodeDigest, sessions }, null, 2)}\n`,
    );
    editorSessions.add(session);
  });
  editorSessionWrite = write.catch(() => {});
  return write;
}
async function loadProjectOrigins(): Promise<void> {
  projectOriginsError = undefined;
  let content: string;
  try {
    content = await readFile(projectOriginsFilename, 'utf8');
  } catch (caught) {
    if ((caught as { code?: string }).code === 'ENOENT') {
      projectOrigins.clear();
      return;
    }
    projectOriginsError = 'Project origin mapping cannot be read.';
    return;
  }
  try {
    const value: unknown = JSON.parse(content);
    if (!value || typeof value !== 'object' || !('origins' in value)) {
      throw new Error('Invalid mapping.');
    }
    const origins = (value as { origins?: unknown }).origins;
    if (!origins || typeof origins !== 'object' || Array.isArray(origins)) {
      throw new Error('Invalid mapping.');
    }
    const nextOrigins = new Map<string, string>();
    for (const [directory, origin] of Object.entries(origins)) {
      if (
        !safeProjectName(directory) ||
        typeof origin !== 'string' ||
        !origin
      ) {
        throw new Error('Invalid mapping.');
      }
      nextOrigins.set(directory, origin);
    }
    projectOrigins.clear();
    for (const [directory, origin] of nextOrigins)
      projectOrigins.set(directory, origin);
  } catch {
    projectOriginsError = 'Project origin mapping is invalid.';
  }
}
async function persistProjectOrigins(origins = projectOrigins): Promise<void> {
  await writeAtomic(
    projectOriginsFilename,
    `${JSON.stringify({ origins: Object.fromEntries(origins) }, null, 2)}\n`,
  );
  if (origins !== projectOrigins) {
    projectOrigins.clear();
    for (const [directory, origin] of origins)
      projectOrigins.set(directory, origin);
  }
}
async function withProjectMaintenance(
  operation: () => Promise<void>,
): Promise<void> {
  await withLibraryLock(libraryRoot, async () => {
    await loadProjectOrigins();
    await ensureProjectMaintenanceAvailable();
    await operation();
  });
}
async function projectDirectoryExists(name: string): Promise<boolean> {
  try {
    return (await stat(join(libraryRoot, name))).isDirectory();
  } catch {
    return false;
  }
}
async function ensureProjectMaintenanceAvailable(): Promise<void> {
  if (projectOriginsError) throw new Error(projectOriginsError);
  for (const filename of [projectRenameFilename, projectDeleteFilename]) {
    try {
      if ((await stat(filename)).isFile()) {
        throw new Error(
          'Project transaction recovery is pending. Restart the manager.',
        );
      }
    } catch (caught) {
      if ((caught as { code?: string }).code !== 'ENOENT') throw caught;
    }
  }
}
async function recoverProjectRename(): Promise<void> {
  let content: string;
  try {
    content = await readFile(projectRenameFilename, 'utf8');
  } catch (caught) {
    if ((caught as { code?: string }).code === 'ENOENT') return;
    projectOriginsError = 'Project rename recovery cannot be read.';
    return;
  }
  try {
    const value: unknown = JSON.parse(content);
    if (!value || typeof value !== 'object') throw new Error('Invalid rename.');
    const { from, origins, to } = value as Record<string, unknown>;
    const sourceName = safeProjectName(from);
    const targetName = safeProjectName(to);
    if (
      !sourceName ||
      !targetName ||
      !origins ||
      typeof origins !== 'object' ||
      Array.isArray(origins)
    ) {
      throw new Error('Invalid rename.');
    }
    for (const [directory, origin] of Object.entries(origins)) {
      if (
        !safeProjectName(directory) ||
        typeof origin !== 'string' ||
        !origin
      ) {
        throw new Error('Invalid rename.');
      }
    }
    const sourceExists = await projectDirectoryExists(sourceName);
    const targetExists = await projectDirectoryExists(targetName);
    if (sourceExists === targetExists) throw new Error('Ambiguous rename.');
    if (targetExists) {
      await writeAtomic(
        projectOriginsFilename,
        `${JSON.stringify({ origins }, null, 2)}\n`,
      );
    }
    await rm(projectRenameFilename, { force: true });
  } catch {
    projectOriginsError = 'Project rename recovery is invalid.';
  }
}
async function recoverProjectDelete(): Promise<void> {
  let content: string;
  try {
    content = await readFile(projectDeleteFilename, 'utf8');
  } catch (caught) {
    if ((caught as { code?: string }).code === 'ENOENT') return;
    projectOriginsError = 'Project delete recovery cannot be read.';
    return;
  }
  try {
    const value: unknown = JSON.parse(content);
    if (!value || typeof value !== 'object') throw new Error('Invalid delete.');
    const { origins, projectName } = value as Record<string, unknown>;
    const directory = safeProjectName(projectName);
    if (
      !directory ||
      !origins ||
      typeof origins !== 'object' ||
      Array.isArray(origins)
    ) {
      throw new Error('Invalid delete.');
    }
    for (const [name, origin] of Object.entries(origins)) {
      if (!safeProjectName(name) || typeof origin !== 'string' || !origin) {
        throw new Error('Invalid delete.');
      }
    }
    if (!(await projectDirectoryExists(directory))) {
      await writeAtomic(
        projectOriginsFilename,
        `${JSON.stringify({ origins }, null, 2)}\n`,
      );
    }
    await rm(projectDeleteFilename, { force: true });
  } catch {
    projectOriginsError = 'Project delete recovery is invalid.';
  }
}
async function renameProjectDirectory(
  projectName: string,
  nextProjectName: string,
): Promise<void> {
  const origin = projectOrigins.get(projectName) ?? projectName;
  const nextOrigins = new Map(projectOrigins);
  nextOrigins.delete(projectName);
  nextOrigins.set(nextProjectName, origin);
  await writeAtomic(
    projectRenameFilename,
    `${JSON.stringify(
      {
        from: projectName,
        origins: Object.fromEntries(nextOrigins),
        to: nextProjectName,
      },
      null,
      2,
    )}\n`,
  );
  try {
    await rename(
      join(libraryRoot, projectName),
      join(libraryRoot, nextProjectName),
    );
  } catch (caught) {
    // Keep the recovery record if the directory state is ambiguous.
    if (
      (await projectDirectoryExists(projectName)) &&
      !(await projectDirectoryExists(nextProjectName))
    ) {
      await rm(projectRenameFilename, { force: true });
    }
    throw caught;
  }
  try {
    await persistProjectOrigins(nextOrigins);
  } catch (caught) {
    await rename(
      join(libraryRoot, nextProjectName),
      join(libraryRoot, projectName),
    );
    await rm(projectRenameFilename, { force: true });
    throw caught;
  }
  await rm(projectRenameFilename, { force: true });
}
async function deleteProjectDirectory(projectName: string): Promise<void> {
  const nextOrigins = new Map(projectOrigins);
  nextOrigins.delete(projectName);
  await writeAtomic(
    projectDeleteFilename,
    `${JSON.stringify(
      {
        origins: Object.fromEntries(nextOrigins),
        projectName,
      },
      null,
      2,
    )}\n`,
  );
  await rm(join(libraryRoot, projectName), { force: true, recursive: true });
  await persistProjectOrigins(nextOrigins);
  await rm(projectDeleteFilename, { force: true });
}
async function readBody(
  request: import('node:http').IncomingMessage,
  limit = 2_000_000,
): Promise<Record<string, unknown>> {
  let body = '';
  let tooLarge = false;
  request.setEncoding('utf8');
  for await (const chunk of request) {
    if (!tooLarge) {
      body += chunk;
      if (body.length > limit) {
        body = '';
        tooLarge = true;
      }
    }
  }
  if (tooLarge) throw new PayloadTooLargeError();
  const result: unknown = JSON.parse(body);
  if (!result || typeof result !== 'object' || Array.isArray(result))
    throw new Error('Invalid request.');
  return result as Record<string, unknown>;
}

class PayloadTooLargeError extends Error {}

let indexRefresh: Promise<void> = Promise.resolve();

/**
 * Rebuild the index from disk. Scans are serialized and the finished index is
 * swapped in one step, so a concurrent reader never sees a half-built index and
 * the newest scan always wins.
 */
function refreshIndex(): Promise<void> {
  indexRefresh = indexRefresh.then(scanLibrary, scanLibrary);
  return indexRefresh;
}

async function scanLibrary(): Promise<void> {
  // A write can finish while files are being scanned. In that case its receipt
  // is newer than this scan even if the scan is published last.
  const version = nextIndexVersion();
  const nextProjects: ProjectRequirements[] = [];
  const nextAssets = new Map<string, string>();
  const nextTargets = new Map<string, string>();
  let projectEntries: readonly import('node:fs').Dirent[] = [];
  try {
    projectEntries = await readdir(libraryRoot, {
      withFileTypes: true,
    });
  } catch (caught) {
    if ((caught as { code?: string }).code !== 'ENOENT') throw caught;
    projects = nextProjects;
    assets = nextAssets;
    targets = nextTargets;
    snapshotVersion = version;
    return;
  }
  for (const project of projectEntries.filter(
    (entry) => entry.isDirectory() && !entry.name.startsWith('.'),
  )) {
    const records: LoadedRequirement[] = [];
    try {
      const entries = await readdir(join(libraryRoot, project.name), {
        withFileTypes: true,
      });
      for (const entry of entries.filter((item) => item.isDirectory())) {
        const directory = requirementDirectory(project.name, entry.name);
        try {
          // Comparisons with commits must use when this particular read
          // started, not when an unrelated later record finished scanning.
          const observedVersion = indexVersion;
          const markdown = await readFile(
            join(directory, 'requirement.md'),
            'utf8',
          );
          const parsedDocument = parseRequirementMarkdown(markdown);
          if (
            parsedDocument.id !== entry.name ||
            records.some(({ document }) => document.id === parsedDocument.id)
          ) {
            continue;
          }
          const document = await projectRequirement(directory, parsedDocument);
          const key = assetKey(project.name, document.id);
          records.push({
            assetDirectory: directory,
            assetKey: key,
            revision: contentRevision(markdown),
            observedVersion,
            document,
          });
          nextAssets.set(key, directory);
          nextTargets.set(key, join(directory, 'requirement.md'));
        } catch {
          /* ignore one malformed record */
        }
      }
    } catch {
      /* empty project */
    }
    nextProjects.push({
      projectName: project.name,
      requirements: records.sort(
        (a, b) => b.document.updatedAtTimestamp - a.document.updatedAtTimestamp,
      ),
    });
  }
  projects = nextProjects.sort(
    (a, b) =>
      (b.requirements[0]?.document.updatedAtTimestamp ?? 0) -
      (a.requirements[0]?.document.updatedAtTimestamp ?? 0),
  );
  assets = nextAssets;
  targets = nextTargets;
  snapshotVersion = version;
}

async function projectRequirement(
  directory: string,
  document: RequirementDocument,
): Promise<RequirementDocument> {
  return {
    ...document,
    sections: await Promise.all(
      document.sections.map(async (section) => ({
        ...section,
        images: await filterExistingImages(directory, section.images),
      })),
    ),
  };
}

async function filterExistingImages(
  directory: string,
  images: readonly RequirementImage[],
): Promise<readonly RequirementImage[]> {
  const available = await Promise.all(
    images.map(async (image) => {
      const target = resolve(directory, image.path);
      if (!inside(directory, target)) return undefined;
      try {
        const info = await stat(target);
        if (!info.isFile()) return undefined;
        const size = await readImageDimensions(directory, target, info);
        return size ? { ...image, ...size } : image;
      } catch {
        return undefined;
      }
    }),
  );
  return available.filter(
    (image): image is RequirementImage => image !== undefined,
  );
}

/**
 * Ranges no colleague can reach: link-local, and the RFC 2544 block a VPN
 * client hands to its own tunnel, which would otherwise outrank the real
 * interface by sorting first.
 */
function isShareableAddress(address: string): boolean {
  const [first = 0, second = 0] = address.split('.').map(Number);
  if (first === 169 && second === 254) return false;
  if (first === 198 && (second === 18 || second === 19)) return false;
  return true;
}

/** Ordinary LAN ranges first, so a tunnel address is only a fallback. */
function networkRank(address: string): number {
  const [first = 0, second = 0] = address.split('.').map(Number);
  if (first === 192 && second === 168) return 0;
  if (first === 10) return 1;
  if (first === 172 && second >= 16 && second <= 31) return 2;
  return 3;
}

/**
 * Origins the manager is reachable on from another machine on the network.
 *
 * A requirement link has to survive being pasted to a colleague, and the page
 * cannot discover the host's LAN address by itself: browsing over
 * `127.0.0.1` would produce links that only work on this machine.
 */
function lanOrigins(): readonly string[] {
  const origins: string[] = [];
  for (const addresses of Object.values(networkInterfaces())) {
    for (const address of addresses ?? []) {
      if (
        address.family === 'IPv4' &&
        !address.internal &&
        isShareableAddress(address.address)
      ) {
        origins.push(`http://${address.address}:${port}`);
      }
    }
  }
  return origins.sort(
    (left, right) =>
      networkRank(left) - networkRank(right) || left.localeCompare(right),
  );
}

function indexPayload(request: import('node:http').IncomingMessage): object {
  return {
    canEdit: canEdit(request),
    snapshotVersion,
    lanOrigins: lanOrigins(),
    // The manager shows and edits the Git origin mapping the plugin looks up.
    origins: canEdit(request) ? Object.fromEntries(projectOrigins) : {},
    projects: projects.map((project) => ({
      projectName: project.projectName,
      requirements: project.requirements.map(
        ({ assetKey: key, revision, observedVersion, document }) => ({
          assetKey: key,
          revision,
          observedVersion,
          document,
        }),
      ),
    })),
  };
}
/**
 * Requirements are ordered and dated by creation, so no manager write touches
 * the timeline: status, title, body and figures all leave `updatedAt` alone.
 */
async function updateRequirement(
  key: string,
  mutate: (
    document: RequirementDocument,
    filename: string,
  ) => RequirementDocument | Promise<RequirementDocument>,
  revision?: unknown,
  afterCommit?: (
    document: RequirementDocument,
    filename: string,
  ) => Promise<void>,
  prepareReceipt = false,
): Promise<CommittedRequirement> {
  let committed: CommittedRequirement | undefined;
  try {
    return await withLibraryLock(libraryRoot, async () => {
      const filename = targets.get(key);
      if (!filename) throw new Error('Requirement not found.');
      const markdown = await readFile(filename, 'utf8');
      if (revision !== undefined && typeof revision !== 'string') {
        throw new Error('Invalid requirement revision.');
      }
      assertRevision(markdown, revision);
      const current = parseRequirementMarkdown(markdown);
      const next = await mutate(current, filename);
      const updated = updateRequirementMarkdown(markdown, next);
      const requirement = prepareReceipt
        ? {
            assetKey: key,
            revision: contentRevision(updated),
            document: await projectRequirement(
              resolve(filename, '..'),
              parseRequirementMarkdown(updated),
            ),
          }
        : undefined;
      await writeAtomic(filename, updated);
      const receipt: CommittedRequirement = {
        version: nextIndexVersion(),
        ...(requirement ? { requirement } : {}),
      };
      committed = receipt;
      if (afterCommit) {
        try {
          await afterCommit(next, filename);
        } catch {
          // The reference is committed. A leftover file must not turn a completed
          // save into a reported failure or invite retrying a stale document.
        }
      }
      return receipt;
    });
  } catch (error) {
    // Lock cleanup is after the atomic replacement. It cannot unwrite it.
    if (committed) return committed;
    throw error;
  }
}

function writeFailure(
  response: import('node:http').ServerResponse,
  caught: unknown,
  message: string,
): void {
  if (caught instanceof PayloadTooLargeError) {
    json(response, { error: 'Payload too large.' }, 413);
    return;
  }
  if (caught instanceof RevisionConflictError) {
    json(response, { error: caught.message }, 409);
    return;
  }
  json(response, { error: message }, 400);
}

/**
 * In-manager body editing: replace every section description by index.
 * Section titles and image ownership stay untouched.
 */
function withEditedSectionDescriptions(
  current: RequirementDocument,
  raw: unknown,
): readonly RequirementSection[] {
  if (!Array.isArray(raw) || raw.length !== current.sections.length) {
    throw new Error('Invalid sections payload.');
  }
  return current.sections.map((section, index) => {
    const candidate: unknown = raw[index];
    if (
      typeof candidate !== 'object' ||
      candidate === null ||
      typeof (candidate as { description?: unknown }).description !== 'string'
    ) {
      throw new Error('Invalid sections payload.');
    }
    return {
      ...section,
      description: (candidate as { description: string }).description.trim(),
    };
  });
}

async function sendFile(
  response: import('node:http').ServerResponse,
  filename: string,
  isRequirementAsset = false,
): Promise<void> {
  try {
    const content = await readFile(filename);
    response.writeHead(200, {
      'Cache-Control': 'no-store',
      'Content-Type':
        contentTypes[extname(filename).toLowerCase()] ??
        'application/octet-stream',
      ...(isRequirementAsset
        ? {
            'Content-Security-Policy':
              "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:",
            'X-Content-Type-Options': 'nosniff',
          }
        : {}),
    });
    response.end(content);
  } catch {
    response.writeHead(404).end();
  }
}

await withLibraryLock(libraryRoot, async () => {
  await recoverProjectRename();
  await recoverProjectDelete();
  await loadProjectOrigins();
});
await refreshIndex();
await loadEditorSessions();
async function handleRequest(
  request: import('node:http').IncomingMessage,
  response: import('node:http').ServerResponse,
): Promise<void> {
  const url = new URL(
    request.url ?? '/',
    `http://${request.headers.host ?? 'localhost'}`,
  );
  // The plugin MCP writes requirement files straight to disk, so a cached index
  // would hide them until someone pressed the manager's refresh button.
  if (
    (url.pathname === '/api/index' && request.method === 'GET') ||
    (url.pathname === '/api/refresh' && request.method === 'POST')
  ) {
    try {
      await refreshIndex();
      return void json(response, indexPayload(request));
    } catch {
      return void json(
        response,
        { error: 'Requirement library cannot be read.' },
        503,
      );
    }
  }
  if (url.pathname === '/api/edit-session' && request.method === 'POST') {
    let body: Record<string, unknown>;
    try {
      body = await readBody(request);
    } catch (error) {
      return void json(
        response,
        { error: 'Invalid unlock request.' },
        error instanceof PayloadTooLargeError ? 413 : 400,
      );
    }
    const address = request.socket.remoteAddress ?? 'unknown';
    const timestamp = Date.now();
    for (const [key, failure] of unlockFailures) {
      if (failure.expiresAt <= timestamp) unlockFailures.delete(key);
    }
    const failure = unlockFailures.get(address);
    if (failure && failure.count >= 5) {
      response.setHeader(
        'Retry-After',
        String(Math.ceil((failure.expiresAt - timestamp) / 1000)),
      );
      return void json(
        response,
        { error: 'Too many unlock attempts. Try again later.' },
        429,
      );
    }
    const supplied = createHash('sha256')
      .update(typeof body.passcode === 'string' ? body.passcode : '')
      .digest();
    if (!timingSafeEqual(supplied, Buffer.from(passcodeDigest, 'hex'))) {
      unlockFailures.set(address, {
        count: (failure?.count ?? 0) + 1,
        expiresAt: failure?.expiresAt ?? timestamp + 60_000,
      });
      return void json(response, { error: 'Invalid passcode.' }, 401);
    }
    unlockFailures.delete(address);
    const session = randomBytes(24).toString('hex');
    try {
      await persistEditorSession(session);
    } catch (error) {
      console.error('Unable to save editor session:', error);
      return void json(
        response,
        { error: 'Unable to save editor session.' },
        503,
      );
    }
    response.writeHead(204, {
      'Cache-Control': 'no-store',
      'Set-Cookie': `requirement_manager_editor=${session}; HttpOnly; SameSite=Strict; Path=/; Max-Age=315360000`,
    });
    response.end();
    return;
  }
  if (url.pathname === '/api/projects' && request.method === 'POST') {
    if (!canEdit(request))
      return void json(response, { error: 'Local-only write.' }, 403);
    try {
      const body = await readBody(request);
      const projectName = safeProjectName(body.projectName);
      const requestedOrigin =
        body.origin === undefined ? undefined : safeProjectName(body.origin);
      if (!projectName || (body.origin !== undefined && !requestedOrigin)) {
        throw new Error('Invalid project.');
      }
      await withProjectMaintenance(async () => {
        if (await projectDirectoryExists(projectName))
          throw new Error('Project already exists.');
        const nextOrigins = new Map(projectOrigins);
        if (requestedOrigin && requestedOrigin !== projectName)
          nextOrigins.set(projectName, requestedOrigin);
        await mkdir(join(libraryRoot, projectName));
        try {
          await persistProjectOrigins(nextOrigins);
        } catch (caught) {
          await rm(join(libraryRoot, projectName), {
            recursive: true,
            force: true,
          });
          throw caught;
        }
      });
      await refreshIndex();
      return void json(response, indexPayload(request), 201);
    } catch {
      return void json(response, { error: 'Project creation failed.' }, 400);
    }
  }
  if (
    url.pathname.startsWith('/api/projects/') &&
    url.pathname.endsWith('/origin') &&
    request.method === 'PUT'
  ) {
    if (!canEdit(request))
      return void json(response, { error: 'Local-only write.' }, 403);
    try {
      const projectName = safeProjectName(
        decodeURIComponent(
          url.pathname.slice('/api/projects/'.length, -'/origin'.length),
        ),
      );
      const body = await readBody(request);
      const raw = typeof body.origin === 'string' ? body.origin.trim() : '';
      const nextOrigin = raw ? safeProjectName(raw) : undefined;
      if (!projectName || (raw && !nextOrigin))
        throw new Error('Invalid Git origin.');
      await withProjectMaintenance(async () => {
        if (!(await projectDirectoryExists(projectName)))
          throw new Error('Unknown project.');
        const nextOrigins = new Map(projectOrigins);
        if (!nextOrigin || nextOrigin === projectName)
          nextOrigins.delete(projectName);
        else nextOrigins.set(projectName, nextOrigin);
        await persistProjectOrigins(nextOrigins);
      });
      await refreshIndex();
      return void json(response, indexPayload(request));
    } catch {
      return void json(
        response,
        { error: 'Project origin update failed.' },
        400,
      );
    }
  }
  if (url.pathname.startsWith('/api/projects/') && request.method === 'PATCH') {
    if (!canEdit(request))
      return void json(response, { error: 'Local-only write.' }, 403);
    try {
      const projectName = safeProjectName(
        decodeURIComponent(url.pathname.slice('/api/projects/'.length)),
      );
      const body = await readBody(request);
      const nextProjectName = safeProjectName(body.projectName);
      if (!projectName || !nextProjectName) {
        throw new Error('Invalid project rename.');
      }
      await withProjectMaintenance(async () => {
        if (
          !(await projectDirectoryExists(projectName)) ||
          (nextProjectName !== projectName &&
            (await projectDirectoryExists(nextProjectName)))
        ) {
          throw new Error('Invalid project rename.');
        }
        if (nextProjectName !== projectName)
          await renameProjectDirectory(projectName, nextProjectName);
      });
      await refreshIndex();
      return void json(response, indexPayload(request));
    } catch {
      return void json(response, { error: 'Project rename failed.' }, 400);
    }
  }
  if (
    url.pathname.startsWith('/api/projects/') &&
    request.method === 'DELETE'
  ) {
    if (!canEdit(request))
      return void json(response, { error: 'Local-only write.' }, 403);
    try {
      const projectName = safeProjectName(
        decodeURIComponent(url.pathname.slice('/api/projects/'.length)),
      );
      if (!projectName) throw new Error('Invalid project deletion.');
      await withProjectMaintenance(async () => {
        if (!(await projectDirectoryExists(projectName)))
          throw new Error('Unknown project.');
        await deleteProjectDirectory(projectName);
      });
      await refreshIndex();
      return void json(response, indexPayload(request));
    } catch {
      return void json(response, { error: 'Project deletion failed.' }, 400);
    }
  }
  if (url.pathname === '/api/requirements' && request.method === 'POST') {
    if (!canEdit(request))
      return void json(response, { error: 'Local-only write.' }, 403);
    try {
      const body = await readBody(request);
      const projectName =
        typeof body.projectName === 'string' ? body.projectName.trim() : '';
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      if (!projectName || !title || !projectExists(projectName)) {
        throw new Error('Invalid requirement.');
      }
      const id = `${slug(title)}-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
      const timestamp = now();
      const document: RequirementDocument = {
        id,
        title,
        status: 'planning',
        createdAt: timestamp,
        updatedAt: timestamp,
        updatedAtTimestamp: Date.now(),
        sections: [{ title: '', description: '', images: [] }],
      };
      await withLibraryLock(libraryRoot, async () => {
        await mkdir(requirementDirectory(projectName, id));
        await writeAtomic(
          join(requirementDirectory(projectName, id), 'requirement.md'),
          createRequirementMarkdown(document),
        );
      });
      await refreshIndex();
      return void json(
        response,
        { ...indexPayload(request), created: { id, projectName } },
        201,
      );
    } catch {
      return void json(
        response,
        { error: 'Requirement creation failed.' },
        400,
      );
    }
  }
  if (
    url.pathname.startsWith('/api/requirements/') &&
    !url.pathname.slice('/api/requirements/'.length).includes('/') &&
    request.method === 'DELETE'
  ) {
    if (!canEdit(request))
      return void json(response, { error: 'Local-only write.' }, 403);
    const key = decodeURIComponent(
      url.pathname.slice('/api/requirements/'.length),
    );
    try {
      const directory = assets.get(key);
      if (!directory) throw new Error('Requirement not found.');
      await withLibraryLock(libraryRoot, () =>
        rm(directory, { force: true, recursive: true }),
      );
      await refreshIndex();
      return void json(response, indexPayload(request));
    } catch {
      return void json(
        response,
        { error: 'Requirement deletion failed.' },
        400,
      );
    }
  }
  if (
    url.pathname.startsWith('/api/requirements/') &&
    !url.pathname.slice('/api/requirements/'.length).includes('/') &&
    request.method === 'PUT'
  ) {
    if (!canEdit(request))
      return void json(response, { error: 'Local-only write.' }, 403);
    const key = decodeURIComponent(
      url.pathname.slice('/api/requirements/'.length),
    );
    try {
      const body = await readBody(request);
      const wantsReceipt = request.headers.accept
        ?.split(',')
        .some((type) => type.trim() === requirementReceiptMediaType);
      const committed = await updateRequirement(
        key,
        (current) => ({
          ...current,
          ...(typeof body.title === 'string' && body.title.trim()
            ? { title: body.title.trim() }
            : {}),
          ...(isStatus(body.status) ? { status: body.status } : {}),
          ...(body.sections === undefined
            ? {}
            : {
                sections: withEditedSectionDescriptions(current, body.sections),
              }),
        }),
        body.revision,
        undefined,
        wantsReceipt,
      );
      response.setHeader('Vary', 'Accept');
      if (committed.requirement)
        return void json(response, committed, 200, requirementReceiptMediaType);
      await refreshIndex();
      return void json(response, indexPayload(request));
    } catch (caught) {
      return void writeFailure(response, caught, 'Requirement update failed.');
    }
  }
  if (
    url.pathname.startsWith('/api/requirements/') &&
    url.pathname.endsWith('/visuals') &&
    request.method === 'POST'
  ) {
    if (!canEdit(request))
      return void json(response, { error: 'Local-only write.' }, 403);
    const key = decodeURIComponent(
      url.pathname.slice('/api/requirements/'.length, -'/visuals'.length),
    );
    const filename = targets.get(key);
    try {
      const body = await readBody(request, 20_000_000);
      const imageName = safeFilename(body.filename);
      const data = typeof body.data === 'string' ? body.data : '';
      const sectionTitle =
        typeof body.sectionTitle === 'string'
          ? body.sectionTitle.trim()
          : undefined;
      const sectionIndex = body.sectionIndex;
      if (
        sectionIndex !== undefined &&
        (typeof sectionIndex !== 'number' ||
          !Number.isInteger(sectionIndex) ||
          sectionIndex < 0)
      ) {
        throw new Error('Invalid visual section index.');
      }
      if (
        !imageName ||
        (sectionIndex === undefined && sectionTitle === undefined) ||
        !data.startsWith('data:image/')
      ) {
        throw new Error('Invalid visual.');
      }
      if (!filename) throw new Error('Requirement not found.');
      const encoded = data.slice(data.indexOf(',') + 1);
      let uploaded = '';
      let storedImageName = imageName;
      let uploadedFile = false;
      try {
        await updateRequirement(
          key,
          async (document, currentFilename) => {
            const directory = resolve(currentFilename, '..');
            if (
              sectionIndex !== undefined &&
              sectionIndex >= document.sections.length
            ) {
              throw new Error('Visual section not found.');
            }
            const existing =
              sectionIndex ??
              document.sections.findIndex(
                (section) => section.title === sectionTitle,
              );
            await mkdir(join(directory, 'assets'), { recursive: true });
            while (true) {
              uploaded = join(directory, 'assets', storedImageName);
              try {
                await writeFile(uploaded, Buffer.from(encoded, 'base64'), {
                  flag: 'wx',
                });
                uploadedFile = true;
                break;
              } catch (caught) {
                if ((caught as { code?: string }).code !== 'EEXIST')
                  throw caught;
                storedImageName = `${randomBytes(8).toString('hex')}-${imageName}`;
              }
            }
            const image: RequirementImage = {
              alt: '需求图示',
              path: `assets/${storedImageName}`,
            };
            return {
              ...document,
              sections:
                existing >= 0
                  ? document.sections.map((section, index) =>
                      index === existing
                        ? { ...section, images: [...section.images, image] }
                        : section,
                    )
                  : [
                      ...document.sections,
                      {
                        title: sectionTitle ?? '',
                        description: '',
                        images: [image],
                      },
                    ],
            };
          },
          body.revision,
        );
      } catch (error) {
        // An image whose reference never landed would sit in assets/ forever.
        if (uploadedFile) await rm(uploaded, { force: true });
        throw error;
      }
      await refreshIndex();
      return void json(response, indexPayload(request));
    } catch (caught) {
      return void writeFailure(response, caught, 'Visual update failed.');
    }
  }
  if (
    url.pathname.startsWith('/api/requirements/') &&
    url.pathname.endsWith('/visuals') &&
    request.method === 'DELETE'
  ) {
    if (!canEdit(request))
      return void json(response, { error: 'Local-only write.' }, 403);
    const key = decodeURIComponent(
      url.pathname.slice('/api/requirements/'.length, -'/visuals'.length),
    );
    try {
      const body = await readBody(request);
      const path = typeof body.path === 'string' ? body.path : '';
      if (!path.startsWith('assets/')) throw new Error('Invalid visual path.');
      let removedReference = false;
      await updateRequirement(
        key,
        (document) => {
          removedReference = document.sections.some((section) =>
            section.images.some((image) => image.path === path),
          );
          return {
            ...document,
            sections: document.sections.map((section) => ({
              ...section,
              images: section.images.filter((image) => image.path !== path),
            })),
          };
        },
        body.revision,
        async (_document, filename) => {
          if (!removedReference) return;
          const directory = resolve(filename, '..');
          const asset = resolve(directory, path);
          if (inside(directory, asset)) await rm(asset, { force: true });
        },
      );
      await refreshIndex();
      return void json(response, indexPayload(request));
    } catch (caught) {
      return void writeFailure(response, caught, 'Visual deletion failed.');
    }
  }
  if (
    url.pathname.startsWith('/api/requirements/') &&
    url.pathname.endsWith('/visuals') &&
    request.method === 'PUT'
  ) {
    if (!canEdit(request))
      return void json(response, { error: 'Local-only write.' }, 403);
    const key = decodeURIComponent(
      url.pathname.slice('/api/requirements/'.length, -'/visuals'.length),
    );
    try {
      const body = await readBody(request);
      const path = typeof body.path === 'string' ? body.path : '';
      const alt = typeof body.alt === 'string' ? body.alt.trim() : '';
      if (!path.startsWith('assets/') || !alt) {
        throw new Error('Invalid visual name.');
      }
      await updateRequirement(
        key,
        (document) => ({
          ...document,
          sections: document.sections.map((section) => ({
            ...section,
            images: section.images.map((image) =>
              image.path === path ? { ...image, alt } : image,
            ),
          })),
        }),
        body.revision,
      );
      await refreshIndex();
      return void json(response, indexPayload(request));
    } catch (caught) {
      return void writeFailure(response, caught, 'Visual name update failed.');
    }
  }
  if (
    url.pathname.startsWith('/api/requirements/') &&
    url.pathname.endsWith('/visual-groups') &&
    request.method === 'POST'
  ) {
    if (!canEdit(request))
      return void json(response, { error: 'Local-only write.' }, 403);
    const key = decodeURIComponent(
      url.pathname.slice('/api/requirements/'.length, -'/visual-groups'.length),
    );
    try {
      const body = await readBody(request);
      const action = body.action;
      const sectionIndex =
        typeof body.sectionIndex === 'number' &&
        Number.isInteger(body.sectionIndex)
          ? body.sectionIndex
          : undefined;
      await updateRequirement(
        key,
        (document) => {
          if (action === 'add') {
            if (
              sectionIndex !== undefined &&
              (sectionIndex < 0 || sectionIndex > document.sections.length)
            ) {
              throw new Error('Invalid visual group position.');
            }
            const nextSections = [...document.sections];
            nextSections.splice(sectionIndex ?? nextSections.length, 0, {
              title: '',
              description: '',
              images: [],
            });
            return {
              ...document,
              sections: nextSections,
            };
          }
          if (
            action !== 'remove' ||
            sectionIndex === undefined ||
            sectionIndex <= 0 ||
            sectionIndex >= document.sections.length
          ) {
            throw new Error('Invalid visual group update.');
          }
          const section = document.sections[sectionIndex];
          if (!section) throw new Error('Visual group not found.');
          return {
            ...document,
            sections: document.sections
              .map((current, index) =>
                index === sectionIndex - 1
                  ? {
                      ...current,
                      description: [current.description, section.description]
                        .filter(Boolean)
                        .join('\n\n'),
                      images: [...current.images, ...section.images],
                    }
                  : current,
              )
              .filter((_, index) => index !== sectionIndex),
          };
        },
        body.revision,
      );
      await refreshIndex();
      return void json(response, indexPayload(request));
    } catch (caught) {
      return void writeFailure(response, caught, 'Visual group update failed.');
    }
  }
  if (
    url.pathname.startsWith('/api/requirements/') &&
    url.pathname.endsWith('/visual-order') &&
    request.method === 'POST'
  ) {
    if (!canEdit(request))
      return void json(response, { error: 'Local-only write.' }, 403);
    const key = decodeURIComponent(
      url.pathname.slice('/api/requirements/'.length, -'/visual-order'.length),
    );
    try {
      const body = await readBody(request);
      const path = typeof body.path === 'string' ? body.path : '';
      const targetPath =
        typeof body.targetPath === 'string' ? body.targetPath : undefined;
      const insertAfter = body.insertAfter === true;
      const targetSectionIndex =
        typeof body.targetSectionIndex === 'number' &&
        Number.isInteger(body.targetSectionIndex)
          ? body.targetSectionIndex
          : undefined;
      if (
        !path.startsWith('assets/') ||
        (targetPath !== undefined && !targetPath.startsWith('assets/')) ||
        targetSectionIndex === undefined
      ) {
        throw new Error('Invalid visual order.');
      }
      await updateRequirement(
        key,
        (document) => {
          if (
            targetSectionIndex < 0 ||
            targetSectionIndex >= document.sections.length
          ) {
            throw new Error('Visual group not found.');
          }
          const image = document.sections
            .flatMap((section) => section.images)
            .find((candidate) => candidate.path === path);
          if (!image) throw new Error('Visual not found.');
          const sections = document.sections.map((section) => ({
            ...section,
            images: section.images.filter(
              (candidate) => candidate.path !== path,
            ),
          }));
          const target = sections[targetSectionIndex];
          if (!target) throw new Error('Visual group not found.');
          const targetIndex = targetPath
            ? target.images.findIndex(
                (candidate) => candidate.path === targetPath,
              )
            : -1;
          if (targetPath && targetIndex < 0)
            throw new Error('Visual target not found.');
          const images = [...target.images];
          images.splice(
            targetIndex < 0
              ? images.length
              : targetIndex + (insertAfter ? 1 : 0),
            0,
            image,
          );
          sections[targetSectionIndex] = { ...target, images };
          return { ...document, sections };
        },
        body.revision,
      );
      await refreshIndex();
      return void json(response, indexPayload(request));
    } catch (caught) {
      return void writeFailure(response, caught, 'Visual order update failed.');
    }
  }
  if (url.pathname.startsWith('/api/assets/') && request.method === 'GET') {
    const key = decodeURIComponent(url.pathname.slice('/api/assets/'.length));
    const directory = assets.get(key);
    const path = url.searchParams.get('path');
    if (!directory || !path) return void response.writeHead(404).end();
    const target = resolve(directory, path);
    if (!inside(directory, target)) return void response.writeHead(404).end();
    try {
      const document = parseRequirementMarkdown(
        await readFile(join(directory, 'requirement.md'), 'utf8'),
      );
      if (
        !document.sections.some((section) =>
          section.images.some((image) => image.path === path),
        )
      )
        return void response.writeHead(404).end();
      const [actualDirectory, actualTarget] = await Promise.all([
        realpath(directory),
        realpath(target),
      ]);
      if (!inside(actualDirectory, actualTarget))
        return void response.writeHead(404).end();
      return void (await sendFile(response, actualTarget, true));
    } catch {
      return void response.writeHead(404).end();
    }
  }
  // Unknown API paths must not fall through to the page below.
  if (url.pathname.startsWith('/api/'))
    return void response.writeHead(404).end();
  const requested =
    url.pathname === '/'
      ? 'index.html'
      : normalize(url.pathname).replace(/^[/\\]+/, '');
  const target = resolve(staticRoot, requested);
  // A shared requirement link such as `/r/<project>/<requirement>` has no file
  // behind it, so an unknown route serves the app shell and the manager resolves
  // the link itself. Requests under `assets/` keep the 404: answering a stale
  // bundle with HTML would only hide why it failed.
  const page =
    inside(staticRoot, target) &&
    (existsSync(target) || requested.startsWith('assets/'))
      ? target
      : join(staticRoot, 'index.html');
  await sendFile(response, page);
}

createServer((request, response) => {
  void handleRequest(request, response).catch((error: unknown) => {
    if (!(error instanceof URIError)) console.error('Request failed:', error);
    if (!response.headersSent) {
      const invalidRequest = error instanceof URIError;
      json(
        response,
        {
          error: invalidRequest ? 'Invalid request.' : 'Internal server error.',
        },
        invalidRequest ? 400 : 500,
      );
    } else response.destroy();
  });
}).listen(port, host, () =>
  console.log(`Requirement manager available at http://${host}:${port}/`),
);
