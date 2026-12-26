import { Input, Textarea } from '@pm-copilot/ui';
import {
  type Doc,
  type Project,
  projectCategories,
  type Workspace,
} from '@pm-copilot/workbench-domain';
import { GitBranch, X } from 'lucide-react';
import {
  type FormEvent,
  type ReactNode,
  type Ref,
  useRef,
  useState,
} from 'react';
import { IconButton, Modal } from './controls';
import { showError } from './state';

export type DialogMode =
  | 'project'
  | 'edit-project'
  | 'delete-project'
  | 'delete-document'
  | 'delete-category'
  | 'sync';

interface DialogProps {
  mode: DialogMode;
  project?: Project | undefined;
  doc?: Doc | undefined;
  category?: string | undefined;
  connections: Workspace['connections'];
  onClose: () => void;
  onProject: (payload: {
    name: string;
    links?: string[] | undefined;
    codexProjects?: string[] | undefined;
  }) => Promise<void>;
  onDelete: () => Promise<void>;
  onSync: () => Promise<void>;
}

const labels: Record<DialogMode, string> = {
  project: '新建项目',
  'edit-project': '编辑项目',
  'delete-project': '删除项目',
  'delete-document': '删除文档',
  'delete-category': '删除目录',
  sync: '同步设计资料',
};

export function WorkspaceDialog({
  mode,
  project,
  doc,
  category,
  connections,
  onClose,
  onProject,
  onDelete,
  onSync,
}: DialogProps) {
  const [working, setWorking] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState('');
  const label = labels[mode];
  const projectNameField = useRef<HTMLInputElement>(null);
  const deleteCancelButton = useRef<HTMLButtonElement>(null);
  const projectForm = mode === 'project' || mode === 'edit-project';
  const deleteForm = mode === 'delete-project' || mode === 'delete-document';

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
  if (projectForm) {
    const existing = mode === 'edit-project' ? project : undefined;
    content = (
      <form
        className="modal-body form-stack"
        autoComplete="off"
        onSubmit={(event) =>
          form(event, (data) =>
            onProject({
              name: field(data, 'name'),
              links: field(data, 'links').split(/\s+/).filter(Boolean),
              codexProjects: field(data, 'codexProjects')
                .split(/\n/)
                .map((name) => name.trim())
                .filter(Boolean),
            }),
          )
        }
      >
        <label htmlFor="project-name">
          项目名称
          <Input
            ref={projectNameField}
            id="project-name"
            name="name"
            autoComplete="off"
            placeholder="例如：同城运动预约"
            defaultValue={existing?.name}
            maxLength={180}
            required
          />
        </label>
        <label htmlFor="project-links">
          项目链接 <span>可选，每行一个，最多 20 个</span>
          <Textarea
            id="project-links"
            name="links"
            autoComplete="off"
            rows={3}
            placeholder="https://…"
            defaultValue={existing?.links?.join('\n')}
          />
        </label>
        <label htmlFor="project-codex-projects">
          Codex 项目 <span>可选，每行一个，用于让 Codex 写入本工作台项目</span>
          <Textarea
            id="project-codex-projects"
            name="codexProjects"
            autoComplete="off"
            rows={3}
            placeholder="例如：SeaVideo\nSeaVideo Agent"
            defaultValue={existing?.codexProjects?.join('\n')}
          />
        </label>
        <FormEnd
          working={working}
          error={error}
          label={existing ? '保存项目' : '创建项目'}
          onClose={onClose}
        />
      </form>
    );
  } else if (deleteForm) {
    const deletingProject = mode === 'delete-project';
    content = (
      <form
        className="modal-body form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void submit(onDelete);
        }}
      >
        <p className="delete-summary">
          删除「
          {deletingProject ? project?.name : doc?.title}
          」？
          {deletingProject
            ? '项目资料和原型会一并删除，且无法撤销。'
            : '此操作无法撤销。'}
        </p>
        <FormEnd
          working={working}
          error={error}
          label={label}
          destructive
          cancelRef={deleteCancelButton}
          onClose={onClose}
        />
      </form>
    );
  } else if (mode === 'delete-category') {
    const docs =
      project?.documents.filter((item) => item.category === category) ?? [];
    const blocked =
      project && projectCategories(project).length <= 1
        ? '至少需要保留一个文档目录。'
        : '';
    const description =
      docs.length > 0
        ? `目录「${category}」下还有 ${docs.length} 个文档。删除目录会同时删除这些文档，此操作无法撤销。`
        : `确认删除目录「${category}」？删除后此目录会消失，此操作无法撤销。`;
    content = (
      <form
        className="modal-body form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          if (!blocked) void submit(onDelete);
        }}
      >
        <p className="delete-summary">{blocked || description}</p>
        {blocked ? (
          <div className="form-actions">
            <button
              ref={deleteCancelButton}
              type="button"
              className="secondary-button"
              onClick={onClose}
            >
              知道了
            </button>
          </div>
        ) : (
          <FormEnd
            working={working}
            error={error}
            label={docs.length > 0 ? '删除目录及文档' : '删除目录'}
            destructive
            cancelRef={deleteCancelButton}
            onClose={onClose}
          />
        )}
      </form>
    );
  } else if (mode === 'sync') {
    content = (
      <div className="modal-body form-stack">
        <div className="callout">
          <GitBranch size={17} />
          <span>
            {connections?.git
              ? '同步项目资料和原型，不包含凭据。'
              : '没有已验证的私有仓库，项目资料不会上传。'}
          </span>
        </div>
        <FormEnd
          working={working}
          error={error}
          label="同步到 Git"
          disabled={!connections?.git}
          type="button"
          onClick={() => void submit(onSync)}
          onClose={onClose}
        />
      </div>
    );
  }

  return (
    <Modal
      label={label}
      {...(projectForm
        ? { initialFocus: projectNameField }
        : deleteForm || mode === 'delete-category'
          ? { initialFocus: deleteCancelButton }
          : {})}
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

function field(data: FormData, name: string) {
  return String(data.get(name) ?? '').trim();
}

function FormEnd({
  working,
  error,
  label,
  disabled,
  destructive,
  cancelRef,
  type = 'submit',
  onClick,
  onClose,
}: {
  working: boolean;
  error: string;
  label: string;
  disabled?: boolean;
  destructive?: boolean;
  cancelRef?: Ref<HTMLButtonElement>;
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
          ref={cancelRef}
          type="button"
          className="secondary-button"
          onClick={onClose}
          disabled={working}
        >
          {disabled ? '关闭' : '取消'}
        </button>
        <button
          type={type}
          className={
            destructive ? 'primary-button danger-button' : 'primary-button'
          }
          disabled={working || disabled}
          onClick={onClick}
        >
          {working ? '处理中…' : label}
        </button>
      </div>
    </>
  );
}
