import { expect, test } from '@playwright/test';

test('moves Matrix digits horizontally from offscreen edge to edge at varied speeds', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: '只读 · 解锁' }).click();
  const rain = page.locator('.editor-matrix-rain');
  await expect(rain).toBeVisible();
  expect(
    await rain.evaluate(
      (layer) => getComputedStyle(layer, '::after').backgroundImage,
    ),
  ).toContain('repeating-linear-gradient');
  expect(
    await rain.evaluate(
      (layer) => getComputedStyle(layer, '::before').backgroundImage,
    ),
  ).toContain('linear-gradient');
  const { isFullscreen, paths } = await rain.evaluate((layer) => {
    const viewport = layer.getBoundingClientRect();
    const paths = Array.from(
      layer.querySelectorAll('.editor-matrix-digit'),
      (digit) => {
        const [animation] = digit.getAnimations();
        const effect = animation?.effect;
        if (!(effect instanceof KeyframeEffect)) return null;
        const { duration, iterations } = effect.getComputedTiming();
        if (typeof duration !== 'number' || duration <= 1) return null;
        const startsImmediately = animation.playState === 'running';
        animation.pause();
        animation.currentTime = 0;
        const start = digit.getBoundingClientRect();
        const startTransform = getComputedStyle(digit).transform;
        animation.currentTime = duration / 2;
        const middle = digit.getBoundingClientRect();
        const middleTransform = getComputedStyle(digit).transform;
        animation.currentTime = duration - 1;
        const end = digit.getBoundingClientRect();
        const endTransform = getComputedStyle(digit).transform;
        const isUpright = [startTransform, middleTransform, endTransform].every(
          (transform) => {
            const matrix = new DOMMatrixReadOnly(
              transform === 'none' ? undefined : transform,
            );
            return (
              matrix.a === 1 &&
              matrix.b === 0 &&
              matrix.c === 0 &&
              matrix.d === 1
            );
          },
        );
        const crossesViewport =
          (start.right <= viewport.left + 1 &&
            end.left >= viewport.right - 1) ||
          (end.right <= viewport.left + 1 && start.left >= viewport.right - 1);
        const keyframes = effect.getKeyframes();
        return {
          crossesViewport,
          hidesAtEdges:
            keyframes.length >= 2 &&
            Number(keyframes[0]?.opacity) === 0 &&
            Number(keyframes.at(-1)?.opacity) === 0,
          isHorizontal:
            middle.left > Math.min(start.left, end.left) &&
            middle.left < Math.max(start.left, end.left) &&
            Math.max(start.top, middle.top, end.top) -
              Math.min(start.top, middle.top, end.top) <
              viewport.height * 0.15,
          isUpright,
          iterations,
          peakOpacity: Math.max(
            ...keyframes.map(({ opacity }) => Number(opacity)),
          ),
          size: Number.parseFloat(getComputedStyle(digit).fontSize),
          speed: (1000 * Math.abs(end.left - start.left)) / (duration - 1),
          startsImmediately,
          startY: start.top,
        };
      },
    );
    return {
      isFullscreen:
        viewport.left === 0 &&
        viewport.top === 0 &&
        viewport.width === innerWidth &&
        viewport.height === innerHeight,
      paths,
    };
  });

  expect(isFullscreen).toBe(true);
  expect(paths.length).toBeGreaterThanOrEqual(150);
  for (const path of paths) {
    expect(path).toMatchObject({
      crossesViewport: true,
      hidesAtEdges: true,
      isHorizontal: true,
      isUpright: true,
      iterations: 1,
      startsImmediately: true,
    });
  }
  const activePaths = paths.filter((path) => path !== null);
  const sizes = activePaths.map((path) => path.size);
  const opacities = activePaths.map((path) => path.peakOpacity);
  expect(Math.min(...sizes)).toBeLessThan(8);
  expect(Math.max(...sizes)).toBeGreaterThan(70);
  expect(Math.min(...opacities)).toBeLessThan(0.25);
  expect(Math.max(...opacities)).toBeGreaterThan(0.8);
  const speeds = activePaths.map((path) => path.speed);
  expect(Math.max(...speeds)).toBeGreaterThanOrEqual(480);
  expect(Math.max(...speeds) / Math.min(...speeds)).toBeGreaterThanOrEqual(5);
  expect(new Set(activePaths.map((path) => path.startY)).size).toBeGreaterThan(
    5,
  );
});

