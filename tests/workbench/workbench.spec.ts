import { expect, type Page, test } from '@playwright/test';

function documentArea(page: Page) {
  return page.getByRole('region', { name: '文档', exact: true });
}

function documentTitle(page: Page) {
  return documentArea(page).getByRole('textbox', {
    name: '文档标题',
    exact: true,
  });
}

function chatArea(page: Page) {
  return page.getByRole('region', { name: 'AI 会话', exact: true });
}

function prototypeArea(page: Page) {
  return page.getByRole('region', { name: '交互原型', exact: true });
}

async function send(page: Page, prompt: string) {
  await chatArea(page).getByRole('textbox', { name: '会话消息' }).fill(prompt);
  await chatArea(page).getByRole('button', { name: '发送消息' }).click();
}

async function choose(page: Page, control: string, option: string | RegExp) {
  await page.getByRole('combobox', { name: control, exact: true }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

async function expectPageCount(page: Page, count: number) {
  const picker = page.getByRole('combobox', { name: '原型页面' });
  await picker.click();
  await expect(page.getByRole('option')).toHaveCount(count);
  await picker.press('Escape');
}

test('项目资料只呈现当前项目的安全飞书分享目录链接', async ({ page }) => {
  const publishedUrl = 'https://sample.feishu.cn/docx/doxcnExample';
  await page.route('**/api/workspace', async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.projects[0].index = { id: 'doxcnExample', url: publishedUrl };
    data.projects[1].index = {
      id: 'unsafe',
      url: 'https://sample.feishu.cn.evil.invalid/docx/unsafe',
    };
    await route.fulfill({ response, json: data });
  });
  await page.goto('/');
  const material = page.getByRole('region', { name: '项目资料' });
  const share = material.getByRole('link', { name: '项目分享目录' });
  await expect(share).toBeVisible();
  await expect(share).toHaveAttribute('href', publishedUrl);
  await expect(share).toHaveAttribute('target', '_blank');
  await expect(share).toHaveAttribute('rel', 'noreferrer');
  await page.getByRole('button', { name: '拾光预约', exact: true }).click();
  await expect(share).toHaveCount(0);
});

test('文档、会话和原型独立切换，恢复本地选择和布局', async ({ page }) => {
  await page.goto('/');
  const chat = chatArea(page);
  const prototype = prototypeArea(page);
  const title = documentTitle(page);
  await expect(title).toHaveValue('订单退款 · 一期');
  await expect(chat.getByText('退款流程改版', { exact: true })).toBeVisible();
  await expect(
    prototype.getByRole('button', { name: '运营后台' }),
  ).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: /^商业化方案 \d+$/ }).click();
  await page
    .getByRole('button', { name: '会员商业化方案', exact: true })
    .click();
  await expect(title).toHaveValue('会员商业化方案');
  await expect(chat.getByText('退款流程改版', { exact: true })).toBeVisible();

  await page
    .getByRole('button', { name: '产品规划与评审', exact: true })
    .click();
  await expect(title).toHaveValue('会员商业化方案');
  await expect(chat.getByText('产品规划与评审', { exact: true })).toBeVisible();
  await expect(
    chat.getByRole('combobox', { name: '引用项目文档' }),
  ).toHaveAttribute('data-value', '');

  await prototype.getByRole('button', { name: '微信小程序' }).click();
  await expect(
    prototype.getByRole('button', { name: '微信小程序' }),
  ).toHaveAttribute('aria-pressed', 'true');
  const separator = page.getByRole('separator', { name: '调整项目栏宽度' });
  const original = Number(await separator.getAttribute('aria-valuenow'));
  await separator.press('ArrowRight');
  await expect(separator).toHaveAttribute(
    'aria-valuenow',
    String(original + 12),
  );

  await page.getByRole('button', { name: '拾光预约', exact: true }).click();
  await expect(title).toHaveValue('项目背景');
  await page.getByRole('button', { name: '云栈商城', exact: true }).click();
  await expect(title).toHaveValue('会员商业化方案');
  await expect(
    prototype.getByRole('button', { name: '微信小程序' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(title).toHaveValue('会员商业化方案');
  await expect(chat.getByText('产品规划与评审', { exact: true })).toBeVisible();
  await expect(separator).toHaveAttribute(
    'aria-valuenow',
    String(original + 12),
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByRole('navigation', { name: '工作区面板' })
    .getByRole('button', { name: '原型' })
    .click();
  await expect(prototype).toBeVisible();
  await expect(documentArea(page)).toBeHidden();
});

test('折叠时保留至少一个工作面板，恢复面板不丢弃未保存的正文', async ({
  page,
}) => {
  await page.goto('/');
  const doc = documentArea(page);
  const draft = doc.getByRole('textbox', { name: '正文', exact: true });
  await draft.fill('保留未保存的内容');

  await doc.getByRole('button', { name: '折叠文档栏' }).click();
  const expandDocument = page.getByRole('button', { name: '展开文档' });
  await expect(expandDocument).toBeFocused();
  await chatArea(page).getByRole('button', { name: '折叠会话栏' }).click();
  await expect(
    prototypeArea(page).getByRole('button', { name: '折叠原型栏' }),
  ).toBeDisabled();
  const files = page.getByRole('complementary', { name: '项目与资料' });
  await files.getByRole('button', { name: '收起项目' }).click();
  await expect(prototypeArea(page)).toBeVisible();
  await page.getByRole('button', { name: '展开项目' }).click();
  await expandDocument.click();
  await page.getByRole('button', { name: '展开会话' }).click();
  await expect(draft).toHaveText('保留未保存的内容');

  await files.getByRole('button', { name: '收起项目' }).click();
  await page.reload();
  await page.getByRole('button', { name: '展开项目' }).click();
  await expect(files).toBeVisible();
});

const fullscreenPanels = {
  文档: documentArea,
  会话: chatArea,
  原型: prototypeArea,
};

for (const [title, getPanel] of Object.entries(fullscreenPanels)) {
  test(`${title}全屏隐藏其他面板，退出全屏恢复布局`, async ({ page }) => {
    await page.goto('/');
    const panel = getPanel(page);
    const otherPanels = Object.values(fullscreenPanels)
      .filter((getOtherPanel) => getOtherPanel !== getPanel)
      .map((getOtherPanel) => getOtherPanel(page));
    const sidebar = page.getByRole('complementary', { name: '项目与资料' });
    await panel.getByRole('button', { name: '全屏', exact: true }).click();
    await expect(panel).toBeVisible();
    for (const otherPanel of [...otherPanels, sidebar]) {
      await expect(otherPanel).toBeHidden();
    }
    await panel.getByRole('button', { name: '退出全屏', exact: true }).click();
    for (const otherPanel of [...otherPanels, sidebar]) {
      await expect(otherPanel).toBeVisible();
    }
  });
}

test('旧版仅打开项目栏的布局自动恢复，保留项目内的选中项', async ({ page }) => {
  await page.setViewportSize({ width: 1916, height: 839 });
  await page.addInitScript(() => {
    const key = 'pm-copilot.workbench.view.v1';
    if (localStorage.getItem(key) !== null) return;
    localStorage.setItem(
      key,
      JSON.stringify({
        lastProjectId: 'shop',
        layout: {
          left: 258,
          right: 490,
          docPercent: 56,
          hidden: { files: false, document: true, chat: true, prototype: true },
        },
        projects: {
          shop: {
            documentId: 'shop-business',
            conversationId: 'shop-review',
          },
        },
      }),
    );
  });
  await page.goto('/');
  const title = documentTitle(page);
  await expect(title).toHaveValue('会员商业化方案');
  await expect(
    chatArea(page).getByRole('heading', { name: '产品规划与评审' }),
  ).toBeVisible();
  await expect(prototypeArea(page)).toBeVisible();
  const sidebar = page.getByRole('complementary', { name: '项目与资料' });
  await expect(sidebar).toBeVisible();
  await expect(
    sidebar.getByRole('button', { name: '会员商业化方案', exact: true }),
  ).toHaveAttribute('aria-current', 'true');
  expect((await sidebar.boundingBox())?.width).toBeLessThan(400);
  await expect(
    page.getByRole('separator', { name: '调整项目栏宽度' }),
  ).toHaveAttribute('aria-valuenow', '258');
  await expect(page.getByRole('banner').getByText('样例')).toHaveCount(0);
  await expect(chatArea(page).getByText('演示', { exact: true })).toHaveCount(
    0,
  );
  await expect(
    chatArea(page).getByRole('button', { name: /未连接模型/ }),
  ).toBeVisible();
  await page.reload();
  await expect(title).toHaveValue('会员商业化方案');
});

test('非 Web 设备整屏缩放，分辨率是真实视口并能恢复', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  await page.goto('/');
  const prototype = prototypeArea(page);
  await prototype.getByRole('button', { name: '微信小程序' }).click();
  const picker = prototype.getByRole('combobox', { name: '设备分辨率' });
  await picker.focus();
  await picker.press('ArrowDown');
  await picker.press('ArrowDown');
  await picker.press('Enter');
  await expect(picker).toHaveAttribute('data-value', 'iphone-se');
  const frame = page.locator('iframe[title="微信小程序交互原型"]');
  await expect(frame).toHaveAttribute('width', '375');
  await expect(frame).toHaveAttribute('height', '667');
  const heading = frame.contentFrame().getByRole('heading', { level: 1 });
  await expect(heading).toBeVisible();
  expect(await heading.evaluate(() => [innerWidth, innerHeight])).toEqual([
    375, 667,
  ]);
  await expect
    .poll(async () => {
      const frameBox = await frame.boundingBox();
      const slot = await prototype.locator('.preview-slot').boundingBox();
      if (!frameBox || !slot) return false;
      return (
        frameBox.y >= slot.y &&
        frameBox.y + frameBox.height <= slot.y + slot.height + 1
      );
    })
    .toBe(true);
  await page.reload();
  await expect(picker).toHaveAttribute('data-value', 'iphone-se');
  await expect(frame).toHaveAttribute('height', '667');
  await prototype.getByRole('button', { name: '运营后台' }).click();
  await prototype.getByRole('button', { name: '微信小程序' }).click();
  await expect(picker).toHaveAttribute('data-value', 'iphone-se');
  await expect(prototype.locator('iframe')).toHaveCount(1);
});

test('导入资料使用自定义文件选择控件', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '导入项目资料', exact: true }).click();
  const importer = page.getByRole('dialog', { name: '导入项目资料' });
  await expect(
    importer.getByRole('button', { name: /选择本地文件/ }),
  ).toBeVisible();
  const fileInput = importer.locator('input[type=file]');
  await expect(fileInput).toBeHidden();
  await fileInput.setInputFiles({
    name: '测试资料.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('# 测试资料\n\n从本地导入。'),
  });
  await expect(
    importer.getByText('测试资料.md', { exact: true }),
  ).toBeVisible();
  await expect(
    importer.getByRole('button', { name: '导入资料' }),
  ).toBeEnabled();
});

