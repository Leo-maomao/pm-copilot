import { gitConfigured } from './integration-git.js';

export { syncGit } from './integration-git.js';

export function integrationStatus(): { git: boolean } {
  return { git: gitConfigured() };
}
