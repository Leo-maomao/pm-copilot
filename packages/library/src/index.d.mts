export interface LocalConfig {
  repositoryRoot?: string;
  libraryRoot?: string;
  editorPasscode?: string;
  [key: string]: unknown;
}
export function getConfigPath(env?: NodeJS.ProcessEnv): string;
export function readLocalConfig(configPath?: string): Promise<LocalConfig>;
export function writeAtomic(filename: string, content: string): Promise<void>;
export function configureLocalConfig(
  patch: Partial<LocalConfig>,
  options?: { configPath?: string },
): Promise<LocalConfig>;
export function resolveLibraryRoot(
  repositoryRoot: string,
  options?: { configPath?: string; env?: NodeJS.ProcessEnv },
): Promise<string>;
export function contentRevision(content: string): string;
export class RevisionConflictError extends Error {}
export function assertRevision(content: string, expected?: string): void;
export function withLibraryLock<T>(
  libraryRoot: string,
  operation: () => Promise<T>,
  options?: { timeoutMs?: number },
): Promise<T>;
