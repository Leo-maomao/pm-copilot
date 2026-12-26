// This fixture is local to the draft; no workspace data, requests or writes.
const projects = [
  {
    title: '电商交易平台',
    icon: 'bag',
    requirements: [
      {
        title: '退款流程优化',
        summary: '让用户从订单详情发起退款、确认申请结果，并随时查看处理进度。',
        phases: [
          {
            title: '主流程',
            description: '从订单详情到退款进度',
            pages: [
              {
                title: '订单详情',
                state: '退款入口',
                screen: 'order',
                rules: [
                  ['入口', '已支付且支持退款的订单，显示「申请退款」。'],
                  ['操作', '点击后进入申请页，带入当前商品及可退金额。'],
                ],
                next: '进入退款申请',
              },
              {
                title: '退款申请',
                state: '填写申请',
                screen: 'form',
                rules: [
                  [
                    '金额',
                    '默认填入可退金额，只能提交大于 ¥0 且不超过可退金额的金额。',
                  ],
                  ['提交', '退款原因必填，说明选填。提交期间不可重复点击。'],
                ],
                next: '提交后查看结果',
              },
              {
                title: '提交成功',
                state: '成功反馈',
                screen: 'success',
                rules: [
                  ['反馈', '显示已提交和申请编号，不暗示退款已经到账。'],
                  ['去向', '「查看进度」进入进度页，也可返回订单详情。'],
                ],
                next: '查看退款进度',
              },
              {
                title: '退款进度',
                state: '处理中',
                screen: 'progress',
                rules: [
                  ['进度', '按时间展示处理节点，标记当前阶段。'],
                  ['到账', '仅到账后显示实际到账时间及退款去向。'],
                ],
              },
            ],
          },
          {
            title: '异常与边界',
            description: '金额不符、提交失败和订单不再可退',
            pages: [
              {
                title: '退款申请',
                state: '金额超限',
                screen: 'amount-error',
                rules: [
                  ['校验', '金额超过 ¥299.00，金额栏就地提示当前可退上限。'],
                  ['恢复', '保留原因和说明；金额改到有效区间后恢复提交。'],
                ],
              },
              {
                title: '退款申请',
                state: '提交失败',
                screen: 'submit-error',
                rules: [
                  ['反馈', '本次未能提交时展示失败提示，不进入成功页。'],
                  ['恢复', '保留已填内容，允许用户重新提交。'],
                ],
              },
              {
                title: '订单详情',
                state: '不可退款',
                screen: 'unavailable',
                rules: [
                  ['入口', '订单不再支持退款时，不展示申请按钮。'],
                  ['反馈', '说明无法退款的具体原因，避免只显示禁用按钮。'],
                ],
              },
            ],
          },
        ],
      },
      {
        title: '物流进度展示',
        summary: '从订单详情查看包裹位置和最近一条物流更新。',
        phases: [
          {
            title: '查看物流',
            description: '查询入口和物流动态',
            pages: [
              {
                title: '订单详情',
                state: '已发货',
                screen: 'shipping-order',
                rules: [['入口', '订单发货后展示「查看物流」。']],
                next: '查看物流详情',
              },
              {
                title: '物流详情',
                state: '运输中',
                screen: 'shipping',
                rules: [
                  ['动态', '最新物流动态置顶，并显示更新的日期时间。'],
                  ['缺失', '暂无更新时，保留运单号并提示稍后再查看。'],
                ],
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
        summary: '让会员看清到期时间，并在需要时找到续费入口。',
        phases: [
          {
            title: '查看与续费',
            description: '确认权益有效期，了解续费方案',
            pages: [
              {
                title: '会员首页',
                state: '即将到期',
                screen: 'member',
                rules: [['提醒', '距离到期 7 天内展示到期提醒及有效期。']],
                next: '查看续费方案',
              },
              {
                title: '会员续费',
                state: '确认方案',
                screen: 'renew',
                rules: [
                  ['展示', '展示续费周期、价格及续费后的有效期。'],
                  ['边界', '本原型仅展示确认页，不发起支付。'],
                ],
              },
            ],
          },
        ],
      },
    ],
  },
];

const iconPaths = {
  panel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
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
    case 'shipping-order': {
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
    case 'shipping':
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

function prototype(page, decorative = true) {
  const [title, body] = screenContent(page.screen);
  return `<div class="prototype-stage" ${decorative ? 'aria-hidden="true"' : `role="img" aria-label="${escapeText(page.title)}，${escapeText(page.state)}：手机页面静态示意。页面控件不可操作。"`}>
    <div class="mini-phone"><div class="mini-status"><b>9:41</b><span class="mini-signal"><i></i><i></i><i></i></span></div><div class="mini-nav">${icon('back')}<b>${title}</b></div><div class="mini-body">${body}</div></div>
  </div>`;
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
const frame = get('board-frame');
const library = get('library-dialog');
const pageDialog = get('page-dialog');
let projectIndex = 0;
let requirementIndex = 0;
let pageIndex = 0;
let pages = [];
let zoom = 100;
const minZoom = 70;
const maxZoom = 130;

function number(index) {
  return String(index + 1).padStart(2, '0');
}

function ruleNote(page, heading = 'h4') {
  return `<div class="rule-note"><${heading} class="rule-title">${icon('note')}逻辑规则</${heading}><ul>${page.rules.map(([label, text]) => `<li><b>${escapeText(label)}</b><span>${escapeText(text)}</span></li>`).join('')}</ul></div>`;
}

function pageCard(page, index) {
  return `<li class="page-card"><article aria-labelledby="card-title-${index}">
    <header class="card-head"><span class="page-index">${number(index)}</span><h3 id="card-title-${index}">${escapeText(page.title)}</h3><span class="page-state">${escapeText(page.state)}</span></header>
    <button type="button" class="preview-button" data-page="${index}" aria-haspopup="dialog" aria-label="放大查看：${escapeText(page.title)}（${escapeText(page.state)}）">${prototype(page)}<span class="expand-icon">${icon('expand')}</span></button>
    ${ruleNote(page)}${page.next ? `<div class="page-next">${icon('arrow')}<span>${escapeText(page.next)}</span></div>` : ''}
  </article></li>`;
}

function renderBoard() {
  const project = projects[projectIndex];
  const requirement = project.requirements[requirementIndex];
  pages = requirement.phases.flatMap((phase) =>
    phase.pages.map((page) => ({ ...page, phase: phase.title })),
  );
  overview.innerHTML = `<div class="overview-path">${icon(project.icon)}<span>${escapeText(project.title)}</span>${icon('chevron')}<span>需求文档</span></div>
    <div class="overview-row"><div><h1>${escapeText(requirement.title)}</h1><p>${escapeText(requirement.summary)}</p></div>
    <div class="overview-meta"><div class="overview-count">${icon('layers')}<span>${requirement.phases.length} 个流程分组</span><i></i><span>${pages.length} 个页面与状态</span></div><span>模拟数据 · 静态原型</span></div></div>`;
  let offset = 0;
  board.innerHTML = requirement.phases
    .map(
      (
        phase,
        phaseIndex,
      ) => `<section class="phase" aria-labelledby="phase-${phaseIndex}">
    <header class="phase-bar"><span class="phase-index">${number(phaseIndex)}</span><h2 id="phase-${phaseIndex}">${escapeText(phase.title)}</h2><p>${escapeText(phase.description)}</p><span class="phase-count">${phase.pages.length} 屏</span></header>
    <ol class="page-grid" start="${offset + 1}">${phase.pages.map((page) => pageCard(page, offset++)).join('')}</ol>
  </section>`,
    )
    .join('');
}

function renderLibrary() {
  const project = projects[projectIndex];
  get('library-content').innerHTML =
    `<section><h3>项目 <span>${projects.length}</span></h3><ul>${projects.map((item, index) => `<li><button type="button" data-project="${index}" aria-pressed="${index === projectIndex}">${icon(item.icon)}<span>${escapeText(item.title)}</span>${icon('chevron')}</button></li>`).join('')}</ul></section>
    <section><h3>当前项目的需求 <span>${project.requirements.length}</span></h3><ul>${project.requirements.map((item, index) => `<li><button type="button" data-requirement="${index}" ${index === requirementIndex ? 'aria-current="true"' : ''}>${icon('file')}<span>${escapeText(item.title)}</span>${index === requirementIndex ? icon('check') : icon('chevron')}</button></li>`).join('')}</ul></section>`;
}

function renderDetail() {
  const page = pages[pageIndex];
  get('detail-location').textContent =
    `页面 ${number(pageIndex)} / ${page.phase}`;
  get('page-dialog-title').textContent = `${page.title} · ${page.state}`;
  get('detail-content').innerHTML =
    `${prototype(page, false)}<section class="detail-rules" aria-label="页面说明">${ruleNote(page, 'h3')}${page.next ? `<p class="page-next">${icon('arrow')}${escapeText(page.next)}</p>` : ''}<p class="detail-note">静态原型，用于说明页面布局与状态。</p></section>`;
  get('detail-count').textContent = `${pageIndex + 1} / ${pages.length}`;
  get('previous-page').disabled = pageIndex === 0;
  get('next-page').disabled = pageIndex === pages.length - 1;
}

function setZoom(value) {
  zoom = Math.max(minZoom, Math.min(maxZoom, value));
  board.style.setProperty('--zoom', `${zoom}%`);
  get('zoom-level').textContent = `${zoom}%`;
  get('zoom-out').disabled = zoom === minZoom;
  get('zoom-in').disabled = zoom === maxZoom;
}

for (const target of document.querySelectorAll('[data-icon]')) {
  target.innerHTML = icon(target.dataset.icon);
}
for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => get(button.dataset.close).close());
}
for (const dialog of [library, pageDialog]) {
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
}
get('open-library').addEventListener('click', () => {
  renderLibrary();
  library.showModal();
});
get('library-content').addEventListener('click', (event) => {
  const trigger = event.target.closest('button');
  if (!trigger) return;
  if (trigger.dataset.project !== undefined) {
    const selected = Number(trigger.dataset.project);
    if (selected === projectIndex) return;
    projectIndex = selected;
    requirementIndex = 0;
    renderBoard();
    renderLibrary();
    library.querySelector(`[data-project="${projectIndex}"]`).focus();
    get('main').scrollTop = 0;
    frame.scrollLeft = 0;
  } else if (trigger.dataset.requirement !== undefined) {
    const selected = Number(trigger.dataset.requirement);
    if (selected !== requirementIndex) {
      requirementIndex = selected;
      renderBoard();
      get('main').scrollTop = 0;
      frame.scrollLeft = 0;
    }
    library.close();
  }
});
board.addEventListener('click', (event) => {
  const trigger = event.target.closest('[data-page]');
  if (!trigger) return;
  pageIndex = Number(trigger.dataset.page);
  renderDetail();
  pageDialog.showModal();
});
for (const [id, shift] of [
  ['previous-page', -1],
  ['next-page', 1],
]) {
  get(id).addEventListener('click', () => {
    pageIndex += shift;
    renderDetail();
    if (get(id).disabled)
      get(shift > 0 ? 'previous-page' : 'next-page').focus();
  });
}
get('zoom-out').addEventListener('click', () => setZoom(zoom - 10));
get('zoom-in').addEventListener('click', () => setZoom(zoom + 10));
get('zoom-fit').addEventListener('click', () => {
  const minimumWidth = Number.parseFloat(getComputedStyle(board).minWidth);
  setZoom(
    minimumWidth > frame.clientWidth
      ? Math.floor((frame.clientWidth / minimumWidth) * 100)
      : 100,
  );
  frame.scrollLeft = 0;
});

renderBoard();
setZoom(100);