test('draws a new Matrix route after a digit finishes crossing', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: '只读 · 解锁' }).click();
  const renewed = await page
    .locator('.editor-matrix-rain')
    .evaluate(async (layer) => {
      const selector = '.editor-matrix-digit';
      const digit = layer.querySelector(selector);
      const first = digit?.getAnimations()[0];
      if (!digit || !(first?.effect instanceof KeyframeEffect)) return false;
      const route = (effect: KeyframeEffect) =>
        effect.getKeyframes().flatMap(({ transform }) => transform ?? []);
      const initialRoute = route(first.effect);
      first.finish();

      for (let frame = 0; frame < 60; frame += 1) {
        await new Promise(requestAnimationFrame);
        const replacement = layer.querySelector(selector);
        const next = replacement?.getAnimations()[0];
        if (
          replacement &&
          next !== first &&
          next?.effect instanceof KeyframeEffect
        ) {
          return (
            JSON.stringify(route(next.effect)) !== JSON.stringify(initialRoute)
          );
        }
      }
      return false;
    });
  expect(renewed).toBe(true);
});

test('keeps static Matrix digits and square passcode cells with reduced motion on short screens', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 360 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByRole('button', { name: '只读 · 解锁' }).click();
  const rain = page.locator('.editor-matrix-rain');
  const digit = rain.locator('.editor-matrix-digit').first();
  await expect(digit).toBeVisible();
  await expect(digit).toHaveText(/^[0-9]$/);
  await expect(rain.locator('.editor-matrix-digit:not([hidden])')).toHaveCount(
    100,
  );
  expect(
    await rain.evaluate(
      (layer) => getComputedStyle(layer, '::after').backgroundImage,
    ),
  ).toContain('repeating-linear-gradient');
  expect(
    await rain.evaluate(
      (layer) => layer.getAnimations({ subtree: true }).length,
    ),
  ).toBe(0);
  const cells = page.locator('.editor-unlock-cell');
  await expect(cells).toHaveCount(4);
  const ratios = await cells.evaluateAll((elements) =>
    elements.map((element) => {
      const { height, width } = element.getBoundingClientRect();
      return height / width;
    }),
  );
  for (const ratio of ratios) expect(ratio).toBeCloseTo(1, 2);
  await expect(page.getByLabel('编辑口令')).toBeFocused();
});

test('ignores an older permission snapshot after unlocking', async ({
  page,
}) => {
  let release: (() => void) | undefined;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let first = true;
  await page.route('**/api/index', async (route) => {
    const response = await route.fetch();
    if (first) {
      first = false;
      await pending;
    }
    await route.fulfill({ response });
  });
  await page.goto('/');
  await page.locator('.navigator-heading').click();
  await page.getByLabel('编辑口令').fill('9527');
  await expect(page.getByRole('dialog', { name: '进入编辑状态' })).toHaveCount(
    0,
  );
  await expect(page.getByRole('button', { name: '只读 · 解锁' })).toHaveCount(
    0,
  );
  release?.();
  await expect(page.getByRole('button', { name: '只读 · 解锁' })).toHaveCount(
    0,
  );
  await expect(page.getByRole('button', { name: '只读 · 解锁' })).toHaveCount(
    0,
  );
});

test('closes the unlock dialog before the refreshed index finishes loading', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: '刷新扫描' })).toBeEnabled();

  let release: (() => void) | undefined;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let unlockSucceeded = false;
  page.on('response', (response) => {
    if (
      response.url().includes('/api/edit-session') &&
      response.request().method() === 'POST' &&
      response.ok()
    ) {
      unlockSucceeded = true;
    }
  });
  await page.route('**/api/index', async (route) => {
    const response = await route.fetch();
    if (unlockSucceeded) await pending;
    await route.fulfill({ response });
  });

  await page.getByRole('button', { name: '只读 · 解锁' }).click();
  const dialog = page.getByRole('dialog', { name: '进入编辑状态' });
  await page.getByLabel('编辑口令').fill('9527');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: '只读 · 解锁' })).toHaveCount(
    0,
  );
  await expect(page.locator('.navigator-heading')).toBeFocused();
  release?.();
});

test('distinguishes an incorrect passcode from a temporary lockout', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: '只读 · 解锁' }).click();
  const input = page.getByLabel('编辑口令');
  await page.route('**/api/edit-session', async (route) => {
    await route.fulfill({ status: 401, json: { error: 'Invalid passcode.' } });
  });
  await input.fill('wrong');
  await expect(page.getByRole('alert')).toHaveText('口令错误，请重新输入。');
  const dialog = page.getByRole('dialog', { name: '进入编辑状态' });
  await expect(dialog).toHaveClass(/editor-unlock-dialog--invalid/);
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(input).toHaveValue('wrong');
  await expect(input).toBeFocused();
  await page.unroute('**/api/edit-session');
  await page.route('**/api/edit-session', async (route) => {
    await route.fulfill({ status: 429, json: { error: 'Too many attempts.' } });
  });
  await input.fill('wrong');
  await input.fill('wrong2');
  await expect(page.getByRole('alert')).toHaveText(
    '尝试次数过多，请稍后重试。',
  );
  await expect(dialog).not.toHaveClass(/editor-unlock-dialog--invalid/);
  await expect(input).not.toHaveAttribute('aria-invalid', 'true');
});

