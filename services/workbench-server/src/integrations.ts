import { feishuConfigured } from './integration-feishu.js';
import { gitConfigured } from './integration-git.js';

export {
  importFeishu,
  publishFeishu,
  readFeishuComments,
  readPublishedFeishu,
  updateIndex,
} from './integration-feishu.js';
export { syncGit } from './integration-git.js';

export function integrationStatus(): { feishu: boolean; git: boolean } {
  return { feishu: feishuConfigured(), git: gitConfigured() };
}
