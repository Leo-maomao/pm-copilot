import { expect, test } from '@playwright/test';

test('loads nearby figures only, reserves their space and reaches distant figures when needed', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 700 });
  const fixtureCount = 32;
  await page.route('**/api/index', async (route) => {
    const response = await route.fetch();
    const index = await response.json();
    const project = index.projects[0];
    const baseline = project.requirements[0];
    project.requirements = Array.from({ length: fixtureCount }, (_, i) => ({
      ...baseline,
      assetKey: `demo-project:lazy-figure-${i}`,
      document: {
        ...baseline.document,
        id: `lazy-figure-${i}`,
        title: `加载图示 ${i}`,
        sections: [
          {
            title: '',
            description: '图示下方的正文。',
            images: [
              {
                alt: `图示 ${i}`,
                path: `assets/image-${i}.svg`,
                width: 320,
                height: 240,
              },
            ],
          },
        ],
      },
    }));
    await route.fulfill({ response, json: index });
  });
  const requests: string[] = [];
  let releaseFirstImage: () => void = () => {};
  const firstImageGate = new Promise<void>((resolve) => {
    releaseFirstImage = resolve;
  });
  await page.route('**/api/assets/**', async (route) => {
    const path = new URL(route.request().url()).searchParams.get('path') ?? '';
    requests.push(path);
    if (path.endsWith('image-0.svg')) await firstImageGate;
    await route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><rect width="320" height="240"/></svg>',
    });
  });
  try {
    await page.goto('/');
    const firstImage = page
      .getByRole('button', { name: '查看图示：图示 0', exact: true })
      .locator('img');
    await expect(firstImage).toBeVisible();
    const readingPane = page.locator('.detail-pane');
    await expect.poll(() => requests.length).toBeGreaterThan(1);
    expect(requests.length).toBeLessThan(fixtureCount / 2);
    expect(requests).not.toContain('assets/image-31.svg');
    const before = await firstImage.boundingBox();
    if (!before) throw new Error('Figure did not reserve space.');
    expect(before.height / before.width).toBeCloseTo(240 / 320, 2);
    const nextCard = page.locator('.requirement-card').nth(1);
    const nextBefore = await nextCard.boundingBox();
    releaseFirstImage();
    await expect
      .poll(() =>
        firstImage.evaluate((image: HTMLImageElement) => image.naturalWidth),
      )
      .toBe(320);
    const nextAfter = await nextCard.boundingBox();
    expect(nextAfter?.y).toBe(nextBefore?.y);

    const farTitle = page
      .locator('.tree-item')
      .filter({ hasText: '加载图示 31' });
    await farTitle.click();
    const distantImage = page
      .getByRole('button', { name: '查看图示：图示 31', exact: true })
      .locator('img');
    await expect
      .poll(() =>
        distantImage.evaluate((image: HTMLImageElement) => image.naturalWidth),
      )
      .toBe(320);
    await expect(farTitle).toHaveAttribute('aria-current', 'true');
    await expect(
      readingPane.getByRole('heading', { name: '加载图示 31', exact: true }),
    ).toBeInViewport();
  } finally {
    releaseFirstImage();
  }
});

