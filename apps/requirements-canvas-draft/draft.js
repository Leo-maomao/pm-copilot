// This fixture is local to the draft; no workspace data, requests or writes.
const projects = [
  {
    title: '电商交易平台',
    icon: 'bag',
    requirements: [
      {
        title: '退款流程优化',
        description: '用户可以从订单详情提交退款申请，并查看处理结果。',
        pages: [
          {
            title: '订单详情',
            screen: 'order',
            states: [
              {
                name: '可申请退款',
                screen: 'order',
                rules: `一、退款入口\n  1. 已支付且支持退款的订单显示「申请退款」。\n    1.1 点击后进入退款申请，并带入当前商品和可退金额。\n二、不可退款\n  1. 订单超过售后期限时隐藏退款入口。\n    1.1 页面说明无法退款的原因。`,
              },
            ],
          },
          {
            title: '退款申请',
            screen: 'form',
            states: [
              {
                name: '填写申请',
                screen: 'form',
                rules: `一、退款信息\n  1. 退款金额默认等于可退金额，且不能超过上限。\n    1.1 金额必须大于 ¥0。\n  2. 退款原因必填，补充说明选填。\n二、金额超限\n  1. 金额超过 ¥299 时在金额下方提示上限。\n    1.1 保留原因和说明，金额修正后允许提交。\n三、提交失败\n  1. 提交失败时显示提示，不进入成功页。\n    1.1 保留已填写内容，允许重新提交。`,
              },
            ],
          },
          {
            title: '申请结果',
            screen: 'success',
            states: [
              {
                name: '提交成功',
                screen: 'success',
                rules: `一、成功反馈\n  1. 展示申请编号与提交成功状态。\n    1.1 不提示退款已到账。\n  2. 「查看进度」进入退款进度。`,
              },
              {
                name: '审核处理中',
                screen: 'progress',
                rules: `一、处理进度\n  1. 按时间展示处理节点并标记当前阶段。\n    1.1 未完成时说明当前等待谁处理。\n  2. 退款到账后显示到账时间和退款去向。`,
              },
            ],
          },
        ],
      },
      {
        title: '物流进度展示',
        description: '从订单详情查看包裹位置与最新物流动态。',
        pages: [
          {
            title: '订单详情',
            screen: 'shipping-order',
            states: [
              {
                name: '已发货',
                screen: 'shipping-order',
                rules: `一、查看入口\n  1. 订单发货后显示「查看物流」。\n    1.1 点击后打开物流详情。`,
              },
            ],
          },
          {
            title: '物流详情',
            screen: 'shipping',
            states: [
              {
                name: '运输中',
                screen: 'shipping',
                rules: `一、物流动态\n  1. 最新一条物流动态置顶。\n    1.1 同时显示更新时间和运单号。\n二、暂无动态\n  1. 暂无更新时提示用户稍后查看。`,
              },
            ],
          },
        ],
      },
    ],
  },
  {
    title: '会员中心',
    icon: 'person',
    requirements: [
      {
        title: '会员到期提醒',
        description: '在会员即将到期时展示有效期和续费方案入口。',
        pages: [
          {
            title: '会员首页',
            screen: 'member',
            states: [
              {
                name: '即将到期',
                screen: 'member',
                rules: `一、到期提醒\n  1. 会员到期前 7 天展示提醒和有效期。\n    1.1 从提醒入口可进入续费方案。`,
              },
            ],
          },
          {
            title: '会员续费',
            screen: 'renew',
            states: [
              {
                name: '确认方案',
                screen: 'renew',
                rules: `一、方案信息\n  1. 展示续费周期、价格和续费后的有效期。\n    1.1 当前草稿不发起支付。`,
              },
            ],
          },
        ],
      },
    ],
  },
  ...[
    '增长实验平台',
    '商家运营后台',
    '内容创作工具',
    '履约与仓储',
    '广告投放系统',
    '客服服务平台',
    '数据洞察中心',
    '账号与权限',
  ].map((title, index) => ({
    title,
    icon: index % 2 === 0 ? 'bag' : 'person',
    requirements: [
      {
        title: [
          '新手引导优化',
          '订单批量处理',
          '内容草稿恢复',
          '库存预警策略',
          '推广计划创建',
          '服务工单升级',
          '经营数据概览',
          '成员角色管理',
        ][index],
        description: '优化核心操作路径，明确页面反馈和业务边界。',
        pages: [
          {
            title: '操作页面',
            screen: index % 2 === 0 ? 'form' : 'order',
            states: [
              {
                name: '默认状态',
                screen: index % 2 === 0 ? 'form' : 'order',
                rules: `一、页面规则\n  1. 核心信息保持清晰可见。\n    1.1 提交操作提供明确的反馈。`,
              },
            ],
          },
        ],
      },
    ],
  })),
];

