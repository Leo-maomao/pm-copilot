import { expect, test } from '@playwright/test';

test('shows loading before the index arrives and supports filter keyboard navigation', async ({
  page,
}) => {
  let releaseIndex: () => void = () => {};
  const indexGate = new Promise<void>((resolve) => {
    releaseIndex = resolve;
  });
  await page.route('**/api/index', async (route) => {
    await indexGate;
    await route.continue();
  });
  await page.goto('/');
  await expect(page.getByText('正在加载需求…')).toBeVisible();
  await expect(page.getByText('未找到需求')).toHaveCount(0);
  releaseIndex();
  await expect(page.locator('.requirement-card').first()).toBeVisible();

  const filter = page.getByRole('button', { name: '筛选状态' });
  await filter.click();
  const menu = page.getByRole('menu', { name: '按状态筛选需求' });
  await expect(
    menu.getByRole('menuitemradio', { checked: true }),
  ).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitemradio').nth(1)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(filter).toBeFocused();
  await filter.click();
  await page.locator('.navigator-heading').click();
  await expect(menu).toHaveCount(0);
});

test('keeps a failed image visible and allows retry', async ({ page }) => {
  await page.route(/\/api\/(index|refresh)$/, async (route) => {
    const response = await route.fetch();
    const payload = await response.json();
    payload.projects[0].requirements[0].document.sections[0].images = [
      { alt: '测试图示', path: 'test.png' },
    ];
    await route.fulfill({ response, json: payload });
  });
  let failuresRemaining = 2;
  const imageRequests: string[] = [];
  await page.route('**/api/assets/**', async (route) => {
    imageRequests.push(route.request().url());
    if (failuresRemaining > 0) {
      failuresRemaining -= 1;
      await route.abort();
    } else {
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
          'base64',
        ),
      });
    }
  });
  await page.goto('/');
  const failure = page.locator('.requirement-image-error').first();
  await expect(failure).toBeVisible();
  await failure.getByRole('button', { name: '重试' }).click();
  await expect(failure).toBeVisible();
  await page.getByRole('button', { name: '刷新扫描' }).click();
  await expect(failure).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: '查看图示：测试图示' }),
  ).toBeVisible();
  const firstRefreshUrl = imageRequests.at(-1);
  await page.getByRole('button', { name: '刷新扫描' }).click();
  await expect.poll(() => imageRequests.at(-1)).not.toBe(firstRefreshUrl);
});

test('searches requirements by project name and status', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.requirement-card').first()).toBeVisible();
  const search = page.getByLabel('搜索需求', { exact: true });
  await search.fill('demo-project');
  await expect(page.getByRole('option').first()).toBeVisible();
  await expect(page.getByRole('option').first()).toContainText('演示需求');
  await search.fill('需求中');
  await expect(page.getByRole('option').first()).toContainText('演示需求');
  await search.fill('已上线');
  await expect(page.getByRole('option')).toHaveCount(0);
  await expect(page.getByText('未找到需求')).toBeVisible();
});

test('keeps search selection on the listbox option', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.requirement-card').first()).toBeVisible();
  const search = page.getByLabel('搜索需求', { exact: true });
  await search.fill('演示需求');
  const option = page.getByRole('option').first();
  await expect(option).toHaveJSProperty('tagName', 'BUTTON');
  await expect(option.locator('button')).toHaveCount(0);
  await search.press('ArrowDown');
  await expect(search).toBeFocused();
  await expect(search).toHaveAttribute(
    'aria-activedescendant',
    'requirement-search-result-0',
  );
  await search.press('Enter');
  await expect(search).toHaveValue('');
  await expect(page.getByRole('listbox', { name: '搜索结果' })).toHaveCount(0);
});

test('dismisses search suggestions without losing the query or focus', async ({
  page,
}) => {
  await page.clock.install();
  await page.goto('/');
  await expect(page.locator('.requirement-card').first()).toBeVisible();
  const search = page.getByRole('combobox', { name: '搜索需求' });
  const results = page.getByRole('listbox', { name: '搜索结果' });
  await search.fill('演示需求');
  await search.press('ArrowDown');
  await expect(results.getByRole('option', { selected: true })).toBeVisible();

  await search.press('Escape');
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('演示需求');
  await expect(search).not.toHaveAttribute('aria-activedescendant');
  await expect(results).toHaveCount(0);

  await search.press('ArrowDown');
  await expect(results.getByRole('option', { selected: true })).toBeVisible();
  await search.press('Tab');
  await expect(results).toHaveCount(0);
  await search.focus();
  // Cover the previous delayed blur, which could dismiss the reopened list.
  await page.clock.runFor(150);
  await expect(results.getByRole('option')).toBeVisible();
  await results.getByRole('option').click();
  await expect(search).toHaveValue('');
  await expect(results).toHaveCount(0);
});

test('respects reduced motion when jumping from the directory', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    const scrollTo = Element.prototype.scrollTo;
    Element.prototype.scrollTo = function (
      options?: ScrollToOptions | number,
      y?: number,
    ) {
      if (this.classList.contains('detail-pane')) {
        document.documentElement.dataset.treeScrollBehavior =
          typeof options === 'object' ? options.behavior : '';
      }
      Reflect.apply(
        scrollTo,
        this,
        typeof options === 'number' ? [options, y] : [options],
      );
    };
  });
  await page.goto('/');
  const entry = page.locator('.tree-item').filter({ hasText: '演示需求' });
  await entry.click();
  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-tree-scroll-behavior', 'smooth');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await entry.click();
  await expect(root).toHaveAttribute('data-tree-scroll-behavior', 'instant');
  await expect(entry).toHaveAttribute('aria-current', 'true');
});

