import { Maximize2, Minus, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { IconButton, Modal } from './controls';
import './image-viewer.css';

const minimumScale = 0.5;
const maximumScale = 3;

export function ImageViewer({
  src,
  alt,
  onClose,
}: {
  src: string;
  alt: string;
  onClose: () => void;
}) {
  const [scale, setScale] = useState(1);
  const [expanded, setExpanded] = useState(false);
  const zoom = (change: number) =>
    setScale((value) =>
      Math.max(minimumScale, Math.min(maximumScale, value + change)),
    );

  return (
    <Modal
      label="图片预览"
      className={`image-viewer${expanded ? ' is-expanded' : ''}`}
      closeOnBackdrop
      onClose={onClose}
    >
      <header className="image-viewer-header">
        <span>双击全屏</span>
        <div className="image-viewer-actions">
          <IconButton
            label="缩小"
            title="缩小"
            disabled={scale <= minimumScale}
            onClick={() => zoom(-0.25)}
          >
            <Minus size={15} aria-hidden="true" />
          </IconButton>
          <span className="image-viewer-scale">{Math.round(scale * 100)}%</span>
          <IconButton
            label="放大"
            title="放大"
            disabled={scale >= maximumScale}
            onClick={() => zoom(0.25)}
          >
            <Plus size={15} aria-hidden="true" />
          </IconButton>
          <IconButton label="重置缩放" title="重置" onClick={() => setScale(1)}>
            <Maximize2 size={14} aria-hidden="true" />
          </IconButton>
          <IconButton label="关闭预览" title="关闭" onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </IconButton>
        </div>
      </header>
      <button
        type="button"
        className="image-viewer-stage"
        aria-label="双击切换全屏"
        onDoubleClick={() => setExpanded((value) => !value)}
      >
        <img src={src} alt={alt} style={{ width: `${scale * 100}%` }} />
      </button>
    </Modal>
  );
}