test('zooms around the cursor and pans from anywhere in the viewing area', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.route('**/api/index', async (route) => {
    const response = await route.fetch();
    const index = await response.json();
    index.projects[0].requirements[0].document.sections[0].images = [
      {
        alt: '流程全图',
        path: 'flow.svg',
        width: 1600,
        height: 1200,
      },
      {
        alt: '流程分支',
        path: 'branch.svg',
        width: 1600,
        height: 1200,
      },
    ];
    await route.fulfill({ response, json: index });
  });
  await page.route('**/api/assets/**', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200"><rect width="1600" height="1200"/></svg>',
    }),
  );
  await page.goto('/');
  const trigger = page.getByRole('button', { name: '查看图示：流程全图' });
  await trigger.click();
  const preview = page.getByRole('dialog', { name: '图示预览：流程全图' });
  const viewingArea = preview.getByRole('region', { name: '图示查看区域' });
  const image = preview.getByRole('img', { name: '流程全图' });
  const ratio = preview.getByRole('status');
  const zoomIn = preview.getByRole('button', { name: '放大', exact: true });
  const zoomOut = preview.getByRole('button', { name: '缩小', exact: true });
  const fit = preview.getByRole('button', { name: '适应窗口', exact: true });

  await expect(image).toBeVisible();
  await expect(ratio).toHaveText('100%');
  await expect(zoomOut).toBeDisabled();
  const fitted = await image.boundingBox();
  const viewport = await viewingArea.boundingBox();
  if (!fitted || !viewport) throw new Error('Figure preview is not visible.');
  expect(fitted.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(fitted.height).toBeLessThanOrEqual(viewport.height + 1);

  await expect(viewingArea).toHaveAccessibleDescription(/滚轮.*拖动/);
  const hint = await preview.getByText(/滚轮.*拖动/).boundingBox();
  expect((hint?.width ?? 0) * (hint?.height ?? 0)).toBeLessThanOrEqual(1);

  // Start at the left edge of the canvas, outside the fitted image.
  const blank = { x: 12, y: viewport.y + viewport.height / 2 };
  expect(blank.x).toBeLessThan(fitted.x);
  await page.mouse.click(blank.x, blank.y);
  await expect(preview).toBeVisible();
  await page.mouse.down();
  await page.mouse.move(blank.x + 90, blank.y + 60, { steps: 3 });
  await page.mouse.up();
  await expect(ratio).toHaveText('100%');
  await expect
    .poll(async () => (await image.boundingBox())?.x)
    .toBeGreaterThan(fitted.x + 80);
  await expect
    .poll(async () => (await image.boundingBox())?.y)
    .toBeGreaterThan(fitted.y + 50);
  await fit.click();
  await expect.poll(() => image.boundingBox()).toEqual(fitted);

  const cursor = {
    x: fitted.x + fitted.width * 0.6,
    y: fitted.y + fitted.height * 0.55,
  };
  await page.mouse.move(cursor.x, cursor.y);
  await page.mouse.wheel(0, -360);
  await expect(ratio).not.toHaveText('100%');
  const zoomed = await image.boundingBox();
  if (!zoomed) throw new Error('Zoomed figure is not visible.');
  expect(zoomed.width).toBeGreaterThan(fitted.width);
  expect(Math.abs(zoomed.x + zoomed.width * 0.6 - cursor.x)).toBeLessThan(2);
  expect(Math.abs(zoomed.y + zoomed.height * 0.55 - cursor.y)).toBeLessThan(2);

  await page.mouse.down();
  await page.mouse.move(cursor.x - 30, cursor.y - 30, { steps: 3 });
  await expect
    .poll(async () => (await image.boundingBox())?.x)
    .toBeLessThan(zoomed.x - 10);
  await page.mouse.move(0, 0, { steps: 5 });
  await page.mouse.up();
  await expect(preview).toBeVisible();
  // The padded clamp allows moving the image past the old edge alignment.
  await page.mouse.move(
    viewport.x + viewport.width - 12,
    viewport.y + viewport.height - 12,
  );
  await page.mouse.down();
  await page.mouse.move(0, 0, { steps: 5 });
  await page.mouse.up();
  await expect(preview).toBeVisible();
  const panned = await image.boundingBox();
  if (!panned) throw new Error('Panned figure is not visible.');
  const visibleWidth = panned.x + panned.width - viewport.x;
  const visibleHeight = panned.y + panned.height - viewport.y;
  expect(visibleWidth).toBeGreaterThanOrEqual(47);
  expect(visibleHeight).toBeGreaterThanOrEqual(47);
  expect(visibleWidth).toBeLessThan(viewport.width / 4);
  expect(visibleHeight).toBeLessThan(viewport.height / 4);

  await page.mouse.move(cursor.x, cursor.y);
  await page.mouse.wheel(0, 100);
  await expect
    .poll(async () => (await image.boundingBox())?.width)
    .toBeLessThan(panned.width);
  await expect(ratio).not.toHaveText('100%');
  await fit.click();
  await expect(ratio).toHaveText('100%');
  await expect.poll(() => image.boundingBox()).toEqual(fitted);
  await zoomIn.press('Enter');
  await expect(ratio).not.toHaveText('100%');
  await viewingArea.focus();
  await expect(viewingArea).toBeFocused();
  const centered = await image.boundingBox();
  await viewingArea.press('ArrowLeft');
  await expect.poll(() => image.boundingBox()).not.toEqual(centered);
  await zoomOut.click();
  await expect(ratio).toHaveText('100%');

  await zoomIn.click();
  await page.keyboard.press('Escape');
  await expect(preview).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await page.getByRole('button', { name: '查看图示：流程分支' }).click();
  const nextPreview = page.getByRole('dialog', { name: '图示预览：流程分支' });
  await expect(nextPreview.getByRole('status')).toHaveText('100%');
  await page.mouse.click(12, 12);
  await expect(nextPreview).toHaveCount(0);
  await page.getByRole('button', { name: '查看图示：流程分支' }).click();
  await nextPreview.getByRole('button', { name: '关闭图示预览' }).click();
  await expect(nextPreview).toHaveCount(0);
});
