import { Input, Textarea } from '@pm-copilot/ui';
import type { Conversation, Doc } from '@pm-copilot/workbench-domain';
import {
  ArrowRight,
  ArrowUp,
  BoxSelect,
  CircleAlert,
  FileText,
  ImagePlus,
  Maximize2,
  MessageSquare,
  Minimize2,
  PanelBottomClose,
  Paperclip,
  Square,
  SquarePen,
  X,
} from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { IconButton } from './controls';
import { Markdown } from './markdown';
import { SelectMenu } from './select-menu';
import './chat-pane.css';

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
  focusRequest: number;
  focused: boolean;
  status: 'demo' | 'connected' | 'unavailable';
  sending: boolean;
  error?: string | undefined;
  onInput: (value: Partial<ChatInput>) => void;
  onSend: () => void;
  onStop: () => void;
  onNew?: (() => void) | undefined;
  onSettings: () => void;
  onCollapse?: (() => void) | undefined;
  onFocus: () => void;
  onJump: (documentId: string, section?: string | undefined) => void;
  onError: (message: string) => void;
}

export function ChatPane({
  chat,
  active,
  documents,
  input,
  focusRequest,
  focused,
  status,
  sending,
  error,
  onInput,
  onSend,
  onStop,
  onNew,
  onSettings,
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
  const lastFocusRequest = useRef(focusRequest);
  const lastMessage = chat?.messages.at(-1)?.id;
  const busy = chat?.status === 'running';
  const referenced = documents.find((doc) => doc.id === input.documentId);
  const attachedDoc = documents.find((doc) => doc.id === chat?.documentId);
  const chatId = chat?.id;
  const canSend =
    status !== 'unavailable' && Boolean(input.text.trim()) && !sending;
  useLayoutEffect(() => {
    if (lastFocusRequest.current === focusRequest) return;
    lastFocusRequest.current = focusRequest;
    inputRef.current?.focus();
  }, [focusRequest]);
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
      <header className="pane-header chat-header">
        <div className="pane-title">
          <MessageSquare size={15} aria-hidden="true" />
          <h2 title={chat?.title}>{chat?.title ?? 'AI 会话'}</h2>
          {attachedDoc && (
            <IconButton
              label={`打开关联文档：${attachedDoc.title}`}
              onClick={() => onJump(attachedDoc.id)}
            >
              <FileText size={14} />
            </IconButton>
          )}
        </div>
        <div className="icon-row">
          {onNew && (
            <IconButton label="新建会话" disabled={!active} onClick={onNew}>
              <SquarePen size={15} />
            </IconButton>
          )}
          <IconButton
            label={focused ? '退出会话聚焦' : '聚焦会话'}
            onClick={onFocus}
            aria-pressed={focused}
          >
            {focused ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </IconButton>
          <IconButton
            label="折叠会话栏"
            onClick={onCollapse}
            disabled={!onCollapse}
          >
            <PanelBottomClose size={16} />
          </IconButton>
        </div>
      </header>
      <div className="chat-scroll" ref={messages}>
        <div className="chat-content">
          {chat?.messages.map((message) => (
            <article
              className={`chat-message chat-message--${message.role}`}
              key={message.id}
              aria-label={message.role === 'user' ? '你' : 'AI 助手'}
            >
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
            </article>
          ))}
          {busy && (
            <p className="inline-task" role="status">
              <span className="running-dot" />
              正在处理
            </p>
          )}
          {chat?.status === 'waiting' && (
            <p className="inline-task inline-task--waiting" role="status">
              等待你的确认
            </p>
          )}
          {chat?.status === 'failed' && (
            <p className="inline-error" role="status">
              本轮未完成
            </p>
          )}
        </div>
      </div>
      {active && (
        <form
          className="composer-wrap"
          onSubmit={(event) => {
            event.preventDefault();
            if (canSend) onSend();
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
                    data-tooltip="移除文档引用"
                    aria-label={`移除文档引用：${referenced.title}`}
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
                    data-tooltip="移除原型引用"
                    aria-label={`移除原型引用：${input.prototypeRef}`}
                    onClick={() => onInput({ prototypeRef: undefined })}
                  >
                    <BoxSelect size={12} />
                    <span>{input.prototypeRef}</span>
                    <X size={12} />
                  </button>
                )}
                {input.image && (
                  <button
                    type="button"
                    className="reference-chip screenshot-chip"
                    data-tooltip="移除截图"
                    aria-label="移除截图"
                    onClick={() => onInput({ image: undefined })}
                  >
                    <img src={input.image} alt="" />
                    <span>截图</span>
                    <X size={12} />
                  </button>
                )}
              </div>
            )}
            <Textarea
              aria-label="会话消息"
              name="message"
              autoComplete="off"
              ref={inputRef}
              value={input.text}
              rows={2}
              spellCheck={false}
              onChange={(event) => onInput({ text: event.target.value })}
              placeholder={busy ? '补充说明…' : '输入消息…'}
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
                  if (canSend) onSend();
                }
              }}
            />
            <div className="composer-toolbar">
              <Input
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
              <SelectMenu
                className={`composer-reference${referenced ? ' composer-reference--selected' : ''}`}
                label="引用项目文档"
                icon={<Paperclip size={14} />}
                value={referenced?.id ?? ''}
                options={[
                  { value: '', label: '引用文档' },
                  ...documents.map((doc) => ({
                    value: doc.id,
                    label: doc.title,
                  })),
                ]}
                onChange={(value) =>
                  onInput({ documentId: value || undefined })
                }
                disabled={busy || !documents.length}
                placement="above"
              />
              <div className="composer-end">
                {status !== 'connected' && (
                  <button
                    type="button"
                    className="model-label"
                    onClick={onSettings}
                    title={
                      status === 'demo'
                        ? '当前使用模拟回复，打开连接设置'
                        : '打开连接设置'
                    }
                  >
                    <CircleAlert size={12} aria-hidden="true" />
                    未连接模型
                    {status === 'demo' && (
                      <span className="sr-only">，当前使用模拟回复</span>
                    )}
                  </button>
                )}
                {busy && (
                  <IconButton label="停止当前任务" onClick={onStop}>
                    <Square size={13} />
                  </IconButton>
                )}
                <IconButton
                  label={busy ? '发送补充说明' : '发送消息'}
                  type="submit"
                  className="send-button"
                  disabled={!canSend}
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
