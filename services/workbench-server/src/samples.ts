import type { Page, Project, Prototype } from '@pm-copilot/workbench-domain';
import { makeDoc } from './data.js';

const stamp = '2026-12-08T08:00:00.000Z';
function page(
  id: string,
  title: string,
  description: string,
  layout: Page['layout'],
  rows: [string, string][],
  actions: Page['actions'],
  states = ['正常'],
): Page {
  return {
    id,
    title,
    description,
    layout,
    fields: rows.map(([label, value]) => ({ label, value })),
    actions,
    states,
  };
}
function orderList() {
  return page(
    'orders',
    '订单管理',
    '管理交易订单和履约进度，查看订单详情。',
    'table',
    [
      ['XB-20261208-001', '林晓 · ¥329.00 · 已签收'],
      ['XB-20261208-002', '周雨 · ¥199.00 · 待发货'],
      ['XB-20261208-003', '陈宁 · ¥529.00 · 已完成'],
      ['XB-20261208-004', '顾一 · ¥79.00 · 已签收'],
    ],
    [{ label: '查看订单 XB-20261208-001', target: 'order-detail' }],
    ['正常', '无订单'],
  );
}
function orderDetail(refund: boolean) {
  return page(
    'order-detail',
    '订单详情',
    '订单 XB-20261208-001 · 云栈商城',
    'detail',
    [
      ['订单状态', '已签收'],
      ['商品', '轻量城市通勤双肩包'],
      ['订单金额', '¥329.00'],
      ['签收日期', '2026-12-04'],
      ['收货人', '林晓（模拟）'],
    ],
    [
      ...(refund ? [{ label: '申请退款', target: 'refund-form' }] : []),
      { label: '返回订单列表', target: 'orders' },
    ],
    refund ? ['可退款', '超出申请期限'] : ['已签收'],
  );
}
export function shopPrototype(refund: boolean): Prototype {
  const form = page(
    'refund-form',
    '申请退款',
    '请核对订单金额，选择退款原因后提交。',
    'form',
    [
      ['退款金额', '¥329.00'],
      ['退款原因', '商品与描述不符'],
      ['补充说明', '选填'],
    ],
    [
      { label: '提交退款申请', target: 'refund-result' },
      { label: '返回订单', target: 'order-detail' },
    ],
    ['可申请', '申请失败'],
  );
  const result = page(
    'refund-result',
    '退款进度',
    '申请已提交，预计 2 个工作日内完成审核。',
    'detail',
    [
      ['审核状态', '待审核'],
      ['退款单号', 'RF-20261208-001'],
      ['退款金额', '¥329.00'],
    ],
    [{ label: '返回订单', target: 'order-detail' }],
    ['待审核', '退款完成'],
  );
  const admin = page(
    'refund-review',
    '退款审核',
    '待审核申请为独立的后台演示场景，不依赖小程序提交。',
    'table',
    [
      ['RF-20261208-001', '林晓 · ¥329.00 · 待审核'],
      ['RF-20261208-002', '陈宁 · ¥79.00 · 已退款'],
    ],
    [{ label: '查看审核详情', target: 'review-detail' }],
    ['有待审核退款', '无待审核'],
  );
  const review = page(
    'review-detail',
    '审核详情',
    '核对退款金额与申请理由，决定是否同意。',
    'detail',
    [
      ['申请人', '林晓'],
      ['申请理由', '商品与描述不符'],
      ['申请金额', '¥329.00'],
    ],
    [
      { label: '同意退款', message: '已同意退款（模拟）' },
      { label: '驳回申请', message: '已驳回申请（模拟）' },
      { label: '返回退款审核', target: 'refund-review' },
    ],
  );
  const adminDetail = {
    ...orderDetail(false),
    actions: [
      ...(refund ? [{ label: '查看退款审核', target: 'refund-review' }] : []),
      { label: '返回订单管理', target: 'orders' },
    ],
  };
  return {
    revision: refund ? 'shop-refund-v1' : 'shop-current-v1',
    surfaces: [
      {
        id: 'admin',
        name: '运营后台',
        width: 1240,
        height: 850,
        pages: [orderList(), adminDetail, ...(refund ? [admin, review] : [])],
      },
      {
        id: 'mobile',
        name: '微信小程序',
        width: 390,
        height: 844,
        pages: [
          { ...orderList(), title: '我的订单' },
          orderDetail(refund),
          ...(refund ? [form, result] : []),
        ],
      },
    ],
  };
}
export function bookingPrototype(): Prototype {
  return {
    revision: 'booking-v1',
    surfaces: [
      {
        id: 'mobile',
        name: '移动端',
        width: 390,
        height: 844,
        pages: [
          page(
            'home',
            '拾光预约',
            '找到合适的时间，预约一次体验。',
            'dashboard',
            [
              ['随拍写真', '45 分钟 · ¥199'],
              ['个人形象照', '60 分钟 · ¥399'],
              ['双人纪念照', '90 分钟 · ¥599'],
            ],
            [{ label: '预约随拍写真', target: 'reservation' }],
          ),
          page(
            'reservation',
            '选择时间',
            '目前为模拟可约时段，不提交真实预约。',
            'form',
            [
              ['门店', '城市中心店'],
              ['可选日期', '12 月 12 日'],
              ['预约时段', '10:30'],
              ['联系电话', '填写用于演示'],
            ],
            [
              { label: '确认预约', target: 'confirmation' },
              { label: '返回项目', target: 'home' },
            ],
            ['可预约', '已约满'],
          ),
          page(
            'confirmation',
            '预约成功',
            '已为你保留以下时段。',
            'detail',
            [
              ['预约编号', 'BK-20261208-001'],
              ['到店时间', '12 月 12 日 10:30'],
            ],
            [{ label: '返回首页', target: 'home' }],
          ),
        ],
      },
    ],
  };
}
export const refundBody = `# 订单退款 · 一期

## 背景与范围
云栈商城首期支持已签收订单申请退款。先覆盖小程序申请、运营后台审核和用户查看处理进度，不加入批量退款。

## 退款条件
- 签收后 7 天内可在订单详情发起退款，第 7 天仍可申请，第 8 天起不可申请。
- 超时订单保留订单详情，提示「已超出退款申请期限」，不显示可操作的申请按钮。

## 交互与异常
1. 用户在订单详情点击「申请退款」，核对金额并选择原因。
2. 提交成功后跳转到退款进度，显示待审核；失败时提示重试并保留已填写内容。
3. 运营后台按单审核；驳回后显示处理结果及原因。

## 接口与数据
记录订单编号、签收时间、申请原因、审核状态。原型使用模拟数据，不调用业务接口。

## 变更记录
暂无发布记录。
`;
export function demoProjects(): Project[] {
  return [
    {
      id: 'shop',
      name: '云栈商城',
      description: '虚构演示项目 · 已有产品改版',
      documents: [
        makeDoc('订单退款 · 一期', '需求文档', refundBody, 'refund'),
        makeDoc(
          '产品概况',
          '项目概况',
          '# 云栈商城\n\n零售商城演示项目。小程序面向顾客，运营后台面向客服和审核人员。\n\n## 现有能力\n商品浏览、下单、履约与订单查询。退款是一期新增内容。\n',
          'shop-overview',
        ),
        makeDoc(
          '退款一期业务决策',
          '业务规则与决策',
          '# 退款一期业务决策\n\n## 首版不支持批量退款\n已确认。首期仍需逐单核对入账、理由和退款状态，避免批量处理误操作。\n',
          'shop-decisions',
        ),
        makeDoc(
          '会员商业化方案',
          '商业化方案',
          '# 会员商业化方案\n\n从会员权益和复购路径着手。该方案仅用于演示文档与会话独立查看。\n',
          'shop-business',
        ),
      ],
      conversations: [
        {
          id: 'shop-initial',
          title: '退款流程改版',
          documentId: 'refund',
          status: 'idle',
          messages: [
            {
              id: 'shop-opening',
              role: 'assistant',
              at: stamp,
              text: '这是已有产品的试用样例。你可以先让我梳理订单流程、还原现状，确认后再加入退款；也可以直接试右侧已经加载的可交互样例。',
            },
          ],
        },
        {
          id: 'shop-review',
          title: '产品规划与评审',
          status: 'idle',
          messages: [],
        },
      ],
      prototype: shopPrototype(true),
      history: [
        {
          id: 'shop-baseline',
          at: stamp,
          label: '订单流程 · 现状基线',
          prototype: shopPrototype(false),
        },
      ],
    },
    {
      id: 'booking',
      name: '拾光预约',
      description: '虚构演示项目 · 无代码仓库',
      documents: [
        makeDoc(
          '项目背景',
          '项目概况',
          '# 拾光预约\n\n为一家摄影工作室提供自助预约。用户可选择服务、门店和时段。首期不接支付。\n',
          'booking-overview',
        ),
      ],
      conversations: [
        {
          id: 'booking-initial',
          title: '梳理第一版预约流程',
          status: 'idle',
          messages: [
            {
              id: 'booking-opening',
              role: 'assistant',
              at: stamp,
              text: '这是从零做产品的试用样例。从目标、用户或竞品开始聊，先确认第一版流程和页面，再生成可交互原型。',
            },
          ],
        },
      ],
      prototype: { revision: 'empty', surfaces: [] },
      history: [],
    },
  ];
}
