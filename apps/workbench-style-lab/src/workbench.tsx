import {
  ArrowDown,
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronRight,
  FileText,
  FolderOpen,
  MessageSquare,
  MoreHorizontal,
  PanelLeftClose,
  PanelRightClose,
  Plus,
  Search,
  Settings,
  Sparkles,
} from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { documents, projects, variants } from './scene';
import type { UiKit, VariantId } from './ui';

interface Message {
  id: number;
  role: 'user' | 'assistant';
  text: string;
}

const initialMessages: Message[] = [
  {
    id: 1,
    role: 'user',
    text: '请检查优惠失效后的处理，补全用户可继续操作的路径。',
  },
  {
    id: 2,
    role: 'assistant',
    text: '优惠失效时保留收货地址与订单备注，在优惠位置说明原因，并提供重新选择入口。',
  },
];

export function Workbench({
  kit,
  variant,
}: {
  kit: UiKit;
  variant: VariantId;
}) {
  const {
    Action,
    Choice,
    Field,
    Menu,
    Dialog,
    Tooltip,
    Split,
    Editor,
    Message: MessageView,
  } = kit;
  const [project, setProject] = useState('commerce');
  const [documentId, setDocumentId] = useState('checkout');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [statuses, setStatuses] = useState<Record<string, string>>({});
  const [savedStatuses, setSavedStatuses] = useState<Record<string, string>>(
    {},
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const [prototypeVisible, setPrototypeVisible] = useState(true);
  const [messages, setMessages] = useState(initialMessages);
  const messagesRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (messages.length > initialMessages.length) {
      messagesRef.current?.scrollTo({ top: messagesRef.current.scrollHeight });
    }
  }, [messages]);
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [prototypeState, setPrototypeState] = useState('available');
  const [ordered, setOrdered] = useState(false);
  const [orderNote, setOrderNote] = useState('');
  const [notice, setNotice] = useState('');
  const current =
    documents.find((document) => document.id === documentId) ?? documents[0];
  if (!current) throw new Error('Missing scene document');
  const content = drafts[current.id] ?? current.content;
  const status = statuses[current.id] ?? 'review';
  const dirty =
    content !== (saved[current.id] ?? current.content) ||
    status !== (savedStatuses[current.id] ?? 'review');
  const choice = variants[variant];
  const currentId = current.id;
  const originalContent = current.content;

  function restoreDocument() {
    setDrafts((previous) => ({
      ...previous,
      [currentId]: saved[currentId] ?? originalContent,
    }));
    setStatuses((previous) => ({
      ...previous,
      [currentId]: savedStatuses[currentId] ?? 'review',
    }));
  }

  function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!input.trim()) return;
    setMessages((previous) => [
      ...previous,
      { id: Date.now(), role: 'user', text: input.trim() },
      {
        id: Date.now() + 1,
        role: 'assistant',
        text: '优惠失效时保留收货地址与订单备注，在优惠位置说明原因，并提供重新选择入口。',
      },
    ]);
    setInput('');
  }

  const sidebar = (
    <aside className="project-sidebar" aria-label="项目资料">
      <div className="sidebar-heading">
        <span className="project-avatar">拾</span>
        <Choice
          label="切换项目"
          value={project}
          options={projects}
          onChange={(value) => {
            setProject(value);
            setNotice('已切换演示项目，资料使用同一组模拟内容。');
          }}
        />
      </div>
      <div className="search-field">
        <Search size={15} />
        <Field
          label="搜索资料"
          placeholder="搜索资料"
          value={query}
          onChange={setQuery}
        />
      </div>
      <div className="sidebar-section-title">
        <span>项目资料</span>
        <Tooltip label="创建演示文档">
          <Action
            aria-label="创建演示文档"
            tone="quiet"
            onClick={() =>
              setNotice('当前为固定选型场景，可编辑已有文档体验。')
            }
          >
            <Plus size={15} />
          </Action>
        </Tooltip>
      </div>
      <div className="folder-label">
        <FolderOpen size={16} />
        产品设计<span>3</span>
      </div>
      <nav aria-label="文档列表">
        {documents
          .filter((document) => document.title.includes(query))
          .map((document) => (
            <Action
              key={document.id}
              tone="quiet"
              active={document.id === current.id}
              className="document-link"
              onClick={() => {
                setDocumentId(document.id);
                setNotice('');
              }}
            >
              <FileText size={15} />
              <span>{document.title}</span>
            </Action>
          ))}
        {documents.every((document) => !document.title.includes(query)) ? (
          <p className="empty-search">没有匹配资料</p>
        ) : null}
      </nav>
      <div className="sidebar-section-title conversation-title">
        <span>会话</span>
        <MessageSquare size={14} />
      </div>
      <Action
        tone="quiet"
        className="document-link"
        onClick={() => setNotice('当前正在查看此演示会话。')}
      >
        <MessageSquare size={15} />
        <span>结算体验评审</span>
      </Action>
      <div className="sidebar-bottom">
        <span className="user-avatar">林</span>
        <div>
          <strong>我的工作区</strong>
          <small>本地演示</small>
        </div>
        <Action
          tone="quiet"
          aria-label="连接设置"
          onClick={() => setSettingsOpen(true)}
        >
          <Settings size={16} />
        </Action>
      </div>
    </aside>
  );

  const documentPanel = (
    <section className="document-panel" aria-label="文档编辑区">
      <div className="pane-heading">
        <div className="pane-breadcrumb">
          <FileText size={15} />
          <span>{current.category}</span>
          <ChevronRight size={12} />
          <strong>{current.title}</strong>
        </div>
        <Menu
          label="文档操作"
          items={[
            { label: '查看选型说明', onSelect: () => setGuideOpen(true) },
            {
              label: '恢复本文内容',
              onSelect: () => {
                restoreDocument();
                setNotice('已恢复本文内容。');
              },
            },
            {
              label: '模拟保存失败',
              onSelect: () =>
                setNotice('模拟保存失败，编辑内容已保留，请重试。'),
            },
          ]}
        />
      </div>
      <div className="document-meta">
        <Choice
          label="文档进展"
          value={status}
          options={[
            { value: 'draft', label: '草稿' },
            { value: 'review', label: '评审中' },
            { value: 'done', label: '已确认' },
          ]}
          onChange={(value) =>
            setStatuses((previous) => ({ ...previous, [current.id]: value }))
          }
        />
        <span>林小满</span>
        <span>今天更新</span>
        <div className="save-actions">
          <span>{dirty ? '待保存' : '已保存至演示状态'}</span>
          {dirty ? (
            <Action tone="quiet" onClick={restoreDocument}>
              取消
            </Action>
          ) : null}
          <Action
            tone="primary"
            disabled={!dirty}
            onClick={() => {
              setSaved((previous) => ({ ...previous, [current.id]: content }));
              setSavedStatuses((previous) => ({
                ...previous,
                [current.id]: status,
              }));
              setNotice('已保存至内存，刷新页面恢复初始内容。');
            }}
          >
            保存
          </Action>
        </div>
      </div>
      <div className="editor-scroll">
        <Editor
          key={current.id}
          content={content}
          onChange={(html) =>
            setDrafts((previous) => ({ ...previous, [current.id]: html }))
          }
        />
      </div>
    </section>
  );

  const chat = (
    <section className="conversation-panel" aria-label="会话区">
      <div className="pane-heading">
        <div className="pane-breadcrumb">
          <Sparkles size={15} />
          <strong>结算体验评审</strong>
          <span className="simulation-label">模拟会话</span>
        </div>
        <Menu
          label="会话操作"
          items={[
            { label: '清空演示会话', onSelect: () => setMessages([]) },
            {
              label: '恢复示例会话',
              onSelect: () => setMessages(initialMessages),
            },
          ]}
        />
      </div>
      <div ref={messagesRef} className="messages" aria-live="polite">
        {messages.map((message) =>
          MessageView ? (
            <MessageView key={message.id} role={message.role}>
              {message.text}
            </MessageView>
          ) : (
            <div key={message.id} className={`message message-${message.role}`}>
              <span className="message-avatar">
                {message.role === 'user' ? '林' : <Sparkles size={13} />}
              </span>
              <div>
                <strong>{message.role === 'user' ? '你' : '产品助手'}</strong>
                <p>{message.text}</p>
              </div>
            </div>
          ),
        )}
        {messages.length === 0 ? (
          <p className="empty-search">开始一段演示讨论</p>
        ) : null}
      </div>
      <form className="composer" onSubmit={sendMessage}>
        <Field
          multiline
          label="会话输入"
          placeholder="讨论需求，或引用文档继续完善…"
          value={input}
          onChange={setInput}
        />
        <div>
          <span>
            <FileText size={12} />
            <span>{current.title}</span>
          </span>
          <Action
            type="submit"
            tone="primary"
            disabled={!input.trim()}
            aria-label="发送模拟消息"
          >
            <ArrowUpRight size={16} />
          </Action>
        </div>
      </form>
    </section>
  );

  const prototype = (
    <section className="prototype-panel" aria-label="原型预览区">
      <div className="pane-heading">
        <div className="pane-breadcrumb">
          <span className="preview-dot" />
          <strong>交互原型</strong>
        </div>
        <Tooltip label="折叠原型">
          <Action
            tone="quiet"
            aria-label="折叠原型"
            onClick={() => setPrototypeVisible(false)}
          >
            <PanelRightClose size={16} />
          </Action>
        </Tooltip>
      </div>
      <div className="prototype-controls">
        <span>订单结算</span>
        <Choice
          label="原型状态"
          value={prototypeState}
          options={[
            { value: 'available', label: '优惠可用' },
            { value: 'expired', label: '优惠失效' },
            { value: 'price', label: '价格变化' },
          ]}
          onChange={(value) => {
            setPrototypeState(value);
            setOrdered(false);
          }}
        />
      </div>
      <div className="prototype-canvas">
        <div className="checkout-preview">
          <div className="shop-header">
            <ArrowLeft size={16} />
            <strong>确认订单</strong>
            <MoreHorizontal size={18} />
          </div>
          <div className="checkout-body">
            <div className="address-block">
              <small>收货地址</small>
              <strong>
                林小满 <span>138 **** 2468</span>
              </strong>
              <p>上海市 徐汇区 漕溪北路 88 号</p>
            </div>
            <div className="product-block">
              <div className="product-art" role="img" aria-label="帆布包示意图">
                <div className="bag-handle" />
                <div className="bag-body">拾物</div>
              </div>
              <div>
                <strong>日常通勤帆布包</strong>
                <p>原色 / 标准款</p>
                <b>
                  ¥ 299 <span>× 1</span>
                </b>
              </div>
            </div>
            <div className="price-details">
              <div>
                <span>商品金额</span>
                <span>¥ 299.00</span>
              </div>
              <div>
                <span>运费</span>
                <span>{prototypeState === 'price' ? '¥ 12.00' : '免运费'}</span>
              </div>
              <div>
                <span>优惠券</span>
                <button
                  type="button"
                  onClick={() => {
                    setPrototypeState(
                      prototypeState === 'expired' ? 'available' : 'expired',
                    );
                    setOrdered(false);
                  }}
                >
                  {prototypeState === 'expired' ? '重新选择' : '− ¥ 30.00'}{' '}
                  <ChevronRight size={12} />
                </button>
              </div>
            </div>
            {prototypeState !== 'available' ? (
              <p className="checkout-warning" role="status">
                {prototypeState === 'expired'
                  ? '优惠券已失效，请重新选择。已填写的信息为你保留。'
                  : '收货地址发生变化，运费已更新，请确认。'}
              </p>
            ) : (
              <p className="checkout-hint">
                <Check size={13} />
                已为你选择当前最优优惠
              </p>
            )}
            <label className="order-note">
              订单备注
              <input
                name="order-note"
                autoComplete="off"
                placeholder="选填，和商家说点什么…"
                value={orderNote}
                onChange={(event) => setOrderNote(event.currentTarget.value)}
              />
            </label>
          </div>
          <div className="checkout-footer">
            <div>
              <small>实付款</small>
              <strong>
                ¥{' '}
                {prototypeState === 'expired'
                  ? '299'
                  : prototypeState === 'price'
                    ? '281'
                    : '269'}
                <small>.00</small>
              </strong>
            </div>
            <button
              type="button"
              disabled={ordered}
              onClick={() => setOrdered(true)}
            >
              {ordered ? '已模拟提交' : '提交订单'}
            </button>
          </div>
          {ordered ? (
            <p className="order-feedback" role="status">
              演示订单已提交，未创建真实订单。
            </p>
          ) : null}
        </div>
        <p className="prototype-caption">业务原型 · 模拟数据与交互</p>
      </div>
      <div className="prototype-footer">
        <span>Web 原型</span>
        <span>
          自适应预览 <ArrowDown size={11} />
        </span>
      </div>
    </section>
  );

  const reviewWorkspace = (
    <Split
      direction="horizontal"
      sizes={[46, 26, 28]}
      collapsed={[false, false, !prototypeVisible]}
    >
      {[documentPanel, chat, prototype]}
    </Split>
  );
  const documentWorkspace = (
    <Split direction="horizontal" sizes={[67, 33]}>
      {[
        documentPanel,
        <Split
          key="context"
          direction="vertical"
          sizes={[54, 46]}
          collapsed={[false, !prototypeVisible]}
        >
          {[chat, prototype]}
        </Split>,
      ]}
    </Split>
  );
  const dockWorkspace = (
    <Split direction="vertical" sizes={[55, 45]}>
      {[
        documentPanel,
        <Split
          key="bottom-workspace"
          direction="horizontal"
          sizes={[58, 42]}
          collapsed={[false, !prototypeVisible]}
        >
          {[chat, prototype]}
        </Split>,
      ]}
    </Split>
  );
  const workspaces = {
    review: reviewWorkspace,
    document: documentWorkspace,
    dock: dockWorkspace,
  };

  return (
    <main
      id="workbench-main"
      tabIndex={-1}
      className={`workbench variant-${variant}`}
    >
      <header className="workbench-header">
        <div className="brand">
          <span className="brand-symbol">
            <Sparkles size={18} />
          </span>
          <strong>PM Copilot</strong>
          <span className="brand-divider" />
          <span>产品工作台</span>
        </div>
        <div className="workbench-header-actions">
          {!sidebarVisible ? (
            <Action tone="quiet" onClick={() => setSidebarVisible(true)}>
              展开资料
            </Action>
          ) : (
            <Tooltip label="折叠资料">
              <Action
                tone="quiet"
                aria-label="折叠资料"
                onClick={() => setSidebarVisible(false)}
              >
                <PanelLeftClose size={16} />
              </Action>
            </Tooltip>
          )}
          {!prototypeVisible ? (
            <Action tone="quiet" onClick={() => setPrototypeVisible(true)}>
              展开原型
            </Action>
          ) : null}
          <Action tone="quiet" onClick={() => setGuideOpen(true)}>
            选型说明
          </Action>
          <Action
            tone="quiet"
            aria-label="连接设置"
            onClick={() => setSettingsOpen(true)}
          >
            <Settings size={17} />
          </Action>
        </div>
      </header>
      <div className="workbench-body" key={variant}>
        <Split
          direction="horizontal"
          sizes={[16, 84]}
          collapsed={[!sidebarVisible, false]}
        >
          {[sidebar, workspaces[variant]]}
        </Split>
      </div>
      <footer className="workbench-status">
        <span>
          <i />
          本地演示 · 数据仅保存在内存
        </span>
        <span role="status">{notice || choice.detail}</span>
        <span>{choice.name}</span>
      </footer>
      <Dialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        title="连接设置"
      >
        <div className="settings-content">
          <p className="dialog-intro">当前为本地演示，连接状态仅供体验。</p>
          <div className="connection-row">
            <div>
              <strong>AI 助手</strong>
              <p>仅用于展示优惠处理建议，尚未连接 AI 服务。</p>
            </div>
            <span>未接入</span>
          </div>
          <div className="connection-row">
            <div>
              <strong>飞书文档</strong>
              <p>正式发布需要独立授权与验收</p>
            </div>
            <span>未连接</span>
          </div>
          <div className="dialog-footer">
            <Action tone="primary" onClick={() => setSettingsOpen(false)}>
              完成
            </Action>
          </div>
        </div>
      </Dialog>
      <Dialog
        open={guideOpen}
        onOpenChange={setGuideOpen}
        title={`${choice.name} · ${choice.direction}`}
      >
        <div className="settings-content">
          <p>{choice.detail}</p>
          <h3>共用操作</h3>
          <p>{choice.coverage}</p>
          <h3>布局取舍</h3>
          <p>{choice.cost}</p>
          <h3>建议体验</h3>
          <p>
            编辑正文并保存，打开文档菜单和连接设置，拖动面板分隔线，切换优惠失效状态。
          </p>
          <p>保存、会话和订单状态仅保存在当前页面内存，刷新后恢复初始值。</p>
          <a href={choice.source} target="_blank" rel="noreferrer">
            查看布局参考 ↗
          </a>
          <div className="dialog-footer">
            <Action tone="primary" onClick={() => setGuideOpen(false)}>
              开始体验
            </Action>
          </div>
        </div>
      </Dialog>
    </main>
  );
}
