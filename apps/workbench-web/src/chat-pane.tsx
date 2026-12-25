import { Textarea } from '@pm-copilot/ui';
import type {
  Conversation,
  Doc,
  ModelOption,
  QuestionAnswer,
} from '@pm-copilot/workbench-domain';
import {
  ArrowUp,
  BoxSelect,
  FileText,
  Square,
  SquarePen,
  X,
} from 'lucide-react';
import {
  type KeyboardEvent,
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  type ChatFlight,
  ChatFlightLayer,
  ChatReplyLayer,
} from './chat-flight';
import { IconButton } from './controls';
import { ImageViewer } from './image-viewer';
import { useLiquidGlassRefraction } from './liquid-glass';
import { ModelPicker } from './model-picker';
import { OptionPopup } from './select-menu';
import './chat-pane.css';

export interface ChatInput {
  text: string;
  model?: string | undefined;
  effort?: string | undefined;
  documentId?: string | undefined;
  prototypeRef?: string | undefined;
  /** Reference images attached to the message, in the order they were added. */
  images?: string[] | undefined;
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
  status: 'demo' | 'connected' | 'unavailable';
  sending: boolean;
  error?: string | undefined;
  onInput: (value: Partial<ChatInput>) => void;
  onSend: () => void;
  onAnswer: (text: string, answer: QuestionAnswer) => Promise<boolean>;
  onStop: () => void;
  onNew?: (() => void) | undefined;
  models: ModelOption[];
  selectedModel: string;
  selectedEffort: string;
  onJump: (documentId: string, section?: string | undefined) => void;
  onError: (message: string) => void;
}

