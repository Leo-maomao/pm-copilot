import {
  categories,
  type Doc,
  type Project,
  type Workspace,
} from '@pm-copilot/workbench-domain';
import {
  ArrowUpRight,
  Check,
  Circle,
  CloudUpload,
  FileText,
  FileUp,
  GitBranch,
  HardDrive,
  Link,
  Plug,
  X,
} from 'lucide-react';
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';
import { IconButton, Modal } from './controls';
import { Markdown } from './markdown';
import { SelectMenu } from './select-menu';
import { apiDocument, request, showError } from './state';

export type DialogMode =
  | 'project'
  | 'document'
  | 'import'
  | 'publish'
  | 'comments'
  | 'settings'
  | 'sync';

export interface ImportPayload {
  urls?: string[];
  files?: { name: string; data: string }[];
}

interface DialogProps {
  mode: DialogMode;
  project?: Project | undefined;
  doc?: Doc | undefined;
  connections: Workspace['connections'];
  onClose: () => void;
  onProject: (payload: {
    name: string;
    description?: string | undefined;
    repository?: string | undefined;
  }) => Promise<void>;
  onDocument: (payload: {
    title: string;
    category: string;
    body?: string | undefined;
  }) => Promise<void>;
  onImport: (payload: ImportPayload) => Promise<void>;
  onPublish: (payload: {
    revision: string;
    change: string;
    indexed: boolean;
    publicRead: boolean;
  }) => Promise<void>;
  onSync: () => Promise<void>;
  onOpenSync: () => void;
  onUseFeedback: (text: string) => void;
}

const labels: Record<DialogMode, string> = {
  project: '新建项目',
  document: '新建文档',
  import: '导入项目资料',
  publish: '发布到飞书',
  comments: '飞书评论',
  settings: '连接设置',
  sync: '同步设计资料',
};

