import type { RequirementDocument, RequirementStatus } from '@pm-copilot/core';

const requirementReceiptMediaType =
  'application/vnd.pm-copilot.requirement-receipt+json';

export type LoadedRequirement = Readonly<{
  document: RequirementDocument;
  assetKey: string;
  revision?: string;
  observedVersion?: number;
}>;

export type ProjectRequirements = Readonly<{
  projectName: string;
  requirements: readonly LoadedRequirement[];
}>;

export type ScannedRequirements = Readonly<{
  canEdit: boolean;
  snapshotVersion: number;
  /** Origins this manager answers on from another machine, for shared links. */
  lanOrigins?: readonly string[];
  /** Project directory name -> Git repository name the plugin looks up. */
  origins: Readonly<Record<string, string>>;
  projects: readonly ProjectRequirements[];
}>;

export type RequirementSaveReceipt = Readonly<{
  version: number;
  requirement: LoadedRequirement;
}>;
export type RequirementSaveResult =
  | RequirementSaveReceipt
  | ScannedRequirements;

export type CreatedRequirementCollection = ScannedRequirements &
  Readonly<{
    created: Readonly<{ id: string; projectName: string }>;
  }>;

export class RequirementConflictError extends Error {
  constructor() {
    super(
      '需求已被其他窗口或 Codex 更新。草稿已保留，请刷新后核对并重新编辑。',
    );
  }
}

export class RequirementRequestError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

export class PermissionChangedError extends Error {}

class RequirementSaveUnconfirmedError extends Error {}

export function getWriteError(error: unknown, operation: string): string {
  if (error instanceof RequirementConflictError) return error.message;
  if (error instanceof RequirementSaveUnconfirmedError)
    return `无法确认是否已${operation}，请重新扫描核对后再试。`;
  if (error instanceof PermissionChangedError)
    return `${operation}未完成，编辑权限已更新，请重试。`;
  if (error instanceof RequirementRequestError && error.status === 403)
    return '编辑权限已失效，请重新解锁后重试。';
  if (error instanceof RequirementRequestError && error.status === 413)
    return operation === '保存图示'
      ? '保存图示失败，图片过大，请选择小于 15 MB 的图片。'
      : `${operation}失败，提交内容过大。`;
  if (error instanceof RequirementRequestError && error.status === undefined)
    return `${operation}失败，无法连接管理器。请检查连接后重试。`;
  if (
    error instanceof RequirementRequestError &&
    error.status === 400 &&
    (operation === '新增项目' || operation === '重命名项目')
  )
    return `${operation}失败，请检查项目名称是否重复或包含无效字符。`;
  return `${operation}失败，请刷新后重试。`;
}

async function request(
  path: string,
  errorMessage: string,
  method = 'GET',
  body?: unknown,
  accept?: string,
): Promise<Response> {
  const options =
    method === 'GET'
      ? undefined
      : body === undefined
        ? { method }
        : {
            body: JSON.stringify(body),
            headers: {
              'Content-Type': 'application/json',
              ...(accept ? { Accept: accept } : {}),
            },
            method,
          };
  let response: Response;
  try {
    response = await fetch(path, options);
  } catch {
    throw new RequirementRequestError(errorMessage);
  }
  if (response.status === 409) throw new RequirementConflictError();
  if (!response.ok)
    throw new RequirementRequestError(errorMessage, response.status);
  return response;
}

async function requestJson<Result = ScannedRequirements>(
  path: string,
  errorMessage: string,
  method = 'GET',
  body?: unknown,
): Promise<Result> {
  const response = await request(path, errorMessage, method, body);
  return (await response.json()) as Result;
}

export async function scanProjectCollection(): Promise<ScannedRequirements> {
  return requestJson(
    '/api/index',
    'Unable to load the local requirement index.',
  );
}

export async function unlockEditor(passcode: string): Promise<void> {
  await request('/api/edit-session', 'Unable to unlock editor.', 'POST', {
    passcode,
  });
}

export async function refreshProjectCollection(): Promise<ScannedRequirements> {
  return requestJson(
    '/api/refresh',
    'Unable to refresh the local requirement index.',
    'POST',
  );
}

export async function createRequirement(
  input: Readonly<{
    projectName: string;
    title: string;
  }>,
): Promise<CreatedRequirementCollection> {
  return requestJson<CreatedRequirementCollection>(
    '/api/requirements',
    'Unable to create requirement.',
    'POST',
    input,
  );
}

export async function createProject(
  projectName: string,
  origin?: string,
): Promise<ScannedRequirements> {
  return requestJson(
    '/api/projects',
    'Unable to create project.',
    'POST',
    origin ? { projectName, origin } : { projectName },
  );
}

