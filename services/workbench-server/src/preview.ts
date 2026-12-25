import { randomBytes } from 'node:crypto';
import type { Page, Project } from '@pm-copilot/workbench-domain';

export const escapeHtml = (input: string) =>
  input.replace(
    /[&<>"']/g,
    (x) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        x
      ] ?? x,
  );

export function stateForPreview(page: Page, requested: string | null) {
  return (
    page.states.find((state) => state === requested) ?? page.states[0] ?? '默认'
  );
}

export function previewHasFields(page: Page, state: string) {
  return page.layout === 'form' && !/无订单|无待审核|已约满/.test(state);
}

export function previewActions(page: Page, state: string) {
  return page.actions.filter(
    (action) => !(/超出|约满/.test(state) && !action.label.startsWith('返回')),
  );
}

const scriptValue = (value: unknown) =>
  JSON.stringify(value).replaceAll('<', '\\u003c');

export function renderPreview(
  project: Project,
  surfaceId: string,
  url: URL,
  parentOrigin?: string,
) {
  const history = url.searchParams.get('history');
  const embedded = url.searchParams.get('embedded') === '1';
  const prototype = history
    ? project.history.find((h) => h.id === history)?.prototype
    : project.prototype;
  const surface = prototype?.surfaces.find((s) => s.id === surfaceId);
  if (!surface || !prototype) throw new Error('原型端或历史版本不存在');
  const page =
    surface.pages.find((p) => p.id === url.searchParams.get('page')) ??
    surface.pages[0];
  if (!page) throw new Error('此端暂无页面');
  const state = stateForPreview(page, url.searchParams.get('state'));
  const mobile = surface.width < 600;
  const nonce = randomBytes(20).toString('base64');
  const esc = escapeHtml;
  const link = (id: string) => {
    const p = new URLSearchParams({ page: id, rev: prototype.revision });
    if (history) p.set('history', history);
    return `?${p.toString()}`;
  };
  function fieldMarkup(p: Page) {
    if (/无订单|无待审核|已约满/.test(state))
      return `<section class="empty"><b>${esc(state)}</b><p>当前演示场景下没有可操作的记录。</p></section>`;
    if (p.layout === 'table')
      return `<div class="surface-card table-wrap"><table><thead><tr><th>记录</th><th>详情</th><th>状态</th></tr></thead><tbody>${p.fields
        .map(({ label, value }, i) => {
          const cols = value.split(' · ');
          const status = cols.length > 1 ? cols.pop() : '已记录';
          const target = p.actions.find((a) => a.target)?.target;
          return `<tr><td>${i === 0 && target ? `<a href="${esc(link(target))}" data-page="${esc(target)}">${esc(label)}</a>` : esc(label)}</td><td>${esc(cols.join(' · '))}</td><td><span class="pill">${esc(status ?? '')}</span></td></tr>`;
        })
        .join('')}</tbody></table></div>`;
    if (p.layout === 'form')
      return `<div class="surface-card form">${p.fields.map(({ label, value }) => `<label><span>${esc(label)}</span><input maxlength="1200" value="${esc(value)}"></label>`).join('')}</div>`;
    return `<div class="${p.layout === 'dashboard' ? 'cards' : 'surface-card details'}">${p.fields.map(({ label, value }) => `<div><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join('')}</div>`;
  }
  const actions = previewActions(page, state);
  const title = esc(surface.name);
  const markup = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(page.title)}</title>
  <style nonce="${nonce}">
  :root{color-scheme:light;font:14px/1.55 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;color:#202d36;background:#f5f7fa;--line:#dfe5eb;--accent:#185b68;--muted:#516373;--white:#fff}
  *{box-sizing:border-box}body{margin:0}a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}a:focus-visible,button:focus-visible,input:focus-visible{outline:2px solid #297e8d;outline-offset:2px}
  .app{min-height:100vh;display:grid;grid-template-columns:196px minmax(0,1fr)}.nav{background:#eaf0f4;border-right:1px solid #dce4eb;padding:23px 13px}.brand{display:flex;gap:10px;align-items:center;margin:0 5px 28px;color:#1e3540;font-size:17px;font-weight:720}.mark{display:grid;place-items:center;width:34px;height:34px;border-radius:7px;background:#284854;color:white}.nav a{display:block;color:#475e6b;margin:3px 0;padding:9px 11px;border-radius:6px}.nav a[aria-current]{background:#d6e7e9;color:#183f48;font-weight:700}
  .top{display:flex;justify-content:space-between;gap:8px;padding:14px 30px;background:white;border-bottom:1px solid var(--line);color:#3a505f}.top span{font-size:11px;color:var(--muted);white-space:nowrap}.main{padding:25px 30px;max-width:1120px;margin:auto}.tag{display:inline-flex;border-radius:4px;padding:3px 8px;background:#e3eff0;color:#235862;font-weight:650;font-size:11px}.lead{margin:0 0 17px;color:var(--muted)}h1{margin:7px 0 5px;font-size:29px;letter-spacing:-.035em}
  .surface-card,.cards>div,.empty{border:1px solid var(--line);border-radius:8px;background:var(--white)}.table-wrap{overflow:auto}table{width:100%;border-collapse:collapse;white-space:nowrap}th,td{text-align:left;padding:12px 16px;border-bottom:1px solid #e9edf1}th{font-size:12px;color:#4d6270;background:#f9fbfc}tr:last-child td{border-bottom:0}.pill{padding:3px 7px;background:#e5f2eb;color:#276347;font-size:12px;border-radius:4px}
  .details,.form{display:grid;gap:11px;padding:15px}.details>div,.cards>div{display:flex;gap:10px;justify-content:space-between}.details span,.cards span,.form span{color:var(--muted)}.cards{display:grid;gap:8px}.cards>div{padding:12px 14px}.form label{display:grid;gap:4px}.form input{width:100%;border:1px solid #d1dbe1;border-radius:6px;padding:7px 9px;font:inherit;color:inherit;background:#fbfcfd}.empty{padding:25px 12px;text-align:center}.empty p{margin:5px 0 0;color:var(--muted)}
  .actions{display:flex;flex-wrap:wrap;gap:7px;margin-top:13px}.action{border:1px solid #c7d8de;border-radius:6px;background:#fff;padding:8px 13px;color:var(--accent);font:inherit;font-weight:650;cursor:pointer}.action:first-child{background:var(--accent);color:white;border-color:var(--accent)}.action:hover{filter:brightness(.96)}.action:disabled{opacity:.65;cursor:default}.result{color:#276347;margin:8px 0}.result:empty{display:none}
  .mobile .app{grid-template-columns:minmax(0,1fr)}.mobile .nav{display:none}.mobile .top{padding:11px 16px}.mobile .main{padding:16px}.mobile h1{font-size:25px}.mobile th,.mobile td{padding:9px 8px;font-size:11px}.mobile .actions .action{width:100%;text-align:center}
  @media(max-width:760px){.desktop .app{grid-template-columns:minmax(0,1fr)}.desktop .nav{display:flex;align-items:center;gap:3px;overflow:auto;padding:7px 9px;border-right:0;border-bottom:1px solid var(--line)}.desktop .brand{display:none}.desktop .nav a{white-space:nowrap;margin:0;padding:5px 7px}.desktop .top,.desktop .main{padding-inline:14px}}
  </style>
  <body class="${mobile ? 'mobile' : 'desktop'}">
  <div class="app"><aside class="nav"><div class="brand"><span class="mark">${esc(project.name.slice(0, 1))}</span>${esc(project.name)}</div>
  ${surface.pages.map((p) => `<a href="${esc(link(p.id))}" data-page="${esc(p.id)}" ${p.id === page.id ? 'aria-current="page"' : ''}>${esc(p.title)}</a>`).join('')}</aside>
  <div><header class="top"><b>${title}</b><span>模拟环境</span></header><main class="main">
  <span class="tag">${esc(state)}</span><h1>${esc(page.title)}</h1><p class="lead">${esc(page.description)}</p>
  ${fieldMarkup(page)}
  <div class="actions">${actions.map((a, index) => (a.target ? `<a class="action" href="${esc(link(a.target))}" data-page="${esc(a.target)}">${esc(a.label)}</a>` : `<button type="button" class="action" data-action="${index}" data-message="${esc(a.message ?? '操作完成（模拟）')}">${esc(a.label)}</button>`)).join('')}</div>
  <p class="result" id="result" role="status"></p>
  </main></div></div>
  <script nonce="${nonce}">
    const parentOrigin = ${scriptValue(parentOrigin ?? null)};
    let lastClicked = null;
    document.addEventListener('click',(e)=>{
      if (${embedded} && window.parent !== window) {
        if (e.altKey) {
          const node=e.target.closest('a,button,label,td,.details>div,.cards>div,h1,p');
          if(node){
            e.preventDefault();
            const text=node.textContent.trim().slice(0,120);
            if(text)window.parent.postMessage({type:'pm-workbench-select',text,pageId:${JSON.stringify(page.id).replace(/</g, '\\u003c')}},'*');
            return;
          }
        }
        const anchor=e.target.closest('a[data-page]');
        if(anchor){
          e.preventDefault();
          window.parent.postMessage({type:'pm-workbench-navigate',pageId:anchor.dataset.page},'*');
          return;
        }
      }
      const button=e.target.closest('button[data-message]');
      if(button){document.getElementById('result').textContent=button.dataset.message;button.disabled=true;lastClicked=Number(button.dataset.action);}
    });
    const captureSize = (value, fallback) =>
      Number.isFinite(value) ? Math.max(1, Math.floor(value)) : fallback;
    async function capturePreviewImage(clip) {
      await document.fonts.ready;
      const scrollX = window.scrollX;
      const scrollY = window.scrollY;
      const x = Math.max(0, Number(clip?.x) || 0);
      const y = Math.max(0, Number(clip?.y) || 0);
      const width = captureSize(clip?.width, window.innerWidth);
      const height = captureSize(clip?.height, window.innerHeight);
      const documentWidth = Math.max(
        document.documentElement.scrollWidth,
        scrollX + x + width,
      );
      const documentHeight = Math.max(
        document.documentElement.scrollHeight,
        scrollY + y + height,
      );
      const clone = document.documentElement.cloneNode(true);
      clone.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
      for (const node of clone.querySelectorAll('script')) node.remove();
      const inputs = document.querySelectorAll('.form input');
      const clonedInputs = clone.querySelectorAll('.form input');
      inputs.forEach((input, index) =>
        clonedInputs[index]?.setAttribute('value', input.value),
      );
      const buttons = document.querySelectorAll('button[data-message]');
      const clonedButtons = clone.querySelectorAll('button[data-message]');
      buttons.forEach((button, index) => {
        if (button.disabled) clonedButtons[index]?.setAttribute('disabled', '');
      });
      const sourceResult = document.getElementById('result');
      const clonedResult = clone.querySelector('#result');
      if (sourceResult && clonedResult)
        clonedResult.textContent = sourceResult.textContent;
      const markup = new XMLSerializer().serializeToString(clone);
      const svg = '<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="' +
        documentWidth + '" height="' + documentHeight +
        '"><foreignObject width="100%" height="100%">' + markup +
        '</foreignObject></svg>';
      const bytes = new TextEncoder().encode(svg);
      let binary = '';
      for (let index = 0; index < bytes.length; index += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
      }
      const image = new Image();
      image.src = 'data:image/svg+xml;charset=utf-8;base64,' + btoa(binary);
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('无法创建截图画布');
      context.drawImage(image, -(scrollX + x), -(scrollY + y));
      return canvas.toDataURL('image/png');
    }
    if (${embedded} && parentOrigin && window.parent !== window) {
      window.addEventListener('message', (event) => {
        if (event.source !== window.parent || event.origin !== parentOrigin ||
            event.data?.type !== 'pm-workbench-capture-request') return;
        const requestId = event.data.requestId;
        if (typeof requestId !== 'string' || !/^[a-f0-9-]{36}$/.test(requestId)) return;
        const fields = [...document.querySelectorAll('.form input')].map((input) => input.value);
        const clicked = [...document.querySelectorAll('button[data-message]:disabled')]
          .map((button) => Number(button.dataset.action));
        const payload = {
          type: 'pm-workbench-capture-state',
          requestId,
          projectId: ${scriptValue(project.id)},
          prototypeRevision: ${scriptValue(prototype.revision)},
          surfaceId: ${scriptValue(surface.id)},
          pageId: ${scriptValue(page.id)},
          state: ${scriptValue(state)},
          fields,
          clicked,
          lastClicked,
          scrollX: window.scrollX,
          scrollY: window.scrollY,
          tableX: document.querySelector('.table-wrap')?.scrollLeft ?? 0,
          navX: document.querySelector('.nav')?.scrollLeft ?? 0,
        };
        void capturePreviewImage(event.data.clip)
          .then((image) =>
            window.parent.postMessage({ ...payload, image }, parentOrigin),
          )
          .catch(() => window.parent.postMessage(payload, parentOrigin));
      });
      const warmCapture = () => {
        void capturePreviewImage({
          x: 0,
          y: 0,
          width: window.innerWidth,
          height: window.innerHeight,
        }).catch(() => {});
      };
      if ('requestIdleCallback' in window)
        window.requestIdleCallback(warmCapture, { timeout: 1200 });
      else window.setTimeout(warmCapture, 200);
    }
  </script></body></html>`;
  return {
    markup,
    policy: `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src data:; base-uri 'none'; connect-src 'none'; object-src 'none'; form-action 'none'`,
  };
}
