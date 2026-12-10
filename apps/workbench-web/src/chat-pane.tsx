import { Textarea } from '@pm-copilot/ui';
import type { Conversation, Doc } from '@pm-copilot/workbench-domain';
import {
  ArrowRight,
  ArrowUp,
  BoxSelect,
  ChevronDown,
  ChevronUp,
  FileText,
  Maximize2,
  MessageSquare,
  Minimize2,
  Sparkles,
  Square,
  SquarePen,
  X,
} from 'lucide-react';
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { IconButton, Modal } from './controls';
import { UserMessageBubble } from './dsh/UserMessageBubble';
import { Markdown } from './markdown';
import { OptionPopup, SelectMenu } from './select-menu';
import './chat-pane.css';

export interface ChatInput {
  text: string;
  model?: string | undefined;
  documentId?: string | undefined;
  prototypeRef?: string | undefined;
  image?: string | undefined;
}

interface DocumentMention {
  start: number;
  end: number;
  query: string;
}

function readDocumentMention(
  input: HTMLTextAreaElement,
): DocumentMention | null {
  const end = input.selectionEnd;
  if (input.selectionStart !== end) return null;
  const before = input.value.slice(0, end);
  const start = Math.max(before.lastIndexOf('@'), before.lastIndexOf('＠'));
  // Don't offer a document in the middle of an email address.
  if (start < 0 || /[\w.%+@＠-]/.test(before.charAt(start - 1))) return null;
  const query = before.slice(start + 1);
  if (/[\r\n]/.test(query)) return null;
  return { start, end, query: query.trim().toLocaleLowerCase() };
}

interface ChatPaneProps {
  chat?: Conversation | undefined;
  active: boolean;
  documents: Doc[];
  input: ChatInput;
  focusRequest: number;
  historyOpen: boolean;
  status: 'demo' | 'connected' | 'unavailable';
  sending: boolean;
  error?: string | undefined;
  onInput: (value: Partial<ChatInput>) => void;
  onSend: () => void;
  onStop: () => void;
  onNew?: (() => void) | undefined;
  onHistoryOpen: () => void;
  onHistoryClose: () => void;
  models: string[];
  selectedModel: string;
  onJump: (documentId: string, section?: string | undefined) => void;
  onError: (message: string) => void;
}