test('verifies the passcode once after typing pauses', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  await page.getByRole('button', { name: '只读 · 解锁' }).click();
  let attempts = 0;
  await page.route('**/api/edit-session', async (route) => {
    attempts += 1;
    await route.fulfill({ status: 401, json: { error: 'Invalid passcode.' } });
  });

  await page.getByLabel('编辑口令').fill('wrong');
  expect(attempts).toBe(0);
  await page.clock.fastForward(900);
  await expect(page.getByRole('alert')).toHaveText('口令错误，请重新输入。');
  expect(attempts).toBe(1);
});

test('verifies a full paste immediately and keeps feedback from moving the cells', async ({
  page,
}) => {
  await page.clock.install();
  await page.goto('/');
  await page.getByRole('button', { name: '只读 · 解锁' }).click();
  const input = page.getByLabel('编辑口令');
  const cells = page.locator('.editor-unlock-cells');
  const initialBounds = await cells.boundingBox();
  let attempts = 0;
  await page.route('**/api/edit-session', async (route) => {
    attempts += 1;
    expect(route.request().postDataJSON()).toEqual({ passcode: 'sample' });
    await route.fulfill({ status: 503, json: {} });
  });
  await page.clock.pauseAt(new Date(Date.now() + 100));
  await input.evaluate((element) => {
    const transfer = new DataTransfer();
    transfer.setData('text/plain', 'sample');
    element.dispatchEvent(
      new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: transfer,
      }),
    );
  });
  await expect(page.getByRole('alert')).toHaveText(
    '管理器暂时无法保存登录状态，请稍后重试。',
  );
  expect(await cells.boundingBox()).toEqual(initialBounds);
  await page.clock.fastForward(1800);
  expect(attempts).toBe(1);
});

test('does not submit an in-progress input method composition', async ({
  page,
}) => {
  await page.clock.install();
  await page.goto('/');
  await page.getByRole('button', { name: '只读 · 解锁' }).click();
  const input = page.getByLabel('编辑口令');
  let attempts = 0;
  await page.route('**/api/edit-session', async (route) => {
    attempts += 1;
    await route.fulfill({ status: 401, json: {} });
  });
  await input.dispatchEvent('compositionstart');
  await page.keyboard.insertText('测试');
  await page.clock.fastForward(1800);
  expect(attempts).toBe(0);
  await input.dispatchEvent('compositionend');
  await page.clock.fastForward(900);
  await expect(page.getByRole('alert')).toHaveText('口令错误，请重新输入。');
  expect(attempts).toBe(1);
});

test('an earlier unlock response never closes a reopened dialog', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: '只读 · 解锁' }).click();
  let release: (() => void) | undefined;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/edit-session', async (route) => {
    const response = await route.fetch();
    await pending;
    await route.fulfill({ response });
  });
  const request = page.waitForRequest('**/api/edit-session');
  const input = page.getByLabel('编辑口令');
  await input.fill('9527');
  await input.press('Enter');
  await request;
  await input.press('Escape');
  await expect(input).toHaveCount(0);
  await page.locator('.navigator-heading').click();
  await expect(input).toHaveValue('');
  release?.();
  await expect(page.getByRole('button', { name: '新增项目' })).toHaveCount(1);
  await expect(input).toBeFocused();
});

test('shows editing access and reports an expired session beside the status', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: '只读 · 解锁' }).click();
  await page.getByLabel('编辑口令').fill('9527');
  await expect(page.getByRole('dialog', { name: '进入编辑状态' })).toHaveCount(
    0,
  );
  await expect(page.getByRole('button', { name: '只读 · 解锁' })).toHaveCount(
    0,
  );

  const card = page.locator('.requirement-card').first();
  await page.route('**/api/requirements/*', async (route) => {
    if (route.request().method() === 'PUT') {
      await route.fulfill({
        status: 403,
        json: { error: 'Local-only write.' },
      });
    } else {
      await route.continue();
    }
  });
  await card.getByRole('button', { name: '已排期', exact: true }).click();
  await expect(card.getByRole('alert')).toHaveText(
    '编辑权限已失效，请重新解锁后重试。',
  );
  await expect(page.getByRole('button', { name: '只读 · 解锁' })).toBeVisible();
});