export function WorkspaceDialog({
  mode,
  project,
  doc,
  connections,
  onClose,
  onProject,
  onDocument,
  onImport,
  onPublish,
  onSync,
  onOpenSync,
  onUseFeedback,
}: DialogProps) {
  const [working, setWorking] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState('');
  const label = labels[mode];
  const filePicker = useRef<HTMLInputElement>(null);
  const [localFiles, setLocalFiles] = useState<File[]>([]);
  const [links, setLinks] = useState('');
  const [category, setCategory] = useState('需求文档');

  async function submit(task: () => Promise<void>, close = true) {
    if (pending.current) return;
    pending.current = true;
    setWorking(true);
    setError('');
    try {
      await task();
      if (close) onClose();
    } catch (error) {
      setError(showError(error));
    } finally {
      pending.current = false;
      setWorking(false);
    }
  }

  function form(
    event: FormEvent<HTMLFormElement>,
    task: (data: FormData) => Promise<void>,
  ) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void submit(() => task(data));
  }

  let content: ReactNode = null;
  if (mode === 'project') {
    content = (
      <form
        className="modal-body form-stack"
        onSubmit={(event) =>
          form(event, (data) =>
            onProject({
              name: field(data, 'name'),
              description: field(data, 'description') || undefined,
              repository: field(data, 'repository') || undefined,
            }),
          )
        }
      >
        <label>
          项目名称
          <input
            name="name"
            placeholder="例如：同城运动预约"
            maxLength={100}
            required
          />
        </label>
        <label>
          背景 <span>可选</span>
          <textarea name="description" rows={3} />
        </label>
        <label>
          业务仓库链接 <span>可选、只读</span>
          <input name="repository" placeholder="https://…" />
        </label>
        <FormEnd
          working={working}
          error={error}
          label="创建项目"
          onClose={onClose}
        />
      </form>
    );
  } else if (mode === 'document' && project) {
    content = (
      <form
        className="modal-body form-stack"
        onSubmit={(event) =>
          form(event, (data) =>
            onDocument({
              title: field(data, 'title'),
              category,
              body: field(data, 'body') || undefined,
            }),
          )
        }
      >
        <label>
          标题
          <input
            name="title"
            placeholder="例如：订单退款需求"
            maxLength={120}
            required
          />
        </label>
        <div className="form-field">
          <span>文件类型</span>
          <SelectMenu
            label="文件类型"
            value={category}
            options={categories
              .filter((item) => item !== '设计稿')
              .map((item) => ({ value: item, label: item }))}
            onChange={setCategory}
          />
        </div>
        <label>
          正文 <span>可选，支持 Markdown</span>
          <textarea name="body" rows={4} />
        </label>
        <FormEnd
          working={working}
          error={error}
          label="创建文档"
          onClose={onClose}
        />
      </form>
    );
  } else if (mode === 'import') {
    content = (
      <form
        className="modal-body form-stack"
        onSubmit={(event) =>
          form(event, async () => {
            const urls = links.trim().split(/\s+/).filter(Boolean);
            if (
              localFiles.length > 6 ||
              localFiles.some((file) => file.size > 1_000_000)
            ) {
              throw new Error('单次最多导入 6 份文件，每份不超过 1 MB。');
            }
            if (urls.length === 0 && localFiles.length === 0)
              throw new Error('请选择文件或粘贴飞书链接。');
            const files = await Promise.all(localFiles.map(encodeFile));
            await onImport({
              ...(urls.length ? { urls } : {}),
              ...(files.length ? { files } : {}),
            });
          })
        }
      >
        <div className="form-field">
          <input
            ref={filePicker}
            type="file"
            hidden
            multiple
            accept=".md,.markdown,.txt,.png,.jpeg,.jpg,.webp,.gif"
            onChange={(event) =>
              setLocalFiles(Array.from(event.target.files ?? []))
            }
          />
          <button
            className="file-pick"
            type="button"
            onClick={() => filePicker.current?.click()}
          >
            <FileUp size={17} />
            <span>
              <strong>选择本地文件</strong>
              <small>Markdown、文本或图片 · 最多 6 份，每份 1 MB</small>
            </span>
          </button>
          {localFiles.length > 0 && (
            <ul className="import-file-list" aria-label="已选择的文件">
              {localFiles.map((file) => (
                <li key={`${file.name}-${file.size}-${file.lastModified}`}>
                  <FileText size={14} />
                  {file.name}
                </li>
              ))}
            </ul>
          )}
        </div>
        <label>
          飞书文档链接 <span>{connections.feishu ? '每行一个' : '未连接'}</span>
          <textarea
            name="urls"
            rows={3}
            placeholder="https://…feishu.cn/docx/…"
            disabled={!connections.feishu}
            value={links}
            onChange={(event) => setLinks(event.target.value)}
          />
        </label>
        <FormEnd
          working={working}
          error={error}
          label="导入资料"
          disabled={!localFiles.length && !links.trim()}
          onClose={onClose}
        />
      </form>
    );
  } else if (mode === 'publish' && project && doc) {
    content = (
      <Publication
        project={project}
        doc={doc}
        connected={connections.feishu}
        working={working}
        error={error}
        onPublish={(payload) => {
          void submit(() => onPublish(payload));
        }}
        onClose={onClose}
      />
    );
  } else if (mode === 'comments' && project && doc?.publication) {
    content = (
      <PublicationComments
        path={apiDocument(project.id, doc.id)}
        connected={connections.feishu}
        url={doc.publication.url}
        onUseFeedback={onUseFeedback}
        onClose={onClose}
      />
    );
  } else if (mode === 'sync') {
    content = (
      <div className="modal-body form-stack">
        <div className="callout">
          <GitBranch size={17} />
          <span>
            {connections.git
              ? '同步项目资料和原型，不包含会话和凭据。'
              : '没有已验证的私有仓库，项目资料不会上传。'}
          </span>
        </div>
        <FormEnd
          working={working}
          error={error}
          label="同步到 Git"
          disabled={!connections.git}
          type="button"
          onClick={() => void submit(onSync)}
          onClose={onClose}
        />
      </div>
    );
  } else if (mode === 'settings') {
    content = (
      <div className="modal-body form-stack">
        <div className="connection-list">
          <Connection label="SeaWork 模型" connected={connections.agent} />
          <Connection label="飞书文档" connected={connections.feishu} />
          <Connection label="私有 Git 同步" connected={connections.git} />
          <button
            className="secondary-button settings-sync"
            type="button"
            onClick={onOpenSync}
          >
            <CloudUpload size={14} />
            同步资料…
          </button>
          <div className="connection-row">
            <HardDrive size={18} />
            <div>
              <strong>本地存储</strong>
            </div>
          </div>
        </div>
        <div className="form-actions">
          <button className="primary-button" type="button" onClick={onClose}>
            完成
          </button>
        </div>
      </div>
    );
  }

  return (
    <Modal
      label={label}
      onClose={() => {
        if (!pending.current) onClose();
      }}
    >
      <header className="modal-header">
        <h2>{label}</h2>
        <IconButton label="关闭" onClick={onClose} disabled={working}>
          <X size={18} />
        </IconButton>
      </header>
      {content}
    </Modal>
  );
}

