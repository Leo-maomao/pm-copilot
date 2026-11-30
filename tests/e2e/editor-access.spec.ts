import { expect, test } from '@playwright/test';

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
