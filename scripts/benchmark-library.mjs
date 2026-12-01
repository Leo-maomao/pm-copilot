import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PM_COPILOT_BENCHMARK_PORT ?? 57395);
const origin = `http://127.0.0.1:${port}`;
const sampleCount = 20;
const image = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aV9sAAAAASUVORK5CYII=',
  'base64',
);

function percentile95(samples) {
  const sorted = [...samples].sort((left, right) => left - right);
  return Math.round(sorted[Math.ceil(sorted.length * 0.95) - 1] * 10) / 10;
}

async function createLibrary(root, count) {
  for (let index = 0; index < count; index += 1) {
    const id = `requirement-${String(index).padStart(4, '0')}`;
    const directory = join(root, 'benchmark-project', id);
    await mkdir(join(directory, 'assets'), { recursive: true });
    await writeFile(join(directory, 'assets', 'screen.png'), image);
    await writeFile(join(directory, 'assets', 'detail.png'), image);
    const description = Array.from(
      { length: 20 },
      (_, paragraph) =>
        `${paragraph + 1}. 用户进入页面后查看需求内容，编辑正文并保存。${'长正文用于验证管理器在持续积累需求后的真实渲染成本。'.repeat(6)}`,
    ).join('\n\n');
    await writeFile(
      join(directory, 'requirement.md'),
      `---\nid: ${id}\ntitle: 合成需求 ${index + 1}\nstatus: ${index % 2 === 0 ? 'defined' : 'scheduled'}\ncreatedAt: 2026-11-30T00:00:00.000Z\nupdatedAt: 2026-11-30T00:00:00.000Z\n---\n\n![界面图示](assets/screen.png)\n\n### 用户流程\n\n${description}\n\n##\n\n![补充图示](assets/detail.png)\n\n纯文本补充说明。\n`,
    );
  }
}

async function waitForServer(child) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (child.exitCode !== null) throw new Error('Benchmark server exited.');
    try {
      if ((await fetch(`${origin}/api/index`)).ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Benchmark server did not start.');
}

async function benchmark(count) {
  const root = await mkdtemp(join(tmpdir(), 'pm-copilot-benchmark-'));
  let child;
  let browser;
  try {
    await createLibrary(root, count);
    const configPath = join(root, 'local-config.json');
    const passcode = randomBytes(18).toString('base64url');
    await writeFile(configPath, JSON.stringify({ editorPasscode: passcode }));
    child = spawn(process.execPath, ['services/local-server/dist/index.js'], {
      cwd: repositoryRoot,
      env: {
        ...process.env,
        NODE_ENV: 'test',
        PM_COPILOT_CONFIG_PATH: configPath,
        PM_COPILOT_LIBRARY_ROOT: root,
        PM_COPILOT_HOST: '127.0.0.1',
        PM_COPILOT_PORT: String(port),
      },
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    await waitForServer(child);
    const refresh = [];
    for (let sample = 0; sample < sampleCount; sample += 1) {
      const started = performance.now();
      const response = await fetch(`${origin}/api/refresh`, { method: 'POST' });
      if (!response.ok) throw new Error(`Refresh failed ${response.status}.`);
      await response.json();
      refresh.push(performance.now() - started);
    }
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const page = await browser.newPage();
    const consoleErrors = [];
    let initialImageRequests = 0;
    page.on('request', (request) => {
      if (request.url().startsWith(`${origin}/api/assets/`)) {
        initialImageRequests += 1;
      }
    });
    page.on('pageerror', (error) => consoleErrors.push(error.message));
    const started = performance.now();
    await page.goto(origin);
    await page.locator('.requirement-card').last().waitFor();
    const firstOpenMs = Math.round(performance.now() - started);
    await page.waitForLoadState('networkidle');
    const firstOpenImageRequests = initialImageRequests;
    const filter = [];
    for (let sample = 0; sample < sampleCount; sample += 1) {
      await page.getByRole('button', { name: '筛选状态', exact: true }).click();
      const duration = await page.evaluate(
        async (name) => {
          const item = [
            ...document.querySelectorAll('[role="menuitemradio"]'),
          ].find((element) => element.textContent === name);
          if (!(item instanceof HTMLElement))
            throw new Error('Missing filter.');
          const started = performance.now();
          item.click();
          await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          );
          return performance.now() - started;
        },
        sample % 2 === 0 ? '已排期' : '全部',
      );
      filter.push(duration);
    }
    if (consoleErrors.length) throw new Error(consoleErrors.join('\n'));
    await page.locator('.navigator-heading').click();
    await page.getByLabel('编辑口令', { exact: true }).fill(passcode);
    await page.getByRole('button', { name: '新增项目', exact: true }).waitFor();
    const card = page.locator('.requirement-card').first();
    await card.locator('.edit-section-body, .edit-topic-body').first().click();
    const editor = card.locator('.requirement-body-editor').first();
    await editor.waitFor();
    const input = [];
    for (let sample = 0; sample < sampleCount; sample += 1) {
      const started = performance.now();
      await page.keyboard.insertText('测');
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
      );
      input.push(performance.now() - started);
    }
    const scroll = [];
    for (let sample = 0; sample < sampleCount; sample += 1) {
      const duration = await page.locator('.detail-pane').evaluate(
        async (element, position) => {
          const started = performance.now();
          element.scrollTop =
            (element.scrollHeight - element.clientHeight) * position;
          await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          );
          return performance.now() - started;
        },
        (sample + 1) / sampleCount,
      );
      scroll.push(duration);
    }
    return {
      requirements: count,
      paragraphsPerRequirement: 20,
      referencedImagesPerRequirement: 2,
      samples: sampleCount,
      firstOpenMs,
      firstOpenImageRequests,
      refreshP95Ms: percentile95(refresh),
      filterP95Ms: percentile95(filter),
      inputP95Ms: percentile95(input),
      scrollP95Ms: percentile95(scroll),
    };
  } finally {
    await browser?.close();
    if (child && child.exitCode === null) {
      const stopped = once(child, 'exit');
      child.kill('SIGTERM');
      await stopped;
    }
    await rm(root, { recursive: true, force: true });
  }
}

for (const count of [100, 500]) {
  console.log(JSON.stringify(await benchmark(count)));
}
