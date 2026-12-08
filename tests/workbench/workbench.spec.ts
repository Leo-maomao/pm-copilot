import { expect, type Page, test } from '@playwright/test';

function documentArea(page: Page) {
  return page.getByRole('region', { name: '文档', exact: true });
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
  await page.getByRole('button', { name: '拾光预约' }).click();
  await expect(share).toHaveCount(0);
});

test('文档、会话和原型独立切换，恢复本地选择和布局', async ({ page }) => {
  await page.goto('/');
  const document = documentArea(page);
  const chat = chatArea(page);
  const prototype = prototypeArea(page);
  await expect(
    document.getByRole('heading', { name: '订单退款 · 一期' }),
  ).toBeVisible();
  await expect(chat.getByText('退款流程改版', { exact: true })).toBeVisible();
  await expect(
    prototype.getByRole('button', { name: '运营后台' }),
  ).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: '商业化方案 1' }).click();
  await page.getByRole('button', { name: '会员商业化方案' }).click();
  await expect(
    document.getByRole('heading', { name: '会员商业化方案' }),
  ).toBeVisible();
  await expect(chat.getByText('退款流程改版', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: '产品规划与评审' }).click();
  await expect(
    document.getByRole('heading', { name: '会员商业化方案' }),
  ).toBeVisible();
  await expect(chat.getByText('产品规划与评审', { exact: true })).toBeVisible();
  await expect(
    chat.getByRole('combobox', { name: '引用项目文档' }),
  ).toHaveValue('');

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

  await page.getByRole('button', { name: '拾光预约' }).click();
  await expect(
    document.getByRole('heading', { name: '项目背景' }),
  ).toBeVisible();
  await page.getByRole('button', { name: '云栈商城' }).click();
  await expect(
    document.getByRole('heading', { name: '会员商业化方案' }),
  ).toBeVisible();
  await expect(
    prototype.getByRole('button', { name: '微信小程序' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(
    document.getByRole('heading', { name: '会员商业化方案' }),
  ).toBeVisible();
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
  await expect(document).toBeHidden();
});

test('已有项目：真实预览还原、确认基线、开始退款迭代', async ({ page }) => {
  await page.goto('/');
  const chat = chatArea(page);
  const prototype = prototypeArea(page);
  await send(page, '先还原订单现状');
  await expect(chat.getByText('等待你的确认')).toBeVisible();
  await expect(
    prototype.getByRole('combobox', { name: '原型页面' }).locator('option'),
  ).toHaveCount(2);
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
  ).toHaveValue('order-detail');
  await send(page, '确认现状，保留一份订单流程基线。');
  await expect(chat.getByText(/现状已确认并保留/)).toBeVisible();
  await send(page, '在已确认的原型上增加退款流程。');
  await expect(chat.getByText(/已在原有订单流程上加入退款/)).toBeVisible();
  await expect(
    prototype.getByRole('combobox', { name: '原型页面' }).locator('option'),
  ).toHaveCount(4);
  await expect(
    prototype.getByRole('combobox', { name: '原型页面' }),
  ).toHaveValue('order-detail');
  await prototype.getByRole('button', { name: '原型版本历史' }).click();
  await prototype.getByRole('button', { name: /已确认的现状基线/ }).click();
  await expect(prototype.getByText(/历史回看/)).toBeVisible();
  await expect(
    prototype.getByRole('combobox', { name: '原型页面' }).locator('option'),
  ).toHaveCount(2);
});

test('全新项目：先确认方案，再生成原型与一份带截图的需求', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '拾光预约' }).click();
  const chat = chatArea(page);
  const prototype = prototypeArea(page);
  const doc = documentArea(page);
  await expect(prototype.getByText('还没有可预览的原型')).toBeVisible();
  await send(page, '规划一个摄影工作室到店预约项目的 MVP。');
  await expect(chat.getByText('等待你的确认')).toBeVisible();
  await expect(prototype.getByText('还没有可预览的原型')).toBeVisible();
  await send(page, '确认方案：MVP 范围、核心流程和主页面。');
  await expect(chat.getByText(/已按确认的方向生成预约原型/)).toBeVisible();
  await prototype
    .getByRole('combobox', { name: '原型页面' })
    .selectOption('reservation');
  await prototype
    .getByRole('combobox', { name: '演示状态' })
    .selectOption('已约满');
  const frame = page.frameLocator('iframe[title="移动端交互原型"]');
  await expect(
    frame.getByText('当前演示场景下没有可操作的记录。'),
  ).toBeVisible();
  await expect(frame.getByRole('link', { name: '确认预约' })).toHaveCount(0);
  await prototype.getByRole('combobox', { name: '演示状态' }).selectOption('');
  await frame.getByRole('link', { name: '确认预约' }).click();
  await expect(frame.getByRole('heading', { name: '预约成功' })).toBeVisible();
  await expect(
    prototype.getByRole('combobox', { name: '原型页面' }),
  ).toHaveValue('confirmation');
  await send(page, '把预约流程整理成需求。');
  await expect(
    chat.getByRole('button', { name: '摄影预约 · 首版' }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(doc.getByRole('heading', { name: '项目背景' })).toBeVisible();
  await chat.getByRole('button', { name: '摄影预约 · 首版' }).click();
  await expect(
    doc.getByRole('heading', { name: '摄影预约 · 首版' }),
  ).toBeVisible();
  await expect(doc.getByRole('img', { name: '原型演示' })).toBeVisible();
  await doc.getByRole('button', { name: '发布', exact: true }).click();
  const publication = page.getByRole('dialog', { name: '发布到飞书' });
  await expect(publication.getByText(/这里是本地发布预览/)).toBeVisible();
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