function encodeFile(file: File): Promise<{ name: string; data: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve({ name: file.name, data: reader.result })
        : reject(new Error(`无法读取 ${file.name}`));
    reader.onerror = () => reject(new Error(`无法读取 ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function field(data: FormData, name: string) {
  return String(data.get(name) ?? '').trim();
}

function Connection({
  label,
  connected,
}: {
  label: string;
  connected: boolean;
}) {
  return (
    <div className="connection-row">
      <Plug size={18} />
      <div>
        <strong>{label}</strong>
      </div>
      <span
        className={`connection-state ${connected ? 'connection-state--on' : ''}`}
      >
        {connected ? <Check size={13} /> : <Circle size={10} />}
        {connected ? '可用' : '未连接'}
      </span>
    </div>
  );
}

function FormEnd({
  working,
  error,
  label,
  disabled,
  type = 'submit',
  onClick,
  onClose,
}: {
  working: boolean;
  error: string;
  label: string;
  disabled?: boolean;
  type?: 'submit' | 'button';
  onClick?: () => void;
  onClose: () => void;
}) {
  return (
    <>
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        <button
          type="button"
          className="secondary-button"
          onClick={onClose}
          disabled={working}
        >
          {disabled ? '关闭' : '取消'}
        </button>
        <button
          type={type}
          className="primary-button"
          disabled={working || disabled}
          onClick={onClick}
        >
          {working ? '处理中…' : label}
        </button>
      </div>
    </>
  );
}

interface PublishPreview {
  body: string;
  revision: string;
  blocked?: string | undefined;
}
interface Comment {
  id: string;
  text: string;
  author?: string | undefined;
}

function Publication({
  project,
  doc,
  connected,
  working,
  error,
  onPublish,
  onClose,
}: {
  project: Project;
  doc: Doc;
  connected: boolean;
  working: boolean;
  error: string;
  onPublish: (values: {
    revision: string;
    change: string;
    indexed: boolean;
    publicRead: boolean;
  }) => void;
  onClose: () => void;
}) {
  const path = apiDocument(project.id, doc.id);
  const isRequirement = doc.category === '需求文档';
  const updatesOriginal = Boolean(doc.publication || doc.source?.owned);
  const [change, setChange] = useState('');
  const [review, setReview] = useState<{
    change: string;
    revision: string;
    preview: PublishPreview;
  }>();
  const [previewError, setPreviewError] = useState('');
  const preview =
    review?.change === change && review.revision === doc.revision
      ? review.preview
      : undefined;
  const [indexed, setIndexed] = useState(doc.publication?.indexed ?? false);
  const [publicRead, setPublicRead] = useState(true);
  useEffect(() => {
    let ignored = false;
    const revision = doc.revision;
    const timer = window.setTimeout(
      () => {
        setPreviewError('');
        void request<PublishPreview>(`${path}/publication-preview`, {
          method: 'POST',
          body: { change },
        }).then(
          (data) => {
            if (!ignored) setReview({ change, revision, preview: data });
          },
          (error) => {
            if (!ignored) setPreviewError(showError(error));
          },
        );
      },
      change ? 500 : 0,
    );
    return () => {
      ignored = true;
      window.clearTimeout(timer);
    };
  }, [path, change, doc.revision]);

  return (
    <form
      className="modal-body form-stack"
      onSubmit={(event) => {
        event.preventDefault();
        if (
          !working &&
          preview &&
          connected &&
          !preview.blocked &&
          (!isRequirement || change.trim())
        )
          onPublish({
            revision: preview.revision,
            change,
            indexed,
            publicRead,
          });
      }}
    >
      <p className="publication-title">
        <FileText size={18} />
        <strong>{doc.title}</strong>
      </p>
      <p>{updatesOriginal ? '更新原文，保留链接' : '创建新的飞书文档'}</p>
      {!connected && (
        <div className="callout">
          <Plug size={16} />
          <span>飞书未连接，仅预览</span>
        </div>
      )}
      {preview?.blocked && (
        <p className="inline-error" role="alert">
          {preview.blocked}
        </p>
      )}
      {previewError && (
        <p className="inline-error" role="alert">
          {previewError}
        </p>
      )}
      {isRequirement && (
        <label>
          本次业务变化
          <input
            name="change"
            autoComplete="off"
            disabled={working}
            value={change}
            onChange={(event) => setChange(event.target.value)}
            maxLength={800}
            placeholder="例如：增加已约满提示，并允许用户返回重选时段"
          />
        </label>
      )}
      <section className="publication-preview" aria-label="正文发布预览">
        {preview ? (
          <Markdown text={preview.body} omitTitle projectId={project.id} />
        ) : (
          !previewError && (
            <p className="muted" role="status">
              正在准备发布预览…
            </p>
          )
        )}
      </section>
      {connected && !updatesOriginal && (
        <label className="checkbox-line">
          <input
            type="checkbox"
            disabled={working}
            checked={publicRead}
            onChange={(event) => setPublicRead(event.target.checked)}
          />
          <span className="checkbox-face" aria-hidden="true">
            <Check size={12} />
          </span>
          <span>获得链接的人可阅读（需飞书授权）</span>
        </label>
      )}
      {connected && (
        <label className="checkbox-line">
          <input
            type="checkbox"
            disabled={working}
            checked={indexed}
            onChange={(event) => setIndexed(event.target.checked)}
          />
          <span className="checkbox-face" aria-hidden="true">
            <Check size={12} />
          </span>
          <span>加入项目分享目录</span>
        </label>
      )}
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        <button
          type="button"
          className="secondary-button"
          onClick={onClose}
          disabled={working}
        >
          关闭
        </button>
        <button
          className="primary-button"
          type="submit"
          disabled={
            !connected ||
            !preview ||
            Boolean(preview.blocked) ||
            working ||
            (isRequirement && !change.trim())
          }
        >
          <CloudUpload size={14} />
          {working ? '正在发布…' : updatesOriginal ? '确认更新' : '确认发布'}
        </button>
      </div>
    </form>
  );
}

function PublicationComments({
  path,
  connected,
  url,
  onUseFeedback,
  onClose,
}: {
  path: string;
  connected: boolean;
  url: string;
  onUseFeedback: (text: string) => void;
  onClose: () => void;
}) {
  const [comments, setComments] = useState<Comment[]>();
  const [commentError, setCommentError] = useState('');
  const [loadingComments, setLoadingComments] = useState(false);
  async function readComments() {
    setCommentError('');
    setLoadingComments(true);
    try {
      const response = await request<{ comments: Comment[] }>(
        `${path}/comments`,
      );
      setComments(response.comments);
    } catch (error) {
      setCommentError(showError(error));
    } finally {
      setLoadingComments(false);
    }
  }

  return (
    <div className="modal-body form-stack publication-comments">
      <div className="icon-row">
        {url.startsWith('https://') && (
          <a
            className="secondary-button"
            href={url}
            target="_blank"
            rel="noreferrer"
          >
            <Link size={13} /> 打开飞书 <ArrowUpRight size={12} />
          </a>
        )}
        {connected && (
          <button
            className="secondary-button"
            type="button"
            disabled={loadingComments}
            onClick={() => void readComments()}
          >
            {loadingComments
              ? '正在读取…'
              : comments
                ? '重新读取'
                : '读取飞书评论'}
          </button>
        )}
      </div>
      {!connected && <p className="muted">飞书未连接，请在飞书查看评论。</p>}
      {commentError && (
        <p className="inline-error" role="alert">
          {commentError}
        </p>
      )}
      {comments &&
        (comments.length === 0 ? (
          <p className="muted" role="status">
            暂无评论。
          </p>
        ) : (
          <ul>
            {comments.map((comment) => (
              <li key={comment.id}>
                <strong>{comment.author || '飞书读者'}</strong>
                <p>{comment.text}</p>
              </li>
            ))}
          </ul>
        ))}
      <div className="form-actions">
        <button className="secondary-button" type="button" onClick={onClose}>
          关闭
        </button>
        {comments && comments.length > 0 && (
          <button
            className="primary-button"
            type="button"
            onClick={() =>
              onUseFeedback(
                comments
                  .map(
                    (comment) =>
                      `${comment.author ?? '飞书读者'}：${comment.text}`,
                  )
                  .join('\n')
                  .slice(0, 14000),
              )
            }
          >
            带入新会话
          </button>
        )}
      </div>
    </div>
  );
}
