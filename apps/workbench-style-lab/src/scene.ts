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
  editorial: {
    name: '文档纸面',
    direction: '纸面编辑',
    detail:
      '参考长文编辑器的阅读表面：正文落在独立纸面上，导航与工具退到安静的外围。',
    coverage:
      '共享文档、会话与原型交互；重点改变正文容器、编辑工具和内容层次。',
    cost: '文档更适合连续阅读与精修，侧栏和会话的视觉权重更低。',
    source: 'https://www.notion.so/product',
  },
  console: {
    name: 'DSH Everforest',
    direction: 'Dark Soft 源码移植',
    detail: '采用 dsh-everforest 的 Dark Soft 调色板和 DSH 用户消息组件。',
    coverage:
      '侧栏选中行、富文本标题和表格、右对齐用户气泡采用 Everforest 样式。',
    cost: '移植范围为工作台演示的主题与组件呈现。',
    source:
      'https://github.com/FormalistBlue/dsh-everforest/tree/d9a68d8971ba7311d3e9364d50695ded3a6b5020',
  },
  studio: {
    name: '蓝图界面',
    direction: '结构与状态精确呈现',
    detail: '用清晰的边界、蓝色选中轨道和工具分类呈现编辑状态。',
    coverage:
      '共享文档、会话与原型交互；导航轨道、元数据栏、表格和状态控件表达工作结构。',
    cost: '定位与扫描效率更高，界面强调来自信息关系而不是装饰色块。',
    source: 'https://github.com/deepseek-ai/deepseek-harness',
  },
};