/** Record which Git repository the plugin should resolve this project by. */
export async function setProjectOrigin(
  projectName: string,
  origin: string,
): Promise<ScannedRequirements> {
  return requestJson(
    `/api/projects/${encodeURIComponent(projectName)}/origin`,
    'Unable to update the project origin.',
    'PUT',
    { origin },
  );
}

export async function renameProject(
  projectName: string,
  nextProjectName: string,
): Promise<ScannedRequirements> {
  return requestJson(
    `/api/projects/${encodeURIComponent(projectName)}`,
    'Unable to rename project.',
    'PATCH',
    { projectName: nextProjectName },
  );
}

export async function deleteProject(
  projectName: string,
): Promise<ScannedRequirements> {
  return requestJson(
    `/api/projects/${encodeURIComponent(projectName)}`,
    'Unable to delete project.',
    'DELETE',
  );
}

export async function deleteRequirement(
  requirement: LoadedRequirement,
): Promise<ScannedRequirements> {
  return requestJson(
    `/api/requirements/${encodeURIComponent(requirement.assetKey)}`,
    'Unable to delete requirement.',
    'DELETE',
  );
}

async function saveRequirement(
  requirement: LoadedRequirement,
  errorMessage: string,
  changes: object,
): Promise<RequirementSaveResult> {
  try {
    const response = await request(
      `/api/requirements/${encodeURIComponent(requirement.assetKey)}`,
      errorMessage,
      'PUT',
      { ...changes, revision: requirement.revision },
      requirementReceiptMediaType,
    );
    // An older local server can still return a full snapshot during rollback.
    return (await response.json()) as RequirementSaveResult;
  } catch (error) {
    if (
      error instanceof RequirementConflictError ||
      (error instanceof RequirementRequestError && error.status !== undefined)
    )
      throw error;
    throw new RequirementSaveUnconfirmedError();
  }
}

export async function updateRequirementStatus(
  requirement: LoadedRequirement,
  status: RequirementStatus,
): Promise<RequirementSaveResult> {
  return saveRequirement(
    requirement,
    'Unable to update the requirement status.',
    { status },
  );
}

/** Write the section descriptions edited in the manager. */
export async function updateRequirementContent(
  requirement: LoadedRequirement,
  descriptions: readonly string[],
): Promise<RequirementSaveResult> {
  return saveRequirement(
    requirement,
    'Unable to update the requirement content.',
    {
      sections: descriptions.map((description) => ({ description })),
    },
  );
}

export async function updateRequirementTitle(
  requirement: LoadedRequirement,
  title: string,
): Promise<RequirementSaveResult> {
  return saveRequirement(
    requirement,
    'Unable to update the requirement title.',
    { title },
  );
}

export async function addRequirementVisual(
  requirement: LoadedRequirement,
  input: Readonly<{ data: string; filename: string; sectionIndex: number }>,
): Promise<ScannedRequirements> {
  return requestJson(
    `/api/requirements/${encodeURIComponent(requirement.assetKey)}/visuals`,
    'Unable to add requirement visual.',
    'POST',
    { ...input, revision: requirement.revision },
  );
}

export async function deleteRequirementVisual(
  requirement: LoadedRequirement,
  path: string,
): Promise<ScannedRequirements> {
  return requestJson(
    `/api/requirements/${encodeURIComponent(requirement.assetKey)}/visuals`,
    'Unable to delete requirement visual.',
    'DELETE',
    { path, revision: requirement.revision },
  );
}

export async function updateRequirementVisualName(
  requirement: LoadedRequirement,
  input: Readonly<{ alt: string; path: string }>,
): Promise<ScannedRequirements> {
  return requestJson(
    `/api/requirements/${encodeURIComponent(requirement.assetKey)}/visuals`,
    'Unable to update requirement visual name.',
    'PUT',
    { ...input, revision: requirement.revision },
  );
}

export async function updateVisualGroups(
  requirement: LoadedRequirement,
  input: Readonly<{ action: 'add' | 'remove'; sectionIndex?: number }>,
): Promise<ScannedRequirements> {
  return requestJson(
    `/api/requirements/${encodeURIComponent(requirement.assetKey)}/visual-groups`,
    'Unable to update visual groups.',
    'POST',
    { ...input, revision: requirement.revision },
  );
}

export async function updateVisualOrder(
  requirement: LoadedRequirement,
  input: Readonly<{
    insertAfter?: boolean;
    path: string;
    targetPath?: string;
    targetSectionIndex: number;
  }>,
): Promise<ScannedRequirements> {
  return requestJson(
    `/api/requirements/${encodeURIComponent(requirement.assetKey)}/visual-order`,
    'Unable to update visual order.',
    'POST',
    { ...input, revision: requirement.revision },
  );
}

export function readImageUrl(
  requirement: LoadedRequirement,
  assetPath: string,
): string {
  return `/api/assets/${encodeURIComponent(requirement.assetKey)}?path=${encodeURIComponent(assetPath)}`;
}