const iconPaths = {
  panel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  hand: '<path d="M8 13V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-5a1.5 1.5 0 0 1 3 0v6-3a1.5 1.5 0 0 1 3 0v5a7 7 0 0 1-7 7h-1a5 5 0 0 1-4-2l-4-5a1.6 1.6 0 0 1 2.4-2.1L8 13Z"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M5 12h14m-7-7v14"/>',
  fit: '<path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4"/><rect x="8" y="8" width="8" height="8" rx="1"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  back: '<path d="m15 6-6 6 6 6"/>',
  expand: '<path d="M14 4h6v6M4 14v6h6m10-16-6 6M4 20l6-6"/>',
  note: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8l6-6V5a2 2 0 0 0-2-2h-4Zm0 18v-6h6M8 8h8m-8 4h5"/>',
  bag: '<path d="M5 7h14l2 14H3L5 7Zm4 0V6a3 3 0 0 1 6 0v1"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 4h.01"/>',
  file: '<path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10Zm0 0v7h7M8 14h8m-8 3h5"/>',
};

function icon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name]}</svg>`;
}

const product = `<div class="mini-product"><div class="product-art"><svg viewBox="0 0 48 48" fill="none" aria-hidden="true"><circle cx="24" cy="24" r="20" fill="#dfe7ff"/><path d="M13 27v-5a11 11 0 0 1 22 0v5" stroke="#535d9e" stroke-width="3.5"/><rect x="11" y="24" width="9" height="12" rx="4" fill="#737cbd"/><rect x="28" y="24" width="9" height="12" rx="4" fill="#737cbd"/></svg></div><div><b>Airwave 无线降噪耳机</b><small>雾灰色 × 1</small></div></div>`;
const miniAction = (text, variant = '') =>
  `<span class="mini-action ${variant}">${text}</span>`;
const miniRow = (label, value) =>
  `<div class="mini-row"><span>${label}</span><b>${value}</b></div>`;

function refundForm(screen) {
  const amountError = screen === 'amount-error';
  const submitError = screen === 'submit-error';
  return `<div class="mini-box mini-form">
    <div><span>退款金额</span><div class="mini-input ${amountError ? 'mini-invalid' : ''}"><b>¥ ${amountError ? '329.00' : '299.00'}</b></div>${amountError ? '<small class="mini-error">不能超过可退金额 ¥299.00</small>' : '<small>最高可退 ¥299.00</small>'}</div>
    <div><span>退款原因</span><div class="mini-input"><b>商品与描述不符</b>${icon('down')}</div></div>
    <div><span>补充说明 <small>选填</small></span><div class="mini-input mini-area">耳机颜色与页面展示不一致</div></div>
    ${submitError ? `<div class="mini-alert">${icon('alert')} 暂未提交成功，请重试</div>` : ''}
  </div>${miniAction(submitError ? '重新提交' : '提交申请', amountError ? 'mini-disabled' : '')}`;
}

function screenContent(screen) {
  switch (screen) {
    case 'order':
    case 'unavailable':
    case 'shipping-order':
    case 'shipping': {
      const unavailable = screen === 'unavailable';
      const shipping = screen === 'shipping-order';
      return [
        '订单详情',
        `<div class="mini-banner">${icon(shipping ? 'clock' : 'check')}<div><b>${shipping ? '包裹运输中' : '交易完成'}</b><small>${shipping ? '预计 12 月 28 日送达' : '商品已签收'}</small></div></div>
        <div class="mini-box">${product}${miniRow('实付款', '¥299.00')}</div>
        <div class="mini-meta">${miniRow('订单编号', '202612260081')}</div>
        ${unavailable ? '<div class="mini-alert">已超过售后申请期限</div>' : miniAction(shipping ? '查看物流' : '申请退款', 'mini-outline')}`,
      ];
    }
    case 'form':
    case 'amount-error':
    case 'submit-error':
      return ['退款申请', refundForm(screen)];
    case 'success':
      return [
        '申请结果',
        `<div class="mini-success"><span>${icon('check')}</span><b>退款申请已提交</b><small>审核结果将在退款进度中更新</small></div><div class="mini-box mini-result">${miniRow('申请编号', 'RF2026122608')}${miniRow('申请金额', '¥299.00')}</div>${miniAction('查看进度')}<div class="mini-link">返回订单详情</div>`,
      ];
    case 'progress':
      return [
        '退款进度',
        `<div class="mini-banner">${icon('clock')}<div><b>商家处理中</b><small>请留意退款进度更新</small></div></div><div class="mini-box mini-result">${miniRow('退款金额', '¥299.00')}</div><div class="mini-box mini-timeline"><div><b>商家审核</b><small>等待商家处理</small></div><div><b>提交申请</b><small>12 月 26 日 14:32</small></div></div>`,
      ];
    case 'shipping-details':
      return [
        '物流详情',
        `<div class="mini-banner">${icon('clock')}<div><b>运输中</b><small>顺丰速运 · SF113042608</small></div></div><div class="mini-box mini-timeline"><div><b>快件已到达杭州转运中心</b><small>12 月 26 日 16:20</small></div><div><b>快递员已揽收</b><small>12 月 26 日 09:10</small></div></div>`,
      ];
    case 'member':
      return [
        '会员首页',
        `<div class="mini-banner">${icon('person')}<div><b>年度会员</b><small>有效期至 2027 年 1 月 2 日</small></div></div><div class="mini-box mini-result">${miniRow('可用权益', '12 项')}${miniRow('剩余有效期', '7 天')}</div>${miniAction('查看续费方案')}`,
      ];
    case 'renew':
      return [
        '会员续费',
        `<div class="mini-banner">${icon('person')}<div><b>年度会员</b><small>续费后权益不中断</small></div></div><div class="mini-box mini-result">${miniRow('方案', '续费 1 年')}${miniRow('到期日', '2028 年 1 月 2 日')}${miniRow('应付金额', '¥99.00')}</div>${miniAction('确认续费')}`,
      ];
    default:
      throw new Error(`Unknown draft screen: ${screen}`);
  }
}

function prototype(page) {
  const [title, body] = screenContent(page.screen);
  return `<div class="prototype-stage prototype-stage--full" role="img" aria-label="${escapeText(page.title)}：${escapeText(title)}原型静态预览，页面内容不可直接编辑。"><div class="mini-phone mini-phone--full"><div class="mini-status"><b>9:41</b><span class="mini-signal"><i></i><i></i><i></i></span></div><div class="mini-nav">${icon('back')}<b>${title}</b></div><div class="mini-body">${body}</div></div></div>`;
}

function escapeText(text) {
  return text.replace(
    /[&<>"']/g,
    (value) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        value
      ],
  );
}

const get = (id) => document.getElementById(id);
const overview = get('overview');
const board = get('board');
const library = get('library');
const libraryToggle = get('library-toggle');
const libraryContent = get('library-content');
const viewport = globalThis.installBoardViewport(
  get('main'),
  get('board-world'),
  {
    input: get('zoom-level'),
    zoomIn: get('zoom-in'),
    zoomOut: get('zoom-out'),
    fit: get('zoom-fit'),
  },
);
let projectIndex = 0;
let requirementIndex = 0;
let pages = [];
let requirementSearchOpen = false;
let requirementSearchQuery = '';

function number(index) {
  return String(index + 1).padStart(2, '0');
}

function ruleMarkup(text) {
  const groups = globalThis.parseLogicRules(text);
  return groups
    .map(
      (group) =>
        `<li class="logic-group"><span class="logic-group-title">${escapeText(group.title)}</span><ol>${group.rules.map((rule, index) => `<li class="logic-rule"><div class="logic-rule-text"><span class="logic-rule-number">${index + 1}</span><span>${escapeText(rule.text)}</span></div>${rule.details.length ? `<ol>${rule.details.map((detail, detailIndex) => `<li class="logic-detail"><span class="logic-detail-number">${index + 1}.${detailIndex + 1}</span><span>${escapeText(detail)}</span></li>`).join('')}</ol>` : ''}</li>`).join('')}</ol></li>`,
    )
    .join('');
}

function pageCard(page, index) {
  const key = `page-${projectIndex}-${requirementIndex}-${index}`;
  const stateIndex = Math.min(page.activeState ?? 0, page.states.length - 1);
  const activeState = page.states[stateIndex];
  return `<article class="page-unit" aria-labelledby="${key}-title"><header class="page-unit-head"><span class="page-index">${number(index)}</span><h2 id="${key}-title">${escapeText(page.title)}</h2><span class="page-state">${page.states.length} 个状态</span></header><nav class="state-tabs" role="tablist" aria-label="${escapeText(page.title)}的页面状态">${page.states.map((state, statePosition) => `<button type="button" role="tab" data-page-state="${index}" data-state-index="${statePosition}" aria-selected="${statePosition === stateIndex}" aria-controls="${key}-panel">${escapeText(state.name)}</button>`).join('')}</nav><div id="${key}-panel" class="page-unit-content" role="tabpanel"><section class="prototype-column"><h3>页面原型 <span>静态示意，不可直接编辑</span></h3>${prototype({ ...page, screen: activeState.screen })}</section><section class="logic-column"><h3>逻辑规则</h3><ol class="logic-groups">${ruleMarkup(activeState.rules)}</ol><label class="logic-editor-label" for="${key}-rules">直接编辑规则文本</label><textarea id="${key}-rules" class="logic-editor" data-edit-rules="${index}" rows="7" spellcheck="false" aria-label="${escapeText(page.title)} · ${escapeText(activeState.name)} · 逻辑规则">${escapeText(activeState.rules)}</textarea><span class="logic-edit-status" aria-live="polite" id="${key}-status">可直接编辑；内容暂存在此草稿页面</span></section></div></article>`;
}

function renderBoard() {
  const project = projects[projectIndex];
  const requirement = project.requirements[requirementIndex];
  pages = requirement.pages;
  overview.innerHTML = `<div class="overview-path">${icon(project.icon)}<span>${escapeText(project.title)}</span>${icon('chevron')}<span>需求白板</span></div><div class="overview-row"><div><h1>${escapeText(requirement.title)}</h1><p>${escapeText(requirement.description)}</p></div><div class="overview-meta"><div class="overview-count">${icon('layers')}<span>${pages.length} 个页面</span><i></i><span>${pages.reduce((count, page) => count + page.states.length, 0)} 个页面状态</span></div><span>草稿 · 模拟数据</span></div></div>`;
  board.innerHTML = `<div class="page-units">${pages.map(pageCard).join('')}</div>`;
}

function renderLibrary() {
  const project = projects[projectIndex];
  libraryContent.innerHTML = `<section class="library-section library-section--projects"><h3>项目</h3><ul>${projects.map((item, index) => `<li><button type="button" data-project="${index}" aria-pressed="${index === projectIndex}">${icon(item.icon)}<span>${escapeText(item.title)}</span></button></li>`).join('')}</ul></section>
    <section class="library-section library-section--requirements"><div class="library-section-head"><h3>需求</h3><button class="library-search-toggle" type="button" data-requirement-search aria-label="${requirementSearchOpen ? '关闭需求搜索' : '搜索需求'}" aria-expanded="${requirementSearchOpen}" title="${requirementSearchOpen ? '关闭需求搜索' : '搜索需求'}">${icon('search')}</button></div><div class="requirement-search" ${requirementSearchOpen ? '' : 'hidden'}><input id="requirement-search-input" type="search" name="requirement-search" autocomplete="off" placeholder="搜索需求…" aria-label="搜索需求" value="${escapeText(requirementSearchQuery)}" /></div><ul id="requirement-list"></ul></section>`;
  renderRequirementList(project);
}

function renderRequirementList(project) {
  const list = get('requirement-list');
  if (!list) return;
  const query = requirementSearchQuery.trim().toLocaleLowerCase();
  const requirements = project.requirements.filter((item) =>
    item.title.toLocaleLowerCase().includes(query),
  );
  list.innerHTML = requirements.length
    ? requirements
        .map((item) => {
          const index = project.requirements.indexOf(item);
          return `<li><button type="button" data-requirement="${index}" ${index === requirementIndex ? 'aria-current="true"' : ''}>${icon('file')}<span>${escapeText(item.title)}</span></button></li>`;
        })
        .join('')
    : '<li class="requirement-empty">没有匹配的需求</li>';
}

for (const target of document.querySelectorAll('[data-icon]')) {
  target.innerHTML = icon(target.dataset.icon);
}
function toggleLibrary(expanded) {
  if (!expanded && libraryContent.contains(document.activeElement)) {
    libraryToggle.focus();
  }
  libraryToggle.setAttribute('aria-expanded', String(expanded));
  libraryContent.hidden = !expanded;
  library.classList.toggle('is-open', expanded);
}

libraryToggle.addEventListener('click', () =>
  toggleLibrary(libraryContent.hidden),
);
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || event.defaultPrevented || libraryContent.hidden)
    return;
  toggleLibrary(false);
});
libraryContent.addEventListener('click', (event) => {
  const trigger = event.target.closest('button');
  if (!trigger) return;
  if (trigger.matches('[data-requirement-search]')) {
    requirementSearchOpen = !requirementSearchOpen;
    renderLibrary();
    if (requirementSearchOpen) {
      requestAnimationFrame(() => get('requirement-search-input')?.focus());
    }
    return;
  }
  const { project, requirement } = trigger.dataset;
  if (project !== undefined && Number(project) !== projectIndex) {
    projectIndex = Number(project);
    requirementIndex = 0;
    requirementSearchOpen = false;
    requirementSearchQuery = '';
  } else if (
    requirement !== undefined &&
    Number(requirement) !== requirementIndex
  ) {
    requirementIndex = Number(requirement);
  } else {
    return;
  }
  renderBoard();
  renderLibrary();
  viewport.reset();
  const selector =
    project === undefined
      ? `[data-requirement="${requirementIndex}"]`
      : `[data-project="${projectIndex}"]`;
  libraryContent.querySelector(selector)?.focus();
});
libraryContent.addEventListener('input', (event) => {
  if (!event.target.matches('#requirement-search-input')) return;
  requirementSearchQuery = event.target.value;
  renderRequirementList(projects[projectIndex]);
});
board.addEventListener('click', (event) => {
  const tab = event.target.closest('[data-page-state]');
  if (!tab) return;
  const page = pages[Number(tab.dataset.pageState)];
  page.activeState = Number(tab.dataset.stateIndex);
  const current = tab.closest('.page-unit');
  const activeState = page.states[page.activeState];
  current.querySelectorAll('[data-page-state]').forEach((button) => {
    button.setAttribute('aria-selected', String(button === tab));
  });
  const content = current.querySelector('.page-unit-content');
  content.querySelector('.prototype-column .prototype-stage').outerHTML =
    prototype({ ...page, screen: activeState.screen });
  const editor = content.querySelector('.logic-editor');
  editor.value = activeState.rules;
  content.querySelector('.logic-groups').innerHTML = ruleMarkup(
    activeState.rules,
  );
  editor.id = `page-${projectIndex}-${requirementIndex}-${tab.dataset.pageState}-rules`;
  editor.setAttribute(
    'aria-label',
    `${page.title} · ${activeState.name} · 逻辑规则`,
  );
  content.querySelector('.logic-editor-label').htmlFor = editor.id;
  content.querySelector('.logic-edit-status').id = editor.id.replace(
    '-rules',
    '-status',
  );
});

board.addEventListener('input', (event) => {
  const editor = event.target.closest('[data-edit-rules]');
  if (!editor) return;
  const page = pages[Number(editor.dataset.editRules)];
  const activeState = page.states[page.activeState ?? 0];
  activeState.rules = editor.value;
  editor.closest('.logic-column').querySelector('.logic-groups').innerHTML =
    ruleMarkup(editor.value);
  editor
    .closest('.logic-column')
    .querySelector('.logic-edit-status').textContent =
    '规则已更新；内容暂存在此草稿页面';
});

renderLibrary();
renderBoard();
viewport.reset();
