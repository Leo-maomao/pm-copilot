import { ImagePlus, Maximize2, Pencil, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { DisplayRequirement, PreviewImage } from './manager-types.js';
import {
  getWriteError,
  RequirementRequestError,
  readImageUrl,
} from './requirement-source.js';
import { useModalDialog } from './use-modal-dialog.js';

const imageExtensions: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico',
  'image/apng': 'apng',
};

export function ImagePreview({
  image,
  onClose,
}: {
  image: PreviewImage | undefined;
  onClose: () => void;
}): React.JSX.Element | null {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const isOpen = Boolean(image);
  const dialogRef = useModalDialog(isOpen);

  useEffect(() => {
    if (isOpen) closeButtonRef.current?.focus();
  }, [isOpen]);

  if (!image) return null;

  return (
    <dialog
      aria-label={`图示预览：${image.alt}`}
      className="image-preview"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
      ref={dialogRef}
    >
      <button
        aria-label="关闭图示预览"
        className="image-preview-close"
        onClick={onClose}
        ref={closeButtonRef}
        type="button"
      >
        <X aria-hidden="true" size={20} />
      </button>
      <img alt={image.alt} src={image.src} />
    </dialog>
  );
}

export function VisualEditorDialog({
  item,
  onClose,
  onDelete,
  onGroupsChange,
  onPreview,
  onRequestEditing,
  onRename,
  onRenameVisual,
  onSave,
  onVisualMove,
  startTitleEditing = false,
}: {
  item: DisplayRequirement | undefined;
  onClose: () => void;
  onDelete: (
    item: DisplayRequirement,
    path: string,
  ) => Promise<DisplayRequirement>;
  onGroupsChange: (
    item: DisplayRequirement,
    input: Readonly<{ action: 'add' | 'remove'; sectionIndex?: number }>,
  ) => Promise<DisplayRequirement>;
  onPreview: (image: PreviewImage) => void;
  onRequestEditing: () => void;
  onRename: (
    item: DisplayRequirement,
    title: string,
  ) => Promise<DisplayRequirement>;
  onRenameVisual: (
    item: DisplayRequirement,
    input: Readonly<{ alt: string; path: string }>,
  ) => Promise<DisplayRequirement>;
  onSave: (
    item: DisplayRequirement,
    input: Readonly<{ data: string; filename: string; sectionIndex: number }>,
  ) => Promise<DisplayRequirement>;
  onVisualMove: (
    item: DisplayRequirement,
    input: Readonly<{
      insertAfter?: boolean;
      path: string;
      targetPath?: string;
      targetSectionIndex: number;
    }>,
  ) => Promise<DisplayRequirement>;
  startTitleEditing?: boolean;
}): React.JSX.Element | null {
  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileTargetRef = useRef(0);
  const moveControls = useRef(new Map<string, HTMLSelectElement>());
  const pendingMoveFocus = useRef<string | undefined>(undefined);
  const cancelTitleBlur = useRef(false);
  const cancelImageNameBlur = useRef(false);
  const pasteTargetRef = useRef(0);
  const [currentItem, setCurrentItem] = useState(item);
  const dialogRef = useModalDialog(Boolean(currentItem));
  const [error, setError] = useState<string>();
  const [needsUnlock, setNeedsUnlock] = useState(false);
  const [title, setTitle] = useState(item?.requirement.document.title ?? '');
  const [pasteTarget, setPasteTarget] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const isSavingRef = useRef(false);

  function setSaving(value: boolean): void {
    isSavingRef.current = value;
    setIsSaving(value);
  }

  function selectPasteTarget(sectionIndex: number): void {
    pasteTargetRef.current = sectionIndex;
    setPasteTarget(sectionIndex);
  }

  function showSaveError(error: unknown, operation: string): void {
    setNeedsUnlock(
      error instanceof RequirementRequestError && error.status === 403,
    );
    setError(getWriteError(error, operation));
  }

  function closeEditor(): void {
    if (!isSavingRef.current) onClose();
  }
  const [isTitleEditing, setIsTitleEditing] = useState(false);
  const [editingImagePath, setEditingImagePath] = useState<string>();
  const [imageNameDraft, setImageNameDraft] = useState('');
  const [draggingPath, setDraggingPath] = useState<string>();
  const [dropTarget, setDropTarget] =
    useState<
      Readonly<{
        insertAfter: boolean;
        path: string;
        sectionIndex: number;
      }>
    >();
  useEffect(() => {
    setCurrentItem(item);
    setError(undefined);
    setNeedsUnlock(false);
    setTitle(item?.requirement.document.title ?? '');
    setPasteTarget(0);
    setIsTitleEditing(Boolean(item && startTitleEditing));
    setEditingImagePath(undefined);
  }, [item, startTitleEditing]);
  useEffect(() => {
    if (!isSaving && pendingMoveFocus.current) {
      moveControls.current.get(pendingMoveFocus.current)?.focus();
      pendingMoveFocus.current = undefined;
    }
  }, [isSaving]);
  if (!currentItem) return null;
  const activeItem = currentItem;

  async function updateTitle(): Promise<void> {
    if (isSavingRef.current) return;
    const nextTitle = title.trim();
    if (!nextTitle || nextTitle === activeItem.requirement.document.title)
      return;
    setSaving(true);
    setError(undefined);
    try {
      setCurrentItem(await onRename(activeItem, nextTitle));
      setIsTitleEditing(false);
    } catch (error) {
      showSaveError(error, '保存需求名称');
    } finally {
      setSaving(false);
    }
  }

  function cancelTitleEdit(): void {
    cancelTitleBlur.current = true;
    setTitle(activeItem.requirement.document.title);
    setIsTitleEditing(false);
  }

  async function pasteImage(
    event: React.ClipboardEvent<HTMLElement>,
    sectionIndex = pasteTargetRef.current,
  ): Promise<void> {
    if (isSavingRef.current) return;
    const clipboardImage = Array.from(event.clipboardData.items).find((entry) =>
      entry.type.startsWith('image/'),
    );
    const image = clipboardImage?.getAsFile();
    if (!image) return;
    event.preventDefault();
    await saveImage(image, sectionIndex);
  }

  async function saveImage(image: File, sectionIndex: number): Promise<void> {
    if (isSavingRef.current) return;
    const filenameExtension = image.name.split('.').pop()?.toLowerCase();
    const imageType =
      image.type.toLowerCase() ||
      Object.entries(imageExtensions).find(
        ([, extension]) =>
          extension === filenameExtension ||
          (extension === 'jpg' && filenameExtension === 'jpeg'),
      )?.[0];
    const extension = imageType ? imageExtensions[imageType] : undefined;
    if (!extension) {
      setNeedsUnlock(false);
      setError(
        '无法识别或不支持此图片格式，请选择 PNG、JPEG、GIF、WebP、SVG、AVIF、BMP、ICO 或 APNG 图片。',
      );
      return;
    }
    setSaving(true);
    setError(undefined);
    try {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(reader.error);
        reader.onload = () => resolve(String(reader.result));
        reader.readAsDataURL(image);
      });
      setCurrentItem(
        await onSave(activeItem, {
          data: image.type
            ? data
            : data.replace(/^data:[^,]*,/, `data:${imageType};base64,`),
          filename: `image-${Date.now()}.${extension}`,
          sectionIndex,
        }),
      );
    } catch (error) {
      showSaveError(error, '保存图示');
    } finally {
      setSaving(false);
    }
  }

  async function changeGroups(
    input: Readonly<{ action: 'add' | 'remove'; sectionIndex?: number }>,
  ): Promise<void> {
    if (isSavingRef.current) return;
    setSaving(true);
    setError(undefined);
    try {
      const next = await onGroupsChange(activeItem, input);
      setCurrentItem(next);
      selectPasteTarget(
        Math.min(
          pasteTargetRef.current,
          next.requirement.document.sections.length - 1,
        ),
      );
    } catch (error) {
      showSaveError(error, '修改分割线');
    } finally {
      setSaving(false);
    }
  }

  async function deleteImage(path: string): Promise<void> {
    if (isSavingRef.current) return;
    setSaving(true);
    setError(undefined);
    try {
      setCurrentItem(await onDelete(activeItem, path));
    } catch (error) {
      showSaveError(error, '删除图示');
    } finally {
      setSaving(false);
    }
  }

  async function updateImageName(path: string, alt: string): Promise<void> {
    if (isSavingRef.current) return;
    const nextAlt = alt.trim();
    const currentAlt = activeItem.requirement.document.sections
      .flatMap((section) => section.images)
      .find((image) => image.path === path)?.alt;
    if (!nextAlt || nextAlt === currentAlt) {
      setEditingImagePath(undefined);
      return;
    }
    setSaving(true);
    setError(undefined);
    try {
      setCurrentItem(await onRenameVisual(activeItem, { alt: nextAlt, path }));
      setEditingImagePath(undefined);
    } catch (error) {
      showSaveError(error, '保存图片名称');
    } finally {
      setSaving(false);
    }
  }

  async function moveImage(
    targetSectionIndex: number,
    targetPath?: string,
    insertAfter?: boolean,
    path = draggingPath,
    restoreFocus = false,
  ): Promise<void> {
    if (isSavingRef.current || !path || path === targetPath) return;
    if (restoreFocus) pendingMoveFocus.current = path;
    setSaving(true);
    setError(undefined);
    try {
      setCurrentItem(
        await onVisualMove(activeItem, {
          path,
          targetSectionIndex,
          ...(insertAfter ? { insertAfter: true } : {}),
          ...(targetPath ? { targetPath } : {}),
        }),
      );
    } catch (error) {
      showSaveError(error, '移动图示');
    } finally {
      setDraggingPath(undefined);
      setDropTarget(undefined);
      setSaving(false);
    }
  }

  return (
    <dialog
      aria-label="编辑图示"
      className="visual-editor-dialog"
      onCancel={(event) => {
        event.preventDefault();
        closeEditor();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) closeEditor();
        else if (
          isTitleEditing &&
          !(
            event.target instanceof Element &&
            event.target.closest('.visual-editor-title')
          )
        ) {
          void updateTitle();
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault();
          closeEditor();
        }
      }}
      ref={dialogRef}
      onPaste={(event) => void pasteImage(event)}
    >
      <section className="visual-editor-content">
        <header>
          {isTitleEditing ? (
            <input
              aria-label="需求名称"
              autoFocus
              className="visual-editor-title"
              disabled={isSaving}
              onBlur={() => {
                if (cancelTitleBlur.current) {
                  cancelTitleBlur.current = false;
                  return;
                }
                void updateTitle();
              }}
              onChange={(event) => setTitle(event.target.value)}
              onFocus={(event) => {
                if (startTitleEditing) event.currentTarget.select();
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur();
                if (event.key === 'Escape') {
                  event.preventDefault();
                  cancelTitleEdit();
                }
              }}
              value={title}
            />
          ) : (
            <button
              aria-label="编辑需求名称"
              className="visual-editor-title-display"
              onClick={() => {
                cancelTitleBlur.current = false;
                setIsTitleEditing(true);
              }}
              type="button"
            >
              <span>{activeItem.requirement.document.title}</span>
              <Pencil aria-hidden="true" size={15} />
            </button>
          )}
          <button
            aria-label="关闭编辑图示"
            className="visual-editor-close"
            disabled={isSaving}
            onClick={closeEditor}
            type="button"
          >
            <X aria-hidden="true" size={18} />
          </button>
        </header>
        {isSaving && (
          <p className="visual-editor-saving" role="status">
            正在保存图示修改…
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        {error && needsUnlock && (
          <button onClick={onRequestEditing} type="button">
            重新解锁
          </button>
        )}
        <input
          accept="image/*"
          aria-label="选择图示图片"
          className="visually-hidden"
          disabled={isSaving}
          onChange={(event) => {
            const image = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (image) void saveImage(image, fileTargetRef.current);
          }}
          ref={imageInputRef}
          tabIndex={-1}
          type="file"
        />
        <div className="visual-group-list">
          {activeItem.requirement.document.sections.map((section, index) => (
            <div
              className="visual-group"
              key={[
                index,
                section.title,
                ...section.images.map((image) => image.path),
              ].join('|')}
            >
              <div className="visual-group-images">
                {section.images.map((image) => (
                  <fieldset
                    className={`visual-group-image-item ${draggingPath === image.path ? 'visual-group-image-item--dragging' : ''} ${dropTarget?.path === image.path && dropTarget.sectionIndex === index ? 'visual-group-image-item--drop-target' : ''} ${dropTarget?.path === image.path && dropTarget.sectionIndex === index && dropTarget.insertAfter ? 'visual-group-image-item--drop-target-after' : ''}`}
                    draggable={!isSaving}
                    key={image.path}
                    onDragEnd={() => {
                      setDraggingPath(undefined);
                      setDropTarget(undefined);
                    }}
                    onDragOver={(event) => {
                      if (!draggingPath || draggingPath === image.path) return;
                      event.preventDefault();
                      const bounds =
                        event.currentTarget.getBoundingClientRect();
                      setDropTarget({
                        insertAfter:
                          event.clientX >= bounds.left + bounds.width / 2,
                        path: image.path,
                        sectionIndex: index,
                      });
                    }}
                    onDragStart={(event) => {
                      if (
                        event.target instanceof HTMLInputElement ||
                        event.target instanceof HTMLTextAreaElement
                      ) {
                        event.preventDefault();
                        return;
                      }
                      event.dataTransfer.effectAllowed = 'move';
                      event.dataTransfer.setData('text/plain', image.path);
                      setDraggingPath(image.path);
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      const bounds =
                        event.currentTarget.getBoundingClientRect();
                      void moveImage(
                        index,
                        image.path,
                        event.clientX >= bounds.left + bounds.width / 2,
                      );
                    }}
                  >
                    <img
                      alt={image.alt}
                      className="visual-group-image"
                      draggable={false}
                      src={readImageUrl(activeItem.requirement, image.path)}
                    />
                    {editingImagePath === image.path ? (
                      <textarea
                        aria-label={`图片名称：${image.alt}`}
                        autoFocus
                        className="visual-group-image-name visual-group-image-name--editing"
                        value={imageNameDraft}
                        disabled={isSaving}
                        onChange={(event) =>
                          setImageNameDraft(event.target.value)
                        }
                        onBlur={(event) => {
                          if (cancelImageNameBlur.current) {
                            cancelImageNameBlur.current = false;
                            return;
                          }
                          void updateImageName(image.path, event.target.value);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            event.currentTarget.blur();
                          }
                          if (event.key === 'Escape') {
                            event.preventDefault();
                            cancelImageNameBlur.current = true;
                            setImageNameDraft(image.alt);
                            setEditingImagePath(undefined);
                          }
                        }}
                        rows={2}
                      />
                    ) : (
                      <button
                        aria-label={`编辑图片名称：${image.alt}`}
                        className="visual-group-image-name"
                        onClick={() => {
                          cancelImageNameBlur.current = false;
                          setImageNameDraft(image.alt);
                          setEditingImagePath(image.path);
                        }}
                        disabled={isSaving}
                        type="button"
                      >
                        {image.alt}
                      </button>
                    )}
                    <select
                      aria-label={`移动图示：${image.alt}`}
                      className="visual-group-image-move"
                      disabled={isSaving}
                      onChange={(event) => {
                        const value = event.target.value;
                        event.target.value = '';
                        if (!value) return;
                        const [sectionIndex, imageIndex] = value
                          .split(':')
                          .map(Number);
                        if (
                          sectionIndex === undefined ||
                          imageIndex === undefined
                        )
                          return;
                        const target =
                          activeItem.requirement.document.sections[
                            sectionIndex
                          ];
                        if (!target) return;
                        void moveImage(
                          sectionIndex,
                          target.images[imageIndex]?.path,
                          false,
                          image.path,
                          true,
                        );
                      }}
                      ref={(element) => {
                        if (element)
                          moveControls.current.set(image.path, element);
                        else moveControls.current.delete(image.path);
                      }}
                      value=""
                    >
                      <option value="">移动图示</option>
                      {activeItem.requirement.document.sections.map(
                        (targetSection, targetIndex) => (
                          <optgroup
                            key={[
                              targetIndex,
                              targetSection.title,
                              ...targetSection.images.map(
                                (entry) => entry.path,
                              ),
                            ].join('|')}
                            label={`图示层 ${targetIndex + 1}`}
                          >
                            {targetSection.images.map(
                              (targetImage, imageIndex) =>
                                targetImage.path === image.path ? null : (
                                  <option
                                    key={targetImage.path}
                                    value={`${targetIndex}:${imageIndex}`}
                                  >
                                    移到「{targetImage.alt}」之前
                                  </option>
                                ),
                            )}
                            <option
                              value={`${targetIndex}:${targetSection.images.length}`}
                            >
                              移到图示层末尾
                            </option>
                          </optgroup>
                        ),
                      )}
                    </select>
                    <button
                      aria-label={`查看图示：${image.alt}`}
                      className="preview-visual"
                      disabled={isSaving}
                      onClick={() =>
                        onPreview({
                          alt: image.alt,
                          src: readImageUrl(activeItem.requirement, image.path),
                        })
                      }
                      title="全屏查看图示"
                      type="button"
                    >
                      <Maximize2 aria-hidden="true" size={14} />
                    </button>
                    <button
                      aria-label="删除图示"
                      className="delete-visual"
                      disabled={isSaving}
                      onClick={() => void deleteImage(image.path)}
                      title="删除图示"
                      type="button"
                    >
                      <Trash2 aria-hidden="true" size={14} />
                    </button>
                  </fieldset>
                ))}
                <div className="visual-add-controls">
                  <button
                    aria-label="添加图片到此图示层"
                    aria-pressed={pasteTarget === index}
                    className="paste-visual-tile"
                    disabled={isSaving}
                    onClick={() => {
                      selectPasteTarget(index);
                      fileTargetRef.current = index;
                      imageInputRef.current?.click();
                    }}
                    onFocus={() => {
                      selectPasteTarget(index);
                      fileTargetRef.current = index;
                    }}
                    onPaste={(event) => {
                      event.stopPropagation();
                      selectPasteTarget(index);
                      void pasteImage(event, index);
                    }}
                    onDragOver={(event) => {
                      if (draggingPath) event.preventDefault();
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      void moveImage(index);
                    }}
                    title="选择图片，也可粘贴到此图示层"
                    type="button"
                  >
                    <ImagePlus aria-hidden="true" size={24} />
                    <span>添加图片</span>
                  </button>
                </div>
              </div>
              {index < activeItem.requirement.document.sections.length - 1 && (
                <div className="visual-group-divider">
                  <button
                    aria-label="在此插入分割线"
                    disabled={isSaving}
                    onClick={() =>
                      void changeGroups({
                        action: 'add',
                        sectionIndex: index + 1,
                      })
                    }
                    title="在此插入分割线"
                    type="button"
                  >
                    +
                  </button>
                  <button
                    aria-label="移除分割线"
                    disabled={isSaving}
                    onClick={() =>
                      void changeGroups({
                        action: 'remove',
                        sectionIndex: index + 1,
                      })
                    }
                    title="移除分割线"
                    type="button"
                  >
                    −
                  </button>
                </div>
              )}
            </div>
          ))}
          <div className="visual-group-divider visual-group-divider--add">
            <button
              aria-label="添加分割线"
              disabled={isSaving}
              onClick={() => void changeGroups({ action: 'add' })}
              title="添加分割线"
              type="button"
            >
              +
            </button>
          </div>
        </div>
      </section>
    </dialog>
  );
}
