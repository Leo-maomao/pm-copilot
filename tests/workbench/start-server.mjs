import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = await mkdtemp(join(tmpdir(), 'pm-copilot-workbench-e2e-'));
let stopping = false;

async function stop(exitCode) {
  if (stopping) return;
  stopping = true;
  await rm(root, { force: true, recursive: true });
  process.exit(exitCode);
}

process.on('SIGINT', () => void stop(0));
process.on('SIGTERM', () => void stop(0));

process.env.NODE_ENV = 'test';
process.env.PM_WORKBENCH_HOME = root;
process.env.PM_WORKBENCH_DEMO = '1';
process.env.PM_WORKBENCH_PORT =
  process.env.PM_COPILOT_WORKBENCH_E2E_PORT ?? '57404';
process.env.PM_WORKBENCH_CODEX_ENABLED = '0';
delete process.env.PM_WORKBENCH_FEISHU_USER_TOKEN;
delete process.env.PM_WORKBENCH_GITHUB_TOKEN;
delete process.env.PM_WORKBENCH_GIT_REPO;
try {
  await import('../../services/workbench-server/dist/server.js');
} catch (error) {
  console.error(error);
  await stop(1);
}