test('已有项目：真实预览还原、确认基线、开始退款迭代', async ({ page }) => {
  await page.goto('/');
  const chat = chatArea(page);
  const prototype = prototypeArea(page);
  await send(page, '先还原订单现状');
  await expect(chat.getByText('等待你的确认')).toBeVisible();
  await expectPageCount(page, 2);
  const iframe = page.locator('iframe[title="运营后台交互原型"]');
  const frame = iframe.contentFrame();
  const detailLink = frame.getByRole('link', { name: '订单详情', exact: true });
  await expect(detailLink).toBeVisible();
  // Playwright maps iframe offsets without the CSS scale applied by the preview.
  // Use real hit-test coordinates to verify an actual click at reduced size.
  const frameBox = await iframe.boundingBox();
  const linkCenter = await detailLink.evaluate((link) => {
    const box = link.getBoundingClientRect();
    return {
      x: (box.left + box.width / 2) / window.innerWidth,
      y: (box.top + box.height / 2) / window.innerHeight,
    };
  });
  if (!frameBox) throw new Error('预览尚未显示');
  await page.mouse.click(
    frameBox.x + frameBox.width * linkCenter.x,
    frameBox.y + frameBox.height * linkCenter.y,
  );
  await expect(frame.getByRole('heading', { name: '订单详情' })).toBeVisible();
  await expect(
    prototype.getByRole('combobox', { name: '原型页面' }),
  ).toHaveAttribute('data-value', 'order-detail');
  await send(page, '确认现状，保留一份订单流程基线。');
  await expect(chat.getByText(/现状已确认并保留/)).toBeVisible();
  await send(page, '在已确认的原型上增加退款流程。');
  await expect(chat.getByText(/已在原有订单流程上加入退款/)).toBeVisible();
  await expectPageCount(page, 4);
  await expect(
    prototype.getByRole('combobox', { name: '原型页面' }),
  ).toHaveAttribute('data-value', 'order-detail');
  await expect(
    prototype.getByRole('button', { name: '原型版本历史' }),
  ).toHaveCount(0);
});

