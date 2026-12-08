import type { Conversation, Doc } from '@pm-copilot/workbench-domain';
import {
  ArrowRight,
  ArrowUp,
  Bot,
  ChevronDown,
  FileText,
  ImagePlus,
  Maximize2,
  MessageSquare,
  Minimize2,
  PanelBottomClose,
  Plus,
  Square,
  X,
} from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { IconButton } from './controls';
import { Markdown } from './markdown';

export interface ChatInput {
  text: string;
  documentId?: string | undefined;
  prototypeRef?: string | undefined;
  image?: string | undefined;
}

interface ChatPaneProps {
  chat?: Conversation | undefined;
  active: boolean;
  documents: Doc[];
  input: ChatInput;
  focused: boolean;
  status: 'demo' | 'connected' | 'unavailable';
  sending: boolean;
  error?: string | undefined;
  starter?: string[] | undefined;
  onInput: (value: Partial<ChatInput>) => void;
  onSend: () => void;
  onStop: () => void;
  onNew: () => void;
  onCollapse: () => void;
  onFocus: () => void;
  onJump: (documentId: string, section?: string | undefined) => void;
  onError: (message: string) => void;
}

export function ChatPane({
  chat,
  active,
  documents,
  input,
  focused,
  status,
  sending,
  error,
  starter,
  onInput,
  onSend,
  onStop,
  onNew,
  onCollapse,
  onFocus,
  onJump,
  onError,
}: ChatPaneProps) {
  const messages = useRef<HTMLDivElement>(null);
  const content = useRef<{
    chatId: string | undefined;
    lastMessage: string | undefined;
  }>({ chatId: undefined, lastMessage: undefined });
  const fileInput = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const lastMessage = chat?.messages.at(-1)?.id;
  const busy = chat?.status === 'running';
  const referenced = documents.find((doc) => doc.id === input.documentId);
  const attachedDoc = documents.find((doc) => doc.id === chat?.documentId);
  const chatId = chat?.id;
  useLayoutEffect(() => {
    const area = messages.current;
    if (!area) return;
    const switched = content.current.chatId !== chatId;
    if (!switched && content.current.lastMessage === lastMessage) return;
    if (
      switched ||
      area.scrollHeight - area.clientHeight - area.scrollTop < 160
    )
      area.scrollTop = area.scrollHeight;
    content.current = { chatId, lastMessage };
  }, [chatId, lastMessage]);

  function selectImage(file?: File) {
    if (!file || busy) return;
    if (
      !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
      file.size > 1_500_000
    ) {
      onError('请选择 1.5 MB 以内的 PNG、JPEG 或 WebP 图片。');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => onInput({ image: reader.result as string });
    reader.onerror = () => onError('读取截图失败，请重新选择。');
    reader.readAsDataURL(file);
  }

  return (
    <section className="chat-pane pane" id="panel-chat" aria-label="AI 会话">
      <header className="pane-header">
        <div className="pane-title">
          <MessageSquare size={16} />
          <h2>AI 会话</h2>
          {chat && (
            <>
              <span className="path-divider">/</span>
              <span className="pane-breadcrumb" title={chat.title}>
                {chat.title}
              </span>
            </>
          )}
        </div>
        <div className="icon-row">
          <IconButton label="新建会话" disabled={!active} onClick={onNew}>
            <Plus size={16} />
          </IconButton>
          <span className="tool-rule" />
          <IconButton
            label={focused ? '退出会话聚焦' : '聚焦会话'}
            onClick={onFocus}
          >
            {focused ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </IconButton>
          <IconButton label="折叠会话栏" onClick={onCollapse}>
            <PanelBottomClose size={16} />
          </IconButton>
        </div>
      </header>
      <div className="chat-scroll" ref={messages}>
        <div className="chat-content">
          {attachedDoc && (
            <button
              type="button"
              className="chat-scope"
              onClick={() => onJump(attachedDoc.id)}
            >
              <FileText size={13} />
              需求会话：{attachedDoc.title}
              <ArrowRight size={12} />
            </button>
          )}
          {chat?.messages.map((message) => (
            <div
              className={`chat-message chat-message--${message.role}`}
              key={message.id}
            >
              <div className="chat-message-heading">
                {message.role === 'assistant' ? (
                  <span className="chat-avatar">
                    <Bot size={15} />
                  </span>
                ) : (
                  <span className="chat-avatar chat-avatar--human">我</span>
                )}
                <strong>
                  {message.role === 'assistant'
                    ? status === 'demo'
                      ? '演示助手'
                      : 'AI 助手'
                    : '你'}
                </strong>
              </div>
              <div className="chat-message-body">
                <Markdown text={message.text} />
                {message.links?.map((link) => (
                  <button
                    type="button"
                    className="chat-attachment"
                    key={`${link.documentId}-${link.title}`}
                    onClick={() => onJump(link.documentId, link.heading)}
                  >
                    <FileText size={13} />
                    <span>{link.title}</span>
                    <ArrowRight size={12} />
                  </button>
                ))}
              </div>
            </div>
          ))}
          {!chat?.messages.length && (
            <div className="chat-welcome">
              <div className="chat-welcome-title">
                <span className="chat-avatar">
                  <Bot size={15} />
                </span>
                <strong>
                  {status === 'demo'
                    ? '试试用自然语言推进项目'
                    : '你想推进什么？'}
                </strong>
              </div>
              <p>
                讲讲背景、你要找的资料，或者想改动的流程。项目会话不会自动引用打开的文档。
              </p>
            </div>
          )}
          {active && !busy && starter && starter.length > 0 && (
            <div className="chat-suggestions">
              {starter.map((item) => (
                <button
                  type="button"
                  key={item}
                  onClick={() => {
                    onInput({ text: item });
                    inputRef.current?.focus();
                  }}
                >
                  {item}
                  <ArrowRight size={12} />
                </button>
              ))}
            </div>
          )}
          {busy && (
            <p className="inline-task" role="status">
              <span className="running-dot" />
              正在执行，切换项目不会中断。
            </p>
          )}
          {chat?.status === 'waiting' && (
            <p className="inline-task inline-task--waiting" role="status">
              等待你的确认
            </p>
          )}
          {chat?.status === 'failed' && (
            <p className="inline-error" role="status">
              这轮未完成。可根据会话中的原因调整后重试。
            </p>
          )}
        </div>
      </div>
      {active && (
        <form
          className="composer-wrap"
          onSubmit={(event) => {
            event.preventDefault();
            onSend();
          }}
        >
          {error && (
            <p className="inline-error" role="alert">
              {error}
            </p>
          )}
          <div className="composer">
            {(referenced || input.prototypeRef || input.image) && (
              <div className="reference-row">
                {referenced && (
                  <button
                    type="button"
                    className="reference-chip"
                    title="移除文档引用"
                    onClick={() => onInput({ documentId: undefined })}
                  >
                    <FileText size={12} />
                    <span>{referenced.title}</span>
                    <X size={12} />
                  </button>
                )}
                {input.prototypeRef && (
                  <button
                    type="button"
                    className="reference-chip"
                    title="移除原型引用"
                    onClick={() => onInput({ prototypeRef: undefined })}
                  >
                    <span>{input.prototypeRef}</span>
                    <X size={12} />
                  </button>
                )}
                {input.image && (
                  <button
                    type="button"
                    className="reference-chip"
                    title="移除截图"
                    onClick={() => onInput({ image: undefined })}
                  >
                    <ImagePlus size={12} />
                    已附截图
                    <X size={12} />
                  </button>
                )}
              </div>
            )}
            <textarea
              aria-label="会话消息"
              ref={inputRef}
              value={input.text}
              rows={2}
              onChange={(event) => onInput({ text: event.target.value })}
              placeholder={
                busy
                  ? '任务进行中，可补充说明…'
                  : '描述你要讨论、查找或修改的内容…'
              }
              onPaste={(event) => {
                const image = Array.from(event.clipboardData.files).find(
                  (file) => file.type.startsWith('image/'),
                );
                if (!image || busy) return;
                event.preventDefault();
                selectImage(image);
              }}
              onKeyDown={(event) => {
                if (
                  event.key === 'Enter' &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing &&
                  event.keyCode !== 229
                ) {
                  event.preventDefault();
                  if (input.text.trim() && !sending) onSend();
                }
              }}
            />
            <div className="composer-toolbar">
              <input
                ref={fileInput}
                className="sr-only"
                aria-label="选择截图文件"
                tabIndex={-1}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(event) => {
                  selectImage(event.target.files?.[0]);
                  event.target.value = '';
                }}
              />
              <IconButton
                label="添加截图"
                title="添加截图，也可在消息框粘贴截图"
                disabled={busy}
                onClick={() => fileInput.current?.click()}
              >
                <ImagePlus size={15} />
              </IconButton>
              <label
                className="inline-select composer-reference"
                title="引用项目文档"
              >
                <span className="sr-only">引用项目文档</span>
                <select
                  value={referenced?.id ?? ''}
                  onChange={(event) =>
                    onInput({ documentId: event.target.value || undefined })
                  }
                >
                  <option value="">引用文档</option>
                  {documents.map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.title}
                    </option>
                  ))}
                </select>
                <ChevronDown size={11} />
              </label>
              <div className="composer-end">
                <span className={`model-label model-label--${status}`}>
                  <i />
                  {status === 'connected'
                    ? 'SeaWork 已连接'
                    : status === 'demo'
                      ? '本地演示'
                      : '模型未连接'}
                </span>
                {busy && (
                  <IconButton label="停止当前任务" onClick={onStop}>
                    <Square size={13} />
                  </IconButton>
                )}
                <IconButton
                  label={busy ? '发送补充说明' : '发送消息'}
                  type="submit"
                  className="send-button"
                  disabled={!input.text.trim() || sending}
                >
                  <ArrowUp size={17} />
                </IconButton>
              </div>
            </div>
          </div>
        </form>
      )}
    </section>
  );
}
