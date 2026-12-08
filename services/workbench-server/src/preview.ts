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

export function renderPreview(project: Project, surfaceId: string, url: URL) {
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
  const state =
    page.states.find((s) => s === url.searchParams.get('state')) ??
    page.states[0] ??
    '默认';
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
      return `<div class="surface-card form">${p.fields.map(({ label, value }) => `<label><span>${esc(label)}</span><input value="${esc(value)}"></label>`).join('')}</div>`;
    return `<div class="${p.layout === 'dashboard' ? 'cards' : 'surface-card details'}">${p.fields.map(({ label, value }) => `<div><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join('')}</div>`;
  }
  const actions = page.actions.filter(
    (a) => !(/超出|约满/.test(state) && !a.label.startsWith('返回')),
  );
  const title = esc(surface.name);
  const markup = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(page.title)}</title>
  <style nonce="${nonce}">
  :root{color-scheme:light;font:14px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;color:#182237;background:#f5f7fb}*{box-sizing:border-box}body{margin:0}a{color:#345ad5;text-decoration:none}a:hover{text-decoration:underline}
  .app{min-height:100vh;display:grid;grid-template-columns:${mobile ? '1fr' : '212px minmax(0,1fr)'}}.nav{background:#fff;border-right:1px solid #e8edf6;padding:25px 17px}.brand{display:flex;gap:12px;align-items:center;color:#1b2743;font-size:17px;font-weight:750}.mark{display:grid;place-items:center;width:35px;height:35px;border-radius:10px;background:#385ae0;color:white}.nav-label{color:#68758d;font-size:11px;font-weight:700;letter-spacing:.11em;margin:36px 8px 10px}.nav a{display:block;color:#54627b;margin:4px 0;padding:9px 11px;border-radius:8px}.nav a[aria-current]{background:#ebefff;color:#3254d2;font-weight:700}.top{display:flex;justify-content:space-between;padding:18px 32px;background:#fff;border-bottom:1px solid #e9edf6;color:#6a7588}.main{padding:34px 36px;max-width:1180px;margin:auto}.tag{display:inline-flex;border-radius:20px;padding:4px 11px;background:#e9eefe;color:#365ad0;font-weight:700;font-size:12px}.lead{margin:0 0 24px;color:#66738b}h1{margin:14px 0 6px;font-size:32px;letter-spacing:-.04em}.surface-card,.cards>div,.empty{border:1px solid #e4eaf3;border-radius:13px;background:#fff;box-shadow:0 3px 10px #101b3309}.table-wrap{overflow:auto}table{width:100%;border-collapse:collapse;white-space:nowrap}th,td{text-align:left;padding:16px 20px;border-bottom:1px solid #edf0f6}th{font-size:12px;color:#63718a;background:#fcfdff}tr:last-child td{border-bottom:0}.pill{padding:3px 8px;background:#e5f7ed;color:#16724b;font-size:12px;border-radius:6px}.details,.form{display:grid;gap:16px;padding:22px}.details>div,.cards>div{display:flex;gap:10px;justify-content:space-between}.details span,.cards span,.form span{color:#66738b}.cards{display:grid;gap:12px}.cards>div{padding:18px}.form label{display:grid;gap:6px}.form input{width:100%;border:1px solid #d9e0ed;border-radius:8px;padding:10px;font:inherit;color:inherit}.empty{padding:42px;text-align:center}.actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:22px}.action{border:1px solid #d9e3fe;border-radius:9px;background:#fff;padding:10px 15px;color:#3457ca;font:inherit;font-weight:680;cursor:pointer}.action:first-child{background:#3759e1;color:white;border-color:#3759e1}.hint{margin-top:8px;font-size:12px;color:#75819a}.result{color:#146c48;margin:12px 0}.mobile .nav{display:none}.mobile .top{padding:14px 18px}.mobile .main{padding:24px 16px}.mobile h1{font-size:28px}.mobile th,.mobile td{padding:11px 8px;font-size:11px}.mobile .actions .action{width:100%;text-align:center}
  </style>
  <body class="${mobile ? 'mobile' : 'desktop'}">
  <div class="app"><aside class="nav"><div class="brand"><span class="mark">${esc(project.name.slice(0, 1))}</span>${esc(project.name)}</div>
  <p class="nav-label">产品导航</p>
  ${surface.pages.map((p) => `<a href="${esc(link(p.id))}" data-page="${esc(p.id)}" ${p.id === page.id ? 'aria-current="page"' : ''}>${esc(p.title)}</a>`).join('')}</aside>
  <div><header class="top"><b>${title}</b><span>模拟环境</span></header><main class="main">
  <span class="tag">${esc(state)}</span><h1>${esc(page.title)}</h1><p class="lead">${esc(page.description)}</p>
  ${fieldMarkup(page)}
  <div class="actions">${actions.map((a) => (a.target ? `<a class="action" href="${esc(link(a.target))}" data-page="${esc(a.target)}">${esc(a.label)}</a>` : `<button type="button" class="action" data-message="${esc(a.message ?? '操作完成（模拟）')}">${esc(a.label)}</button>`)).join('')}</div>
  <p class="result" id="result" role="status"></p>
  </main></div></div>
  <script nonce="${nonce}">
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
      if(button){document.getElementById('result').textContent=button.dataset.message;button.disabled=true;}
    });
  </script></body></html>`;
  return {
    markup,
    policy: `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; base-uri 'none'; connect-src 'none'; object-src 'none'; form-action 'none'`,
  };
}
