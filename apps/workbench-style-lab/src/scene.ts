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
      '<h1>结算流程用户访谈</h1><p>本页为风格演示的虚构调研资料。</p><h2>共同反馈</h2><p>用户希望在下单前一次看清优惠和运费，避免返回购物车重新计算。</p><h2>待验证问题</h2><ul><li>是否需要默认展开全部费用明细？</li><li>优惠不可用时，原因说明应放在哪里？</li></ul>',
  },
  {
    id: 'decision',
    title: '优惠选择规则',
    category: '业务决策',
    content:
      '<h1>优惠选择规则</h1><p>演示决策资料，供文档切换与阅读体验比较。</p><h2>已确认规则</h2><p>默认选择符合当前订单条件且优惠金额最高的优惠券。同额时优先使用即将到期的优惠券。</p><h2>异常处理</h2><p>订单内容发生变化后重新校验，失效时展示原因并允许用户重新选择。</p>',
  },
];

export const projects = [
  { value: 'commerce', label: '拾物商城' },
  { value: 'workspace', label: '协作工作台' },
];

export const variants = {
  mantine: {
    name: 'Mantine',
    direction: '轻盈阅读',
    detail: '青绿强调色 · 舒展间距 · 文档优先',
    coverage: '官方编辑器工具栏、菜单、弹窗、选择器与 Splitter',
    cost: '中文编辑标签需要配置，业务区域通过组合实现。',
    source: 'https://mantine.dev/x/tiptap/',
  },
  antd: {
    name: 'Ant Design',
    direction: '紧凑操作',
    detail: '蓝色强调色 · 紧凑控件 · 信息密度优先',
    coverage: '官方通用组件、Splitter 与 Ant Design X 会话组件',
    cost: 'Tiptap 工具栏需要组合，主题统一由 ConfigProvider 管理。',
    source: 'https://ant.design/components/overview-cn',
  },
  radix: {
    name: 'Radix Themes',
    direction: '克制编辑',
    detail: '靛蓝强调色 · 细线分区 · 低视觉噪声',
    coverage: '官方通用组件、Tiptap 与 react-resizable-panels',
    cost: '编辑器工具栏与分隔布局需要独立成熟依赖组合。',
    source: 'https://www.radix-ui.com/themes/playground',
  },
};
