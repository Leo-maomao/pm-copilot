import { lazy, StrictMode, Suspense, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { variants } from './scene';
import type { VariantId } from './ui';
import './styles.css';
import './editorial.css';

const Demo = lazy(() => import('./variants/mantine'));

function initialVariant(): VariantId {
  const value = new URLSearchParams(window.location.search).get('style');
  return value === 'console' || value === 'studio' ? value : 'editorial';
}

function StyleLab() {
  const [variant, setVariant] = useState(initialVariant);
  const [revision, setRevision] = useState(0);

  function selectVariant(value: VariantId) {
    setVariant(value);
    const url = new URL(window.location.href);
    url.searchParams.set('style', value);
    window.history.replaceState(null, '', url);
  }

  return (
    <div className="style-lab">
      <a className="skip-link" href="#workbench-main">
        跳到工作台
      </a>
      <header className="comparison-bar">
        <div className="comparison-title">
          <strong>工作台 UI 方向</strong>
          <span>同一工作区 · 订单结算体验优化</span>
        </div>
        <nav aria-label="UI 方案">
          {(Object.keys(variants) as VariantId[]).map((id) => (
            <button
              type="button"
              key={id}
              aria-pressed={variant === id}
              onClick={() => selectVariant(id)}
            >
              <strong>{variants[id].name}</strong>
              <span>{variants[id].direction}</span>
            </button>
          ))}
        </nav>
        <button
          type="button"
          className="reset-scene"
          onClick={() => setRevision((value) => value + 1)}
        >
          恢复初始状态
        </button>
      </header>
      <Suspense
        fallback={
          <div className="loading-scene" role="status">
            正在加载工作台…
          </div>
        }
      >
        <Demo variant={variant} key={revision} />
      </Suspense>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing style lab root');
createRoot(root).render(
  <StrictMode>
    <StyleLab />
  </StrictMode>,
);
