import { lazy, StrictMode, Suspense, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { variants } from './scene';
import type { VariantId } from './ui';
import './styles.css';

const pages = {
  mantine: lazy(() => import('./variants/mantine')),
  antd: lazy(() => import('./variants/antd')),
  radix: lazy(() => import('./variants/radix')),
};

function initialVariant(): VariantId {
  const value = new URLSearchParams(window.location.search).get('style');
  return value === 'antd' || value === 'radix' ? value : 'mantine';
}

function StyleLab() {
  const [variant, setVariant] = useState(initialVariant);
  const [revision, setRevision] = useState(0);
  const Page = pages[variant];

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
          <strong>工作台风格实验室</strong>
          <span>同场景对比</span>
        </div>
        <nav aria-label="风格方案">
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
            正在加载组件库…
          </div>
        }
      >
        <Page key={`${variant}-${revision}`} />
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
