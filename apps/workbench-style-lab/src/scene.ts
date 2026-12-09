export const documents = [
  {
    id: 'checkout',
    title: '订单结算体验优化',
    category: '需求文档',
    content: `<h1>订单结算体验优化</h1>
<p>让用户在提交订单前，清楚知道需要支付多少、优惠来自哪里。</p>
<h2>背景与目标</h2>
<p>当前结算页将优惠信息分散在多个位置，用户需要反复确认实付金额。本次统一费用展示，并补全优惠不可用时的解释。</p>
<h2>核心交互</h2>
<ol><li>进入结算页后，默认使用当前订单可用的最优优惠。</li><li>费用明细始终展示商品金额、运费、优惠与实付款。</li><li>更换地址导致运费变化时，重新计算并提示差额。</li></ol>
<h2>状态与处理</h2>
<table><tbody><tr><th>场景</th><th>用户看到</th><th>可执行操作</th></tr><tr><td>优惠可用</td><td>已优惠 ¥ 30</td><td>更换优惠</td></tr><tr><td>优惠失效</td><td>说明不可用原因</td><td>重新选择</td></tr><tr><td>价格变化</td><td>更新后的费用明细</td><td>确认后提交</td></tr></tbody></table>
<h2>验收标准</h2><ul><li>费用计算结果与明细一致。</li><li>优惠失效后保留已填写的信息。</li><li>提交过程中避免重复创建订单。</li></ul>`,
  },
  {
    id: 'research',
    title: '结算流程用户访谈',
    category: '调研记录',
    content:
      '<h1>结算流程用户访谈</h1><p>围绕下单前的价格确认，记录用户对优惠和运费信息的理解过程。</p><h2>共同反馈</h2><p>用户希望在下单前一次看清优惠和运费，避免返回购物车重新计算。</p><h2>待验证问题</h2><ul><li>是否需要默认展开全部费用明细？</li><li>优惠不可用时，原因说明应放在哪里？</li></ul>',
  },
  {
    id: 'decision',
    title: '优惠选择规则',
    category: '业务决策',
    content:
      '<h1>优惠选择规则</h1><p>明确订单结算时优惠券的默认选择方式及失效后的处理规则。</p><h2>已确认规则</h2><p>默认选择符合当前订单条件且优惠金额最高的优惠券。同额时优先使用即将到期的优惠券。</p><h2>异常处理</h2><p>订单内容发生变化后重新校验，失效时展示原因并允许用户重新选择。</p>',
  },
];

export const projects = [
  { value: 'commerce', label: '拾物商城' },
  { value: 'workspace', label: '协作工作台' },
];

export const variants = {
  review: {
    name: '并行评审',
    direction: '三栏并排',
    detail: '资料导航固定在左侧，文档、会话、原型在同一工作区并排展开。',
    coverage: '共享同一套现有控件、会话状态、编辑动作与原型交互。',
    cost: '并排关系便于同时核对内容，但三个主面板都需要足够宽度。',
    source: 'https://linear.app/',
  },
  document: {
    name: '文档主线',
    direction: '编辑区优先',
    detail: '文档占据主区域，会话与原型收纳在右侧上下文栏，可单独调整。',
    coverage: '资料、编辑器、会话和原型继续使用共享业务组件与真实操作。',
    cost: '长文阅读空间更稳定，右侧上下文需要在较窄区域内保持可用。',
    source: 'https://www.notion.so/product',
  },
  dock: {
    name: '上下分区',
    direction: '上下工作区',
    detail: '文档保持完整上层画布，会话与原型并排停靠在下方工作区。',
    coverage: '复用已有可拖动面板与各区交互，不复制独立的业务控件。',
    cost: '适合同时查看会话和原型，正文与下方工具区共享垂直空间。',
    source: 'https://code.visualstudio.com/docs/getstarted/userinterface',
  },
};
