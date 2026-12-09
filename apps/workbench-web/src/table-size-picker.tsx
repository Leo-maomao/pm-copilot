import type { Editor } from '@tiptap/react';
import { X } from 'lucide-react';
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { IconButton, Modal } from './controls';

const maximumSize = 8;

export function TableSizePicker({
  editor,
  onClose,
}: {
  editor: Editor;
  onClose: () => void;
}) {
  const [size, setSize] = useState({ rows: 2, columns: 2 });
  const [active, setActive] = useState({ rows: 2, columns: 2 });
  const cells = useRef(new Map<string, HTMLButtonElement>());

  function moveFocus(rows: number, columns: number) {
    const next = {
      rows: Math.max(1, Math.min(maximumSize, rows)),
      columns: Math.max(1, Math.min(maximumSize, columns)),
    };
    setActive(next);
    setSize(next);
    cells.current.get(`${next.rows}-${next.columns}`)?.focus();
  }

  return createPortal(
    <Modal label="插入表格" onClose={onClose}>
      <header className="modal-header">
        <h2>插入表格</h2>
        <IconButton label="关闭" onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </IconButton>
      </header>
      <div className="table-size-picker">
        <p aria-live="polite">
          {size.columns} 列 × {size.rows} 行
        </p>
        <fieldset className="table-size-grid" aria-label="选择表格大小">
          {Array.from({ length: maximumSize }, (_, row) =>
            Array.from({ length: maximumSize }, (_, column) => {
              const rows = row + 1;
              const columns = column + 1;
              const selected = rows <= size.rows && columns <= size.columns;
              return (
                <button
                  key={`${rows}-${columns}`}
                  type="button"
                  aria-label={`${columns} 列 × ${rows} 行`}
                  aria-pressed={rows === size.rows && columns === size.columns}
                  tabIndex={
                    rows === active.rows && columns === active.columns ? 0 : -1
                  }
                  className={selected ? 'is-selected' : ''}
                  ref={(element) => {
                    if (element)
                      cells.current.set(`${rows}-${columns}`, element);
                    else cells.current.delete(`${rows}-${columns}`);
                  }}
                  onFocus={() => {
                    setActive({ rows, columns });
                    setSize({ rows, columns });
                  }}
                  onMouseEnter={() => {
                    setActive({ rows, columns });
                    setSize({ rows, columns });
                  }}
                  onKeyDown={(event) => {
                    const next = {
                      rows:
                        rows +
                        (event.key === 'ArrowDown'
                          ? 1
                          : event.key === 'ArrowUp'
                            ? -1
                            : 0),
                      columns:
                        columns +
                        (event.key === 'ArrowRight'
                          ? 1
                          : event.key === 'ArrowLeft'
                            ? -1
                            : 0),
                    };
                    if (next.rows !== rows || next.columns !== columns) {
                      event.preventDefault();
                      moveFocus(next.rows, next.columns);
                    }
                  }}
                  onClick={() => {
                    editor
                      .chain()
                      .focus()
                      .insertTable({ rows, cols: columns, withHeaderRow: true })
                      .run();
                    onClose();
                  }}
                />
              );
            }),
          )}
        </fieldset>
        <p className="muted">选择后立即插入，首行为表头</p>
      </div>
    </Modal>,
    document.body,
  );
}