test('ranks search by title, heading and body and jumps to the matched topic', async ({
  page,
}) => {
  await page.route('**/api/index', async (route) => {
    const response = await route.fetch();
    const payload = await response.json();
    const original = payload.projects[0].requirements[0];
    const padding = '用于确保定位前必须滚动的正文。\n\n'.repeat(30);
    const requirement = (
      id: string,
      title: string,
      status: string,
      sections: { title: string; description: string; images: [] }[],
    ) => ({
      ...original,
      assetKey: `search-fixture:${id}`,
      revision: id,
      document: { ...original.document, id, title, status, sections },
    });
    payload.projects.push({
      projectName: 'search-fixture',
      requirements: [
        requirement('body', '仅正文命中', 'planning', [
          { title: '', description: padding, images: [] },
          {
            title: '交互说明',
            description: `### 前置流程\n${padding}### 实际步骤\n${padding}在「导出校验」失败时保留当前结果。\n\n${padding}`,
            images: [],
          },
        ]),
        requirement('heading', '仅标题段命中', 'defined', [
          { title: '', description: padding, images: [] },
          { title: '导出校验说明', description: '这里是区块。', images: [] },
        ]),
        requirement('topic', '仅主题名命中', 'defined', [
          {
            title: '',
            description: '### 导出校验规则\n这里是小节。',
            images: [],
          },
        ]),
        requirement('title', '导出校验设置', 'scheduled', [
          { title: '', description: '这里是需求标题。', images: [] },
        ]),
      ],
    });
    await route.fulfill({ response, json: payload });
  });

  await page.goto('/');
  const filter = page.getByRole('button', { name: '筛选状态', exact: true });
  await filter.click();
  await page.getByRole('menuitemradio', { name: '已排期' }).click();

  const search = page.getByLabel('搜索需求', { exact: true });
  const options = page.getByRole('option');
  await search.fill('导出校验');
  await expect(options).toHaveCount(4);
  await expect(options.locator('.search-result-title')).toHaveText([
    '导出校验设置',
    '仅标题段命中',
    '仅主题名命中',
    '仅正文命中',
  ]);
  await expect(options.first().locator('.search-result-context')).toHaveCount(
    0,
  );
  await expect(options.nth(1).locator('.search-result-context')).toHaveText(
    '导出校验说明',
  );
  await expect(options.nth(2).locator('.search-result-context')).toContainText(
    '导出校验规则',
  );
  await expect(options.last().locator('.search-result-context')).toHaveText(
    '在「导出校验」失败时保留当前结果。',
  );

  await search.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  await expect(options).toHaveCount(4);
  await search.press('Enter');
  await expect(page).toHaveURL(/\/r\/search-fixture\/title$/u);
  await expect(filter).toHaveText('已排期');

  await search.fill('导出校验');
  await search.press('ArrowUp');
  await expect(search).toHaveAttribute(
    'aria-activedescendant',
    'requirement-search-result-3',
  );
  await search.press('Enter');
  await expect(search).toHaveValue('');
  await expect(filter).toHaveText('全部');
  const matchedParagraph = page.getByText(
    '在「导出校验」失败时保留当前结果。',
    {
      exact: true,
    },
  );
  await expect(page).toHaveURL(/\/r\/search-fixture\/body$/u);
  await expect(matchedParagraph).toBeFocused();
  await expect(matchedParagraph).toBeInViewport();
});

test('ignores a stale failed index request after a newer refresh succeeds', async ({
  page,
}) => {
  let failInitialIndex: () => void = () => {};
  const initialIndexGate = new Promise<void>((resolve) => {
    failInitialIndex = resolve;
  });
  let initialIndexStarted: () => void = () => {};
  const initialIndexRequest = new Promise<void>((resolve) => {
    initialIndexStarted = resolve;
  });
  let shouldHoldInitialIndex = true;
  await page.route('**/api/index', async (route) => {
    if (!shouldHoldInitialIndex) {
      await route.continue();
      return;
    }
    shouldHoldInitialIndex = false;
    initialIndexStarted();
    await initialIndexGate;
    await route.fulfill({ status: 503, body: 'stale index failure' });
  });
  await page.route('**/api/edit-session', async (route) => {
    await route.fulfill({ status: 204 });
  });

  await page.goto('/');
  await initialIndexRequest;
  await page.locator('.navigator-heading').click();
  await page.getByLabel('编辑口令').fill('9527');
  await expect(page.getByRole('dialog', { name: '进入编辑状态' })).toHaveCount(
    0,
  );
  const refresh = page.getByRole('button', { name: '刷新扫描', exact: true });
  await expect(page.locator('.requirement-card').first()).toBeVisible();
  await expect(refresh).toBeEnabled();
  failInitialIndex();
  await expect(page.getByText('无法读取本机需求索引。')).toHaveCount(0);
  await expect(refresh).toBeEnabled();
});