export function ChatPane({
  chat,
  active,
  documents,
  input,
  focusRequest,
  status,
  sending,
  error,
  onInput,
  onSend,
  onAnswer,
  onStop,
  onNew,
  models,
  selectedModel,
  selectedEffort,
  onJump,
  onError,
}: ChatPaneProps) {
  const pane = useRef<HTMLElement>(null);
  const composer = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const caretAfterMention = useRef<number | null>(null);
  const composing = useRef(false);
  const dismissedAt = useRef<number | null>(null);
  const flightCounter = useRef(0);
  const lastChatId = useRef<string | undefined>(undefined);
  const seenAssistantId = useRef<string | undefined>(undefined);
  const mentionId = useId();
  const [mention, setMention] = useState<DocumentMention | null>(null);
  const [highlightedOption, setHighlightedOption] = useState(0);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [flights, setFlights] = useState<ChatFlight[]>([]);
  const [visibleReplyId, setVisibleReplyId] = useState<string | undefined>(
    undefined,
  );
  const [animatedReplyId, setAnimatedReplyId] = useState<string | undefined>(
    undefined,
  );
  const lastFocusRequest = useRef(focusRequest);
  const busy = chat?.status === 'running';
  const chatId = chat?.id;
  useLiquidGlassRefraction(composer, {
    band: 26,
    radius: 18,
    strength: 14,
  });
  const referenced = documents.find((doc) => doc.id === input.documentId);
  const latestAssistant = chat?.messages
    .filter((message) => message.role === 'assistant')
    .at(-1);
  const latestAssistantId = latestAssistant?.id;
  const visibleReply = visibleReplyId
    ? chat?.messages.find(
        (message) =>
          message.id === visibleReplyId && message.role === 'assistant',
      )
    : undefined;
  const visibleMention = active && !busy ? mention : null;
  const mentionOptions = visibleMention
    ? documents
        .filter((doc) =>
          doc.title.toLocaleLowerCase().includes(visibleMention.query),
        )
        .map((doc) => ({ value: doc.id, label: doc.title }))
    : [];
  const activeOption = Math.min(highlightedOption, mentionOptions.length - 1);
  const currentModel = models.find((item) => item.id === selectedModel);
  // Models declare whether they take images at all; how many is up to the
  // provider, so the composer does not cap the count.
  const acceptsImages = currentModel?.supportsImages !== false;
  const hasImages = (input.images?.length ?? 0) > 0;
  const canSend =
    status !== 'unavailable' &&
    Boolean(input.text.trim()) &&
    !sending &&
    (!hasImages || acceptsImages);

  useLayoutEffect(() => {
    const caret = caretAfterMention.current;
    if (caret === null) return;
    caretAfterMention.current = null;
    inputRef.current?.focus();
    inputRef.current?.setSelectionRange(caret, caret);
  });

  useLayoutEffect(() => {
    if (lastFocusRequest.current === focusRequest) return;
    lastFocusRequest.current = focusRequest;
    inputRef.current?.focus();
  }, [focusRequest]);

  useLayoutEffect(() => {
    if (lastChatId.current !== chatId) {
      lastChatId.current = chatId;
      seenAssistantId.current = latestAssistantId;
      setVisibleReplyId(
        chat?.status === 'waiting' ? latestAssistantId : undefined,
      );
      setAnimatedReplyId(undefined);
      return;
    }
    if (latestAssistantId && latestAssistantId !== seenAssistantId.current) {
      seenAssistantId.current = latestAssistantId;
      setVisibleReplyId(latestAssistantId);
      setAnimatedReplyId(latestAssistantId);
    }
  }, [chat?.status, chatId, latestAssistantId]);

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

  const removeFlight = useCallback((id: string) => {
    setFlights((previous) => previous.filter((flight) => flight.id !== id));
  }, []);

  const landFlight = useCallback((id: string) => {
    setFlights((previous) =>
      previous.map((flight) =>
        flight.id === id ? { ...flight, landed: true } : flight,
      ),
    );
  }, []);

  const launchFlight = useCallback((text: string) => {
    const paneElement = pane.current;
    const composerElement = composer.current;
    if (!paneElement || !composerElement) return;
    const paneRect = paneElement.getBoundingClientRect();
    const composerRect = composerElement.getBoundingClientRect();
    flightCounter.current += 1;
    const flight: ChatFlight = {
      id: `chat-flight-${flightCounter.current}`,
      text,
      seed: Math.random(),
      origin: {
        x: composerRect.left - paneRect.left + composerRect.width / 2,
        y:
          composerRect.top -
          paneRect.top +
          Math.min(30, composerRect.height / 2),
      },
    };
    setFlights((previous) => [...previous.slice(-2), flight]);
  }, []);

  const submitMessage = useCallback(() => {
    const text = input.text.trim();
    if (!canSend || !text) return;
    launchFlight(text);
    setVisibleReplyId(undefined);
    onSend();
  }, [canSend, input.text, launchFlight, onSend]);

  const dismissReply = useCallback(() => {
    setVisibleReplyId(undefined);
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  async function answerQuestion(text: string, option?: string) {
    if (!visibleReply || sending || status === 'unavailable') return;
    const replyId = visibleReply.id;
    const delivered = await onAnswer(text, {
      messageId: replyId,
      ...(option ? { option } : {}),
    });
    if (delivered) {
      setVisibleReplyId((current) =>
        current === replyId ? undefined : current,
      );
    }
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
      else if (canSend) submitMessage();
    }
  }

  function addImages(files: readonly File[]) {
    if (busy || !files.length) return;
    if (!acceptsImages) {
      onError('当前模型不支持图片，请换一个模型或先移除参考图。');
      return;
    }
    const current = input.images ?? [];
    const accepted: File[] = [];
    for (const file of files) {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
        onError('只支持 PNG、JPEG 或 WebP 图片。');
        continue;
      }
      if (file.size > 1_500_000) {
        onError('请选择 1.5 MB 以内的图片。');
        continue;
      }
      accepted.push(file);
    }
    if (!accepted.length) return;
    void Promise.all(
      accepted.map(
        (file) =>
          new Promise<string | undefined>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = () => resolve(undefined);
            reader.readAsDataURL(file);
          }),
      ),
    ).then((results) => {
      const ready = results.filter((value): value is string => Boolean(value));
      if (!ready.length) {
        onError('读取图片失败，请重新选择。');
        return;
      }
      onInput({ images: [...current, ...ready] });
    });
  }

  if (!active) return null;

  return (
    <section
      className="chat-pane pane"
      id="panel-chat"
      aria-label="AI 会话"
      ref={pane}
    >
      <form
        className="composer-wrap"
        onSubmit={(event) => {
          event.preventDefault();
          submitMessage();
        }}
      >
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        <div className="composer" ref={composer}>
          {(referenced ||
            input.prototypeRef ||
            (input.images?.length ?? 0) > 0) && (
            <div className="reference-row">
              {referenced && (
                <button
                  type="button"
                  className="reference-chip"
                  aria-label={`移除文档引用：${referenced.title}`}
                  onClick={() => onInput({ documentId: undefined })}
                >
                  <FileText size={12} />
                  <span>{referenced.title}</span>
                  <span data-tooltip="移除">
                    <X size={12} aria-hidden="true" />
                  </span>
                </button>
              )}
              {input.prototypeRef && (
                <button
                  type="button"
                  className="reference-chip"
                  aria-label={`移除原型引用：${input.prototypeRef}`}
                  onClick={() => onInput({ prototypeRef: undefined })}
                >
                  <BoxSelect size={12} />
                  <span>{input.prototypeRef}</span>
                  <span data-tooltip="移除">
                    <X size={12} aria-hidden="true" />
                  </span>
                </button>
              )}
              {hasImages && !acceptsImages && (
                <span className="reference-note" role="status">
                  当前模型不支持图片，发送前请换一个模型或移除参考图。
                </span>
              )}
              {(input.images ?? []).map((image, index) => (
                <div className="reference-chip screenshot-chip" key={image}>
                  <button
                    type="button"
                    className="screenshot-preview"
                    aria-label={`查看参考图 ${index + 1} 大图`}
                    aria-haspopup="dialog"
                    onClick={() => setPreviewImage(image)}
                  >
                    <img src={image} alt={`参考图 ${index + 1}`} />
                    <span>参考图 {index + 1}</span>
                  </button>
                  <IconButton
                    label={`移除参考图 ${index + 1}`}
                    onClick={() =>
                      onInput({
                        images: (input.images ?? []).filter(
                          (_, at) => at !== index,
                        ),
                      })
                    }
                  >
                    <X size={12} />
                  </IconButton>
                </div>
              ))}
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
              const images = Array.from(event.clipboardData.files).filter(
                (file) => file.type.startsWith('image/'),
              );
              if (!images.length || busy) return;
              event.preventDefault();
              addImages(images);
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
            {onNew && (
              <IconButton label="新建会话" onClick={onNew}>
                <SquarePen size={14} />
              </IconButton>
            )}
            <span className="sr-only" role="status">
              {busy
                ? '正在处理'
                : chat?.status === 'failed'
                  ? '上轮未完成'
                  : ''}
            </span>
            <div className="composer-end">
              {busy && (
                <IconButton
                  label="停止当前任务"
                  className="chat-stop"
                  onClick={onStop}
                >
                  <Square size={14} />
                </IconButton>
              )}
              <ModelPicker
                models={models}
                model={selectedModel}
                effort={selectedEffort}
                status={status}
                disabled={busy || sending}
                onChange={onInput}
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
      <ChatReplyLayer
        reply={
          visibleReply && flights.every((flight) => flight.landed)
            ? {
                id: visibleReply.id,
                text: visibleReply.text,
                status: chat?.status ?? 'idle',
                animate: animatedReplyId === visibleReply.id,
                links: visibleReply.links,
                question: visibleReply.question,
              }
            : null
        }
        onDismiss={dismissReply}
        onAnswer={answerQuestion}
        sending={sending}
        disabled={status === 'unavailable'}
        error={error}
        onJump={onJump}
      />
      <ChatFlightLayer
        flights={flights}
        onLand={landFlight}
        onDone={removeFlight}
      />
      {previewImage && (
        <ImageViewer
          src={previewImage}
          alt="截图大图"
          onClose={() => setPreviewImage(null)}
        />
      )}
    </section>
  );
}