test('全新项目：先确认方案，再生成原型与一份带截图的需求', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '拾光预约', exact: true }).click();
  const chat = chatArea(page);
  const prototype = prototypeArea(page);
  const doc = documentArea(page);
  await expect(prototype.getByText('还没有可预览的原型')).toBeVisible();
  await send(page, '规划一个摄影工作室到店预约项目的 MVP。');
  await expect(chat.getByText('等待你的确认')).toBeVisible();
  await expect(prototype.getByText('还没有可预览的原型')).toBeVisible();
  await send(page, '确认方案：MVP 范围、核心流程和主页面。');
  await expect(chat.getByText(/已按确认的方向生成预约原型/)).toBeVisible();
  await choose(page, '设备分辨率', /iPhone SE/);
  await choose(page, '原型页面', '选择时间');
  const frame = page.frameLocator('iframe[title="移动端交互原型"]');
  const back = frame.getByRole('link', { name: '返回项目' });
  await expect(back).toBeVisible();
  expect(
    await back.evaluate(
      (link) => link.getBoundingClientRect().bottom <= innerHeight,
    ),
  ).toBe(true);
  await choose(page, '演示状态', '已约满');
  await expect(
    frame.getByText('当前演示场景下没有可操作的记录。'),
  ).toBeVisible();
  await expect(frame.getByRole('link', { name: '确认预约' })).toHaveCount(0);
  await choose(page, '演示状态', '默认状态');
  await frame.getByRole('link', { name: '确认预约' }).press('Enter');
  await expect(frame.getByRole('heading', { name: '预约成功' })).toBeVisible();
  await expect(
    prototype.getByRole('combobox', { name: '原型页面' }),
  ).toHaveAttribute('data-value', 'confirmation');
  await send(page, '把预约流程整理成需求。');
  await expect(
    chat.getByRole('button', { name: '摄影预约 · 首版' }),
  ).toBeVisible({ timeout: 15_000 });
  const title = documentTitle(page);
  await expect(title).toHaveValue('项目背景');
  await chat.getByRole('button', { name: '摄影预约 · 首版' }).click();
  await expect(title).toHaveValue('摄影预约 · 首版');
  await expect(doc.getByRole('img', { name: '原型演示' })).toBeVisible();
  await doc.getByRole('button', { name: '发布预览', exact: true }).click();
  const publication = page.getByRole('dialog', { name: '发布到飞书' });
  await expect(publication.getByText('飞书未连接，仅预览')).toBeVisible();
  await publication.getByLabel('本次业务变化').fill('已约满时可以返回重选');
  await expect(
    publication
      .getByRole('region', { name: '正文发布预览' })
      .getByText(/已约满时可以返回重选/),
  ).toBeVisible();
  await expect(
    publication.getByRole('button', { name: '确认发布' }),
  ).toBeDisabled();
});