export function ChatPane({
  chat,
  active,
  documents,
  input,
  focusRequest,
  historyOpen,
  status,
  sending,
  error,
  onInput,
  onSend,
  onStop,
  onNew,
  onHistoryOpen,
  onHistoryClose,
  models,
  selectedModel,
  onJump,
  onError,
}: ChatPaneProps) {
  const messages = useRef<HTMLDivElement>(null);
  const content = useRef<{
    chatId: string | undefined;
    lastMessage: string | undefined;
  }>({ chatId: undefined, lastMessage: undefined });
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const glanceRef = useRef<HTMLButtonElement>(null);
  const priorFocus = useRef<HTMLElement | null>(null);
  const wasHistoryOpen = useRef(historyOpen);
  const caretAfterMention = useRef<number | null>(null);
  const composing = useRef(false);
  const dismissedAt = useRef<number | null>(null);
  const mentionId = useId();
  const [mention, setMention] = useState<DocumentMention | null>(null);
  const [highlightedOption, setHighlightedOption] = useState(0);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const lastFocusRequest = useRef(focusRequest);
  const lastMessage = chat?.messages.at(-1)?.id;
  const busy = chat?.status === 'running';
  const referenced = documents.find((doc) => doc.id === input.documentId);
  const attachedDoc = documents.find((doc) => doc.id === chat?.documentId);
  const chatId = chat?.id;
  const latest = chat?.messages.at(-1);
  const latestSummary = latest
    ? latest.text
        .replace(/[`*_>#[\]]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 180)
    : '';
  const glanceLabel = busy
    ? '正在处理'
    : chat?.status === 'waiting'
      ? '等待你确认'
      : chat?.status === 'failed'
        ? '上轮未完成'
        : latest?.role === 'assistant'
          ? '最新回复'
          : chat?.messages.length
            ? '会话'
            : '开始对话';
  const visibleMention = active && !busy ? mention : null;
  const mentionOptions = visibleMention
    ? documents
        .filter((doc) =>
          doc.title.toLocaleLowerCase().includes(visibleMention.query),
        )
        .map((doc) => ({ value: doc.id, label: doc.title }))
    : [];
  const activeOption = Math.min(highlightedOption, mentionOptions.length - 1);
  const canSend =
    status !== 'unavailable' && Boolean(input.text.trim()) && !sending;
  useLayoutEffect(() => {
    const caret = caretAfterMention.current;
    if (caret === null) return;
    caretAfterMention.current = null;
    inputRef.current?.focus();
    inputRef.current?.setSelectionRange(caret, caret);
  });
  useLayoutEffect(() => {
    if (wasHistoryOpen.current && !historyOpen)
      requestAnimationFrame(() => glanceRef.current?.focus());
    wasHistoryOpen.current = historyOpen;
  }, [historyOpen]);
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

  const dismissMention = useCallback(() => {
    if (mention) dismissedAt.current = mention.start;
    setMention(null);
  }, [mention]);

  function updateMention(element: HTMLTextAreaElement) {
    const next = busy ? null : readDocumentMention(element);
    if (next?.start === dismissedAt.current) return;
    dismissedAt.current = null;
    setMention(next);
    setHighlightedOption(0);
  }

  function chooseMention(index: number) {
    const option = mentionOptions[index];
    if (!option || !visibleMention) return;
    const { start, end } = visibleMention;
    const from =
      input.text[start - 1] === ' ' && input.text[end] === ' '
        ? start - 1
        : start;
    caretAfterMention.current = start;
    setMention(null);
    onInput({
      text: input.text.slice(0, from) + input.text.slice(end),
      documentId: option.value,
    });
  }

  function composerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      composing.current ||
      event.nativeEvent.isComposing ||
      event.keyCode === 229
    )
      return;
    if (visibleMention) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        dismissMention();
        return;
      }
      if (
        (event.key === 'ArrowDown' || event.key === 'ArrowUp') &&
        !event.shiftKey &&
        !event.altKey &&
        !event.metaKey &&
        !event.ctrlKey
      ) {
        if (activeOption < 0) return;
        event.preventDefault();
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        setHighlightedOption(
          Math.max(
            0,
            Math.min(activeOption + direction, mentionOptions.length - 1),
          ),
        );
        return;
      }
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (visibleMention) chooseMention(activeOption);
      else if (canSend) onSend();
    }
  }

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

  const closeHistory = useCallback(() => {
    setFullscreen(false);
    onHistoryClose();
  }, [onHistoryClose]);

  useEffect(() => {
    if (!historyOpen) {
      const previous = priorFocus.current;
      if (document.activeElement === document.body) {
        const target =
          previous?.isConnected && previous !== document.body
            ? previous
            : glanceRef.current;
        target?.focus();
      }
      priorFocus.current = null;
      return;
    }
    if (document.activeElement instanceof HTMLElement)
      priorFocus.current = document.activeElement;
    function closeOnEscape(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      closeHistory();
    }
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [closeHistory, historyOpen]);

  return (
    <section
      className={`chat-pane pane${historyOpen ? ' is-open' : ''}${fullscreen ? ' is-fullscreen' : ''}`}
      id="panel-chat"
      aria-label="AI 会话"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && historyOpen) {
          event.preventDefault();
          closeHistory();
        }
      }}
    >
      <header className="pane-header chat-header">
        <div className="pane-title">
          <MessageSquare size={15} aria-hidden="true" />
          <h2 title={chat?.title}>{chat?.title ?? 'AI 会话'}</h2>
          {attachedDoc && (
            <button
              className="chat-context-link"
              type="button"
              aria-label={`打开关联文档：${attachedDoc.title}`}
              data-tooltip={`会话默认参考：${attachedDoc.title}`}
              onClick={() => onJump(attachedDoc.id)}
            >
              <FileText size={12} aria-hidden="true" />
              <span>{attachedDoc.title}</span>
            </button>
          )}
        </div>
        <div className="icon-row">
          {onNew && (
            <IconButton label="新建会话" disabled={!active} onClick={onNew}>
              <SquarePen size={15} />
            </IconButton>
          )}
          <IconButton
            label={fullscreen ? '退出全屏会话' : '全屏会话'}
            onClick={() => setFullscreen((value) => !value)}
          >
            {fullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </IconButton>
          <IconButton label="关闭会话记录" onClick={closeHistory}>
            <ChevronDown size={16} />
          </IconButton>
        </div>
      </header>
      <div className="chat-scroll" id="chat-history" ref={messages}>
        <div className="chat-content">
          {!chat?.messages.length && (
            <div className="chat-welcome">
              <strong>从今天的想法开始</strong>
              <span>描述目标，或用 @ 引用一份项目资料。</span>
            </div>
          )}
          {chat?.messages.map((message) => {
            const body = (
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
            );
            return (
              <article
                className={`chat-message chat-message--${message.role}`}
                key={message.id}
                aria-label={message.role === 'user' ? '你' : 'AI 助手'}
              >
                {message.role === 'user' ? (
                  <UserMessageBubble className="chat-user-bubble">
                    {body}
                  </UserMessageBubble>
                ) : (
                  body
                )}
              </article>
            );
          })}
          {busy && (
            <p className="inline-task" role="status">
              <span className="running-dot" />
              正在处理
              <IconButton label="停止当前任务" onClick={onStop}>
                <Square size={13} />
              </IconButton>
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
      <button
        ref={glanceRef}
        type="button"
        className="chat-glance"
        aria-expanded={historyOpen}
        aria-controls="chat-history"
        onClick={() => {
          if (historyOpen) closeHistory();
          else onHistoryOpen();
        }}
      >
        <span className="chat-glance-label">
          {busy ? (
            <span className="running-dot" aria-hidden="true" />
          ) : (
            <Sparkles size={13} aria-hidden="true" />
          )}
          {glanceLabel}
        </span>
        <span className="chat-glance-copy">
          {chat?.status === 'waiting'
            ? 'AI 在等你回答，打开会话继续'
            : chat?.status === 'failed'
              ? '上轮改动未应用，草稿和原文均已保留'
              : latestSummary || '向 AI 描述目标，或用 @ 引用项目资料'}
        </span>
        {historyOpen ? (
          <ChevronDown size={14} aria-hidden="true" />
        ) : (
          <ChevronUp size={14} aria-hidden="true" />
        )}
      </button>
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
                  <div className="reference-chip screenshot-chip">
                    <button
                      type="button"
                      className="screenshot-preview"
                      data-tooltip="查看截图大图"
                      aria-label="查看截图大图"
                      aria-haspopup="dialog"
                      onClick={() => setPreviewImage(input.image ?? null)}
                    >
                      <img src={input.image} alt="截图缩略图" />
                      <span>截图</span>
                    </button>
                    <IconButton
                      label="移除截图"
                      onClick={() => onInput({ image: undefined })}
                    >
                      <X size={12} />
                    </IconButton>
                  </div>
                )}
              </div>
            )}
            <Textarea
              aria-label="会话消息"
              aria-autocomplete={busy ? undefined : 'list'}
              aria-controls={activeOption >= 0 ? mentionId : undefined}
              aria-activedescendant={
                activeOption >= 0 ? `${mentionId}-${activeOption}` : undefined
              }
              name="message"
              autoComplete="off"
              ref={inputRef}
              value={input.text}
              rows={2}
              spellCheck={false}
              onChange={(event) => {
                onInput({ text: event.currentTarget.value });
                if (!composing.current) updateMention(event.currentTarget);
              }}
              placeholder={busy ? '补充说明…' : '输入消息，@ 引用文档…'}
              onCompositionStart={() => {
                composing.current = true;
                setMention(null);
              }}
              onCompositionEnd={(event) => {
                composing.current = false;
                updateMention(event.currentTarget);
              }}
              onBlur={() => {
                composing.current = false;
                dismissMention();
              }}
              onSelect={(event) => {
                if (!visibleMention || composing.current) return;
                const { selectionStart, selectionEnd } = event.currentTarget;
                if (
                  selectionStart !== selectionEnd ||
                  selectionEnd !== visibleMention.end
                )
                  setMention(null);
              }}
              onPaste={(event) => {
                const image = Array.from(event.clipboardData.files).find(
                  (file) => file.type.startsWith('image/'),
                );
                if (!image || busy) return;
                event.preventDefault();
                selectImage(image);
              }}
              onKeyDown={composerKeyDown}
            />
            {visibleMention && (
              <OptionPopup
                id={mentionId}
                anchor={inputRef}
                label="引用文档候选"
                options={mentionOptions}
                active={activeOption}
                placement="above"
                maxWidth={320}
                optionIcon={<FileText size={14} aria-hidden="true" />}
                emptyMessage={
                  documents.length ? '没有匹配的文档' : '当前项目还没有文档'
                }
                onHighlight={setHighlightedOption}
                onChoose={chooseMention}
                onDismiss={dismissMention}
              />
            )}
            <div className="composer-toolbar">
              <div className="composer-end">
                <SelectMenu
                  label="选择模型"
                  className="model-label"
                  value={selectedModel}
                  options={models.map((model) => ({
                    value: model,
                    label: model,
                  }))}
                  onChange={(model) => onInput({ model })}
                  disabled={busy || sending}
                  placement="above"
                  placeholder={status === 'demo' ? '模拟回复' : '未连接模型'}
                  emptyMessage={
                    status === 'demo'
                      ? '当前使用模拟回复，暂无可用模型'
                      : '暂无可用模型，请先配置 SeaWork 模型连接'
                  }
                />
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
      {previewImage && (
        <Modal
          label="截图预览"
          className="chat-image-preview"
          closeOnBackdrop
          onClose={() => setPreviewImage(null)}
        >
          <header className="modal-header">
            <h2>截图预览</h2>
            <IconButton label="关闭预览" onClick={() => setPreviewImage(null)}>
              <X size={16} />
            </IconButton>
          </header>
          <div className="chat-image-preview-body">
            <img src={previewImage} alt="截图大图" />
          </div>
        </Modal>
      )}
    </section>
  );
}
