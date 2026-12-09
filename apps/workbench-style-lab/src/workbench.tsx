import {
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
  Search,
  Settings,
  Sparkles,
} from 'lucide-react';
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';
import { documents } from './scene';
import type { UiKit, VariantId } from './ui';

interface Message {
  id: number;
  role: 'user' | 'assistant';
  text: string;
}

const answer =
  '优惠失效时保留收货地址与订单备注，在优惠位置说明原因，并提供重新选择入口。';
const initialMessages: Message[] = [
  {
    id: 1,
    role: 'user',
    text: '请检查优惠失效后的处理，补全用户可继续操作的路径。',
  },
  {
    id: 2,
    role: 'assistant',
    text: answer,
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
    Frame,
    Message: MessageView,
    Composer,
    NavigationRow,
  } = kit;
  const [documentId, setDocumentId] = useState('checkout');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [statuses, setStatuses] = useState<Record<string, string>>({});
  const [savedStatuses, setSavedStatuses] = useState<Record<string, string>>(
    {},
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const [prototypeVisible, setPrototypeVisible] = useState(true);
  const [messages, setMessages] = useState(initialMessages);
  const messagesRef = useRef<HTMLDivElement>(null);
  const scrollToReply = useRef(false);
  const chatRef = useRef<HTMLElement>(null);
  const prototypeCollapseRef = useRef<HTMLButtonElement>(null);
  const prototypeToggleRef = useRef<HTMLButtonElement>(null);
  const latestMessageId = messages.at(-1)?.id;
  useEffect(() => {
    if (!latestMessageId || !scrollToReply.current || !messagesRef.current)
      return;
    scrollToReply.current = false;
    messagesRef.current.scrollTop = messagesRef.current.scrollHeight;
  }, [latestMessageId]);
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
  const currentId = current.id;
  const originalContent = current.content;
  const filteredDocuments = documents.filter((document) =>
    document.title.includes(query.trim()),
  );

  function restoreDocument() {
    setDrafts((previous) => ({
      ...previous,
      [currentId]: saved[currentId] ?? originalContent,
    }));
    setStatuses((previous) => ({
      ...previous,
      [currentId]: savedStatuses[currentId] ?? 'review',
    }));
    setNotice('');
  }

  function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!input.trim()) return;
    scrollToReply.current = true;
    setMessages((previous) => {
      const firstId = (previous.at(-1)?.id ?? 0) + 1;
      return [
        ...previous,
        { id: firstId, role: 'user', text: input.trim() },
        { id: firstId + 1, role: 'assistant', text: answer },
      ];
    });
    setInput('');
  }

  function navigationRow(
    id: string,
    label: string,
    icon: ReactNode,
    active: boolean,
    onClick: () => void,
  ) {
    return NavigationRow ? (
      <NavigationRow key={id} active={active} icon={icon} onClick={onClick}>
        {label}
      </NavigationRow>
    ) : (
      <Action
        key={id}
        tone="quiet"
        active={active}
        className="document-link"
        onClick={onClick}
      >
        {icon}
        <span>{label}</span>
      </Action>
    );
  }

  const sidebar = (
    <aside className="project-sidebar" id="lab-sidebar" aria-label="项目资料">
      <div className="sidebar-heading">
        <span className="project-avatar" aria-hidden="true">
          拾
        </span>
        <strong>拾物商城</strong>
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
      <div className="sidebar-section-title">项目资料</div>
      <div className="folder-label">
        <FolderOpen size={16} />
        产品设计<span>{filteredDocuments.length}</span>
      </div>
      <nav aria-label="文档列表">
        {filteredDocuments.map((document) =>
          navigationRow(
            document.id,
            document.title,
            <FileText size={16} />,
            document.id === current.id,
            () => {
              setDocumentId(document.id);
              setNotice('');
            },
          ),
        )}
        {filteredDocuments.length === 0 ? (
          <p className="empty-search" role="status">
            未找到资料
          </p>
        ) : null}
      </nav>
      <div className="sidebar-section-title conversation-title">
        <span>会话</span>
        <MessageSquare size={14} />
      </div>
      {navigationRow(
        'checkout-review',
        '结算体验评审',
        <MessageSquare size={16} />,
        true,
        () => chatRef.current?.querySelector('textarea')?.focus(),
      )}
      <div className="sidebar-bottom">
        <span className="user-avatar">林</span>
        <div>
          <strong>我的工作区</strong>
        </div>
      </div>
    </aside>
  );

  const documentPanel = (
    <section className="document-panel" aria-label="文档编辑区">
      <div className="pane-heading">
        <div className="pane-breadcrumb">
          <FileText size={15} />
          <span className="document-category">{current.category}</span>
          <ChevronRight className="document-category-divider" size={12} />
          <strong>{current.title}</strong>
        </div>
        <Menu
          label="文档操作"
          items={[{ label: '恢复上次保存', onSelect: restoreDocument }]}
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
          <span role="status" data-error={notice ? true : undefined}>
            {notice || (dirty ? '未保存' : '已保存')}
          </span>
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
              setNotice('');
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
          onChange={(html) => {
            setDrafts((previous) => ({ ...previous, [current.id]: html }));
            setNotice('');
          }}
        />
      </div>
    </section>
  );

  const chat = (
    <section ref={chatRef} className="conversation-panel" aria-label="会话区">
      <div className="pane-heading">
        <div className="pane-breadcrumb">
          <Sparkles size={15} />
          <strong>结算体验评审</strong>
        </div>
        <Menu
          label="会话操作"
          items={[
            { label: '清空会话', onSelect: () => setMessages([]) },
            {
              label: '恢复会话',
              onSelect: () => setMessages(initialMessages),
            },
          ]}
        />
      </div>
      <div ref={messagesRef} className="messages" aria-live="polite">
        <div className="message-flow">
          {messages.map((message) =>
            MessageView ? (
              <MessageView key={message.id} role={message.role}>
                {message.text}
              </MessageView>
            ) : (
              <div
                key={message.id}
                className={`message message-${message.role}`}
              >
                <span className="message-avatar">
                  {message.role === 'user' ? '林' : <Sparkles size={13} />}
                </span>
                <div className="message-copy">
                  <strong>{message.role === 'user' ? '你' : '产品助手'}</strong>
                  <p>{message.text}</p>
                </div>
              </div>
            ),
          )}
          {messages.length === 0 ? (
            <p className="empty-search">暂无消息</p>
          ) : null}
        </div>
      </div>
      {Composer ? (
        <Composer value={input} onChange={setInput} onSubmit={sendMessage} />
      ) : (
        <form className="composer" onSubmit={sendMessage}>
          <Field
            multiline
            label="会话输入"
            placeholder="输入消息…"
            value={input}
            onChange={setInput}
          />
          <div className="composer-tools">
            <Action
              type="submit"
              tone="primary"
              disabled={!input.trim()}
              aria-label="发送消息"
            >
              <ArrowUpRight size={16} />
            </Action>
          </div>
        </form>
      )}
    </section>
  );

  const prototype = (
    <section
      className="prototype-panel"
      id="lab-prototype"
      aria-label="原型预览区"
    >
      <div className="pane-heading">
        <div className="pane-breadcrumb">
          <span className="preview-dot" />
          <strong>交互原型</strong>
        </div>
        <Tooltip label="折叠原型">
          <Action
            ref={prototypeCollapseRef}
            tone="quiet"
            aria-label="折叠原型"
            aria-controls="lab-prototype"
            aria-expanded={prototypeVisible}
            onClick={() => {
              setPrototypeVisible(false);
              requestAnimationFrame(() => prototypeToggleRef.current?.focus());
            }}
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
              aria-disabled={ordered}
              onClick={() => setOrdered(true)}
            >
              {ordered ? '已提交' : '提交订单'}
            </button>
            <span className="visually-hidden" role="status">
              {ordered ? '订单已提交' : ''}
            </span>
          </div>
        </div>
      </div>
    </section>
  );

  const center = (
    <Split direction="vertical" sizes={[66, 34]}>
      {[documentPanel, chat]}
    </Split>
  );
  const workspace = (
    <Split
      direction="horizontal"
      sizes={[64, 36]}
      collapsed={[false, !prototypeVisible]}
    >
      {[center, prototype]}
    </Split>
  );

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
        </div>
        <div className="workbench-header-actions">
          <Tooltip label={sidebarVisible ? '折叠资料' : '展开资料'}>
            <Action
              tone="quiet"
              aria-label={sidebarVisible ? '折叠资料' : '展开资料'}
              aria-controls="lab-sidebar"
              aria-expanded={sidebarVisible}
              onClick={() => setSidebarVisible(!sidebarVisible)}
            >
              <PanelLeftClose size={17} />
            </Action>
          </Tooltip>
          {!prototypeVisible ? (
            <Action
              ref={prototypeToggleRef}
              tone="quiet"
              aria-label="展开原型"
              aria-controls="lab-prototype"
              onClick={() => {
                setPrototypeVisible(true);
                requestAnimationFrame(() =>
                  prototypeCollapseRef.current?.focus(),
                );
              }}
            >
              展开原型
            </Action>
          ) : null}
          <Action
            tone="quiet"
            aria-label="连接设置"
            onClick={() => setSettingsOpen(true)}
          >
            <Settings size={17} />
          </Action>
        </div>
      </header>
      <div className={`workbench-body${Frame ? ' workbench-body-dsh' : ''}`}>
        {Frame ? (
          <Frame
            sidebar={sidebar}
            sidebarOpen={sidebarVisible}
            rightbar={prototype}
            rightbarOpen={prototypeVisible}
          >
            {center}
          </Frame>
        ) : (
          <Split
            direction="horizontal"
            sizes={[18, 82]}
            collapsed={[!sidebarVisible, false]}
          >
            {[sidebar, workspace]}
          </Split>
        )}
      </div>
      <Dialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        title="连接设置"
      >
        <div className="settings-content">
          <div className="connection-row">
            <strong>AI 助手</strong>
            <span>未接入</span>
          </div>
          <div className="connection-row">
            <strong>飞书文档</strong>
            <span>未连接</span>
          </div>
          <div className="dialog-footer">
            <Action tone="primary" onClick={() => setSettingsOpen(false)}>
              完成
            </Action>
          </div>
        </div>
      </Dialog>
    </main>
  );
}
