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
  GitBranch,
  HardDrive,
  Link,
  Plug,
  X,
} from 'lucide-react';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { IconButton, Modal } from './controls';
import { Markdown } from './markdown';
import { apiDocument, request, showError } from './state';

export type DialogMode =
  | 'project'
  | 'document'
  | 'import'
  | 'publish'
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
  onUseFeedback: (text: string) => void;
}

const labels: Record<DialogMode, string> = {
  project: '新建项目',
  document: '新建文档',
  import: '导入项目资料',
  publish: '发布到飞书',
  settings: '连接与本地存储',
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
  onUseFeedback,
}: DialogProps) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const label = labels[mode];
  const [localFiles, setLocalFiles] = useState<File[]>([]);
  const [links, setLinks] = useState('');

  async function submit(task: () => Promise<void>, close = true) {
    setWorking(true);
    setError('');
    try {
      await task();
      if (close) onClose();
    } catch (error) {
      setError(showError(error));
    } finally {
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
          <textarea
            name="description"
            rows={3}
            placeholder="哪类用户遇到了什么问题？也可以稍后在会话里说。"
          />
        </label>
        <label>
          业务仓库链接 <span>可选、只读</span>
          <input name="repository" placeholder="https://…" />
        </label>
        <p className="muted">
          没有仓库也可以创建项目。添加链接不会修改业务代码。
        </p>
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
              category: field(data, 'category'),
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
        <label>
          文件类型
          <select name="category" defaultValue="需求文档">
            {categories
              .filter((category) => category !== '设计稿')
              .map((category) => (
                <option key={category}>{category}</option>
              ))}
          </select>
        </label>
        <label>
          正文 <span>可选，支持 Markdown</span>
          <textarea
            name="body"
            rows={4}
            placeholder="可留空，随后在会话中让 AI 起草。"
          />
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
        <p>
          文件作为项目参考保存，不改动原始资料。设计图会放入「设计稿」，不是交互原型。
        </p>
        <label>
          本地文件<span> · Markdown、文本、PNG、JPEG、WebP、GIF</span>
          <input
            type="file"
            name="files"
            multiple
            accept=".md,.markdown,.txt,.png,.jpeg,.jpg,.webp,.gif"
            onChange={(event) =>
              setLocalFiles(Array.from(event.target.files ?? []))
            }
          />
        </label>
        <p className="muted">单次最多 6 份，每份不超过 1 MB。</p>
        {!connections.feishu && (
          <div className="callout">
            <Plug size={16} />
            <span>
              飞书尚未连接。配置本地服务的飞书授权后，才能读取真实文档和图片。
            </span>
          </div>
        )}
        <label>
          飞书文档链接 <span>每行一个，仅导入有权限的文档</span>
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
              ? '将可入库的设计资料和原型同步至已验证的私有仓库。会话、凭据及本机路径不参与同步。'
              : '没有可用的私有设计资料仓库。未确认私库及入库权限前，不会上传任何项目资料。'}
          </span>
        </div>
        <p>同步与飞书发布相互独立，不会修改项目关联的业务仓库。</p>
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
          <Connection
            label="SeaWork 模型"
            connected={connections.agent}
            description={
              connections.agent
                ? '通过本地代理处理会话和资料修改。'
                : '未连接真实模型。虚构样例中的本地演示为固定交互，不会调用 AI。'
            }
          />
          <Connection
            label="飞书文档"
            connected={connections.feishu}
            description={
              connections.feishu
                ? '可导入有权访问的资料，手动发布自己的文档，并按需读取评论。'
                : '需要在本地服务配置飞书授权。未连接时仍可检查发布预览，不会创建文档或分享链接。'
            }
          />
          <Connection
            label="私有 Git 同步"
            connected={connections.git}
            description={
              connections.git
                ? '仅同步允许入库的设计资料。'
                : '必须先确认仓库私有和入库范围，才允许同步。'
            }
          />
          <div className="connection-row">
            <HardDrive size={18} />
            <div>
              <strong>本地存储</strong>
              <p>项目内容和会话保存在本机。会话和运行状态不同步。</p>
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
    <Modal label={label} onClose={onClose}>
      <header className="modal-header">
        <h2>{label}</h2>
        <IconButton label="关闭" onClick={onClose}>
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
  description,
  connected,
}: {
  label: string;
  description: string;
  connected: boolean;
}) {
  return (
    <div className="connection-row">
      <Plug size={18} />
      <div>
        <strong>{label}</strong>
        <p>{description}</p>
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
        <button type="button" className="secondary-button" onClick={onClose}>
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
  onUseFeedback,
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
  onUseFeedback: (text: string) => void;
}) {
  const path = apiDocument(project.id, doc.id);
  const isRequirement = doc.category === '需求文档';
  const [change, setChange] = useState('');
  const [review, setReview] = useState<{
    change: string;
    preview: PublishPreview;
  }>();
  const [previewError, setPreviewError] = useState('');
  const preview = review?.change === change ? review.preview : undefined;
  const [indexed, setIndexed] = useState(doc.publication?.indexed ?? false);
  const [publicRead, setPublicRead] = useState(true);
  const [comments, setComments] = useState<Comment[]>();
  const [commentError, setCommentError] = useState('');
  const [loadingComments, setLoadingComments] = useState(false);
  useEffect(() => {
    let ignored = false;
    const timer = window.setTimeout(
      () => {
        setPreviewError('');
        void request<PublishPreview>(`${path}/publication-preview`, {
          method: 'POST',
          body: { change },
        }).then(
          (data) => {
            if (!ignored) setReview({ change, preview: data });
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
  }, [path, change]);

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
    <form
      className="modal-body form-stack"
      onSubmit={(event) => {
        event.preventDefault();
        if (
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
      <p>
        {doc.publication || doc.source?.owned
          ? '更新自己的原文，沿用原飞书链接。'
          : '创建属于你的飞书文档，不修改导入资料的原文。'}
      </p>
      {!connected && (
        <div className="callout">
          <Plug size={16} />
          <span>飞书未连接。这里是本地发布预览，不会发送给同事。</span>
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
      {!doc.publication && !doc.source?.owned && (
        <label className="checkbox-line">
          <input
            type="checkbox"
            checked={publicRead}
            onChange={(event) => setPublicRead(event.target.checked)}
          />
          <span>请求任何获得链接的人可阅读（不可编辑）</span>
        </label>
      )}
      <p className="muted">
        实际权限依飞书授权而定；调整或关闭分享请前往飞书。
      </p>
      <label className="checkbox-line">
        <input
          type="checkbox"
          checked={indexed}
          onChange={(event) => setIndexed(event.target.checked)}
        />
        <span>将这份文档加入项目分享目录</span>
      </label>
      {doc.publication && (
        <div className="publication-comments">
          <div className="icon-row">
            {doc.publication.url.startsWith('https://') && (
              <a
                className="secondary-button"
                href={doc.publication.url}
                target="_blank"
                rel="noreferrer"
              >
                <Link size={13} />
                打开飞书
                <ArrowUpRight size={12} />
              </a>
            )}
            <button
              className="secondary-button"
              type="button"
              disabled={!connected || loadingComments}
              onClick={() => void readComments()}
            >
              {loadingComments ? '正在读取…' : '读取飞书评论'}
            </button>
          </div>
          {commentError && (
            <p className="inline-error" role="alert">
              {commentError}
            </p>
          )}
          {comments && comments.length > 0 && (
            <button
              type="button"
              className="secondary-button"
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
              带入会话
            </button>
          )}
          {comments &&
            (comments.length === 0 ? (
              <p className="muted">飞书没有返回评论。</p>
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
        </div>
      )}
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        <button type="button" className="secondary-button" onClick={onClose}>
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
          {working ? '正在发布…' : doc.publication ? '确认更新' : '确认发布'}
        </button>
      </div>
    </form>
  );
}