test('keeps the passcode available to retry when saving the session fails', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: '只读 · 解锁' }).click();
  const input = page.getByLabel('编辑口令');
  await page.route(
    '**/api/edit-session',
    (route) => route.fulfill({ status: 503, json: {} }),
    { times: 1 },
  );
  await input.fill('9527');
  await input.press('Enter');
  await expect(page.getByRole('alert')).toHaveText(
    '管理器暂时无法保存登录状态，请稍后重试。',
  );
  await expect(input).toHaveValue('9527');
  await expect(input).toBeFocused();
  await input.press('Enter');
  await expect(page.getByLabel('编辑口令')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '只读 · 解锁' })).toHaveCount(
    0,
  );
});

test('reports a status conflict and prevents concurrent status changes', async ({
  page,
}) => {
  await page.request.post('/api/edit-session', { data: { passcode: '9527' } });
  await page.goto('/');
  const card = page.locator('.requirement-card').first();
  let release: (() => void) | undefined;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/requirements/*', async (route) => {
    if (route.request().method() === 'PUT') {
      await pending;
      await route.fulfill({ status: 409, json: { error: 'Conflict' } });
    } else {
      await route.continue();
    }
  });
  await card.getByRole('button', { name: '已排期', exact: true }).click();
  await expect(
    card.getByRole('button', { name: '已上线', exact: true }),
  ).toBeDisabled();
  release?.();
  await expect(card.getByRole('alert')).toContainText(
    '需求已被其他窗口或 Codex 更新',
  );
  await expect(
    card.getByRole('button', { name: '已排期', exact: true }),
  ).toBeEnabled();
});

test('keeps renewed editing access when an older write returns 403', async ({
  page,
}) => {
  await page.request.post('/api/edit-session', { data: { passcode: '9527' } });
  await page.goto('/');
  const card = page.locator('.requirement-card').first();
  let release: (() => void) | undefined;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/requirements/*', async (route) => {
    if (route.request().method() === 'PUT') {
      await pending;
      await route.fulfill({ status: 403, json: { error: 'Expired session' } });
    } else {
      await route.continue();
    }
  });
  await card.getByRole('button', { name: '已排期', exact: true }).click();
  await page.locator('.navigator-heading').click();
  await page.getByLabel('编辑口令').fill('9527');
  await expect(page.getByRole('dialog', { name: '进入编辑状态' })).toHaveCount(
    0,
  );
  await expect(page.getByLabel('编辑口令')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '只读 · 解锁' })).toHaveCount(
    0,
  );
  release?.();
  await expect(card.getByRole('alert')).toHaveText(
    '保存需求状态未完成，编辑权限已更新，请重试。',
  );
  await expect(page.getByRole('button', { name: '只读 · 解锁' })).toHaveCount(
    0,
  );
  await expect(
    card.getByRole('button', { name: '已排期', exact: true }),
  ).toBeEnabled();
});

test('keeps access discovered by refresh when an older write returns 403', async ({
  page,
}) => {
  await page.request.post('/api/edit-session', { data: { passcode: '9527' } });
  await page.goto('/');
  const card = page.locator('.requirement-card').first();
  let release: (() => void) | undefined;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/requirements/*', async (route) => {
    if (route.request().method() === 'PUT') {
      await pending;
      await route.fulfill({ status: 403, json: { error: 'Expired session' } });
    } else {
      await route.continue();
    }
  });
  await card.getByRole('button', { name: '已排期', exact: true }).click();
  await page.getByRole('button', { name: '刷新扫描', exact: true }).click();
  await expect(
    page.getByRole('button', { name: '刷新扫描', exact: true }),
  ).toBeEnabled();
  release?.();
  await expect(card.getByRole('alert')).toContainText('编辑权限已更新');
  await expect(page.getByRole('button', { name: '只读 · 解锁' })).toHaveCount(
    0,
  );
});

test('applies current permission even when index data is older', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: '只读 · 解锁' })).toBeVisible();
  await page.request.post('/api/edit-session', { data: { passcode: '9527' } });
  await page.route('**/api/refresh', async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.snapshotVersion = -1;
    await route.fulfill({ response, json: data });
  });
  await page.getByRole('button', { name: '刷新扫描', exact: true }).click();
  await expect(page.getByRole('button', { name: '只读 · 解锁' })).toHaveCount(
    0,
  );
  await expect(page.locator('.requirement-card').first()).toBeVisible();
});
