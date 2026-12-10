import type {
  DocumentRecord,
  ProjectRecord,
  PrototypeVersionRecord,
  SyncRunRecord,
  WorkspaceOverview,
} from './types.js';

export interface WorkbenchProjectView {
  project: ProjectRecord;
  documents: DocumentRecord[];
  prototypeVersions: PrototypeVersionRecord[];
  currentPrototype?: PrototypeVersionRecord;
  recentSyncs: SyncRunRecord[];
}

export interface WorkbenchHtmlInput {
  generatedAt: string;
  overview: WorkspaceOverview;
  projects: WorkbenchProjectView[];
}

function payload(input: WorkbenchHtmlInput): string {
  return JSON.stringify(input).replaceAll('<', '\\u003c');
}

export function buildWorkbenchHtml(input: WorkbenchHtmlInput): string {
  const nonce = `pmcopilot${Date.now().toString(36)}`;
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; base-uri 'none'; connect-src 'none'; object-src 'none'; form-action 'none'">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>PM Copilot 工作台</title>
  <style nonce="${nonce}">
    :root{color-scheme:light;--ink:#1d2b2f;--muted:#65767b;--line:#dce4e3;--paper:#fff;--canvas:#f4f2ed;--accent:#165b61;--accent-2:#dff0eb;--warn:#a35b25;--danger:#a33b3b;--shadow:0 16px 40px #1d2b2f12}
    *{box-sizing:border-box}body{margin:0;background:var(--canvas);color:var(--ink);font:14px/1.55 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}
    button,a{font:inherit}a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}
    button{cursor:pointer}.shell{min-height:100vh;background:linear-gradient(135deg,#f8f6f1 0%,#eef5f2 50%,#f7f2ee 100%)}
    .topbar{display:flex;align-items:flex-start;justify-content:space-between;gap:24px;padding:28px 36px 20px;border-bottom:1px solid #dce4e320}
    .eyebrow{font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:var(--accent);font-weight:800}.topbar h1{margin:4px 0 2px;font-size:31px;letter-spacing:-.04em}.topbar p{margin:0;color:var(--muted)}
    .top-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap;justify-content:flex-end}.sync-pill{border:1px solid #bcd7d0;background:#edf8f4;color:#235d50;border-radius:999px;padding:7px 12px;font-size:12px;font-weight:700}.ghost{border:1px solid var(--line);background:#fff;color:var(--ink);border-radius:8px;padding:8px 12px}
    main{padding:22px 36px 38px;max-width:1500px;margin:0 auto}.stats{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px;margin-bottom:18px}.stat{background:#ffffffc9;border:1px solid #dfe7e5;border-radius:12px;padding:14px 16px;box-shadow:0 8px 24px #1d2b2f08}.stat b{display:block;font-size:26px;letter-spacing:-.04em;line-height:1.1}.stat span{display:block;color:var(--muted);font-size:12px;margin-top:4px}.stat.is-warn b{color:var(--warn)}
    .toolbar{display:flex;align-items:center;justify-content:space-between;gap:16px;margin:6px 0 14px}.tabs{display:flex;gap:6px}.tab{border:1px solid transparent;background:transparent;color:var(--muted);border-radius:7px;padding:7px 11px;font-weight:700}.tab.active{border-color:#bed6d0;background:var(--accent-2);color:#174f50}
    .legend{color:var(--muted);font-size:12px}.project-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}.project-card{background:var(--paper);border:1px solid var(--line);border-radius:14px;padding:18px;box-shadow:var(--shadow);display:flex;flex-direction:column;gap:14px;min-height:230px}
    .card-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}.card-head h2{margin:0;font-size:20px;letter-spacing:-.025em}.badge{border-radius:999px;padding:4px 9px;font-size:11px;font-weight:750;white-space:nowrap;background:#edf2f1;color:#53676b}.badge.ok{background:#e4f3ec;color:#276347}.badge.warn{background:#fff1e4;color:#94501e}.muted{color:var(--muted)}.card-desc{min-height:44px;margin:0;color:var(--muted);font-size:13px}
    .mini-metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.mini{background:#f7faf9;border:1px solid #e2eae8;border-radius:8px;padding:9px 10px}.mini b{display:block;font-size:17px}.mini span{font-size:11px;color:var(--muted)}.card-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:auto;padding-top:4px}.card-foot small{color:var(--muted)}.primary{border:0;border-radius:8px;background:var(--accent);color:#fff;padding:9px 13px;font-weight:750}.secondary{border:1px solid #bfd4d0;border-radius:8px;background:#fff;color:var(--accent);padding:8px 12px;font-weight:700}
    .project-view{display:none}.project-view.active{display:block}.back{border:0;background:transparent;color:var(--accent);padding:4px 0;font-weight:750;margin-bottom:12px}.project-head{display:flex;justify-content:space-between;gap:20px;align-items:flex-start;margin-bottom:16px}.project-head h2{margin:0 0 5px;font-size:30px;letter-spacing:-.04em}.project-head p{margin:0;max-width:760px;color:var(--muted)}
    .detail-grid{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(300px,.8fr);gap:16px}.panel{background:#fff;border:1px solid var(--line);border-radius:14px;padding:18px;box-shadow:var(--shadow)}.panel h3{margin:0 0 12px;font-size:16px}.doc-list{display:grid;gap:9px}.doc-item{display:flex;align-items:center;justify-content:space-between;gap:14px;border:1px solid #e2eae8;border-radius:9px;padding:11px 12px;background:#fbfcfc}.doc-item strong{display:block;font-size:14px}.doc-item small{color:var(--muted)}.doc-meta{display:flex;gap:8px;flex-wrap:wrap;margin-top:4px}.chip{border-radius:999px;background:#edf2f1;color:#53676b;padding:2px 7px;font-size:10px}.chip.shared{background:#e4f3ec;color:#276347}.empty{border:1px dashed #cfdcda;border-radius:10px;padding:20px;text-align:center;color:var(--muted);background:#fbfcfc}
    .prototype-card{background:linear-gradient(135deg,#173f43,#225f61);color:#f5fffb;border-radius:12px;padding:16px;margin-bottom:12px}.prototype-card small{color:#b9d9d4}.prototype-card b{display:block;font-size:19px;margin:6px 0}.prototype-card p{margin:0;color:#c7e0dc;font-size:12px}.prototype-links{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.prototype-links a{border-radius:7px;padding:7px 10px;font-size:12px;font-weight:750}.prototype-links a:first-child{background:#fff;color:#164f50}.prototype-links a:last-child{border:1px solid #83bab2;color:#eafff9}
    .sync-list{display:grid;gap:7px;margin-top:8px}.sync-row{display:flex;justify-content:space-between;gap:10px;font-size:12px;color:var(--muted)}.sync-row b{color:var(--ink);font-weight:650}.sync-row.failed b{color:var(--danger)}
    .footer-note{margin-top:18px;color:#78878a;font-size:11px}.hidden{display:none!important}
    @media(max-width:1050px){.stats{grid-template-columns:repeat(3,1fr)}.project-grid{grid-template-columns:repeat(2,1fr)}.detail-grid{grid-template-columns:1fr}}@media(max-width:720px){main,.topbar{padding-left:18px;padding-right:18px}.stats{grid-template-columns:repeat(2,1fr)}.project-grid{grid-template-columns:1fr}.project-head{display:block}.doc-item{align-items:flex-start;flex-direction:column}}
  </style>
</head>
<body>
  <div class="shell">
    <header class="topbar">
      <div><div class="eyebrow">PM Copilot · 飞书原生</div><h1>工作台</h1><p>项目、需求文档、原型和同步状态，一眼看完。</p></div>
      <div class="top-actions"><span class="sync-pill" id="sync-time"></span><button class="ghost" id="back-home">回到总览</button></div>
    </header>
    <main>
      <section id="dashboard">
        <section class="stats" id="stats"></section>
        <div class="toolbar"><div class="tabs"><button class="tab active" data-filter="all">全部项目</button><button class="tab" data-filter="attention">需要处理</button><button class="tab" data-filter="recent">最近更新</button></div><span class="legend">点击项目进入项目工作区</span></div>
        <section class="project-grid" id="projects"></section>
        <p class="footer-note">数据来自飞书多维表格与云文档；这个面板由 Codex 同步生成，可点击文档和原型直接跳转。</p>
      </section>
      <section class="project-view" id="project-view"></section>
    </main>
  </div>
  <script nonce="${nonce}">
    const DATA = ${payload(input)};
    const $ = (id) => document.getElementById(id);
    const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const date = (value) => value ? new Date(value).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}) : '尚无记录';
    const statusClass = (value) => value === '已完成' || value === '已上线' ? 'ok' : value === '待处理' ? 'warn' : '';
    const shared = (doc) => doc.shareStatus === 'tenant_readable';
    const docLink = (doc) => doc.url || '#';
    const prototypeLink = (doc) => doc.url ? doc.url + (doc.prototypeLinkBlockId ? '#' + doc.prototypeLinkBlockId : '') : '#';
    const operation = (value) => ({create_project:'创建项目',create_requirement:'创建需求',update_document:'修改文档',sync_prototype:'同步原型',insert_capture:'插入截图',share_document:'设置分享'}[value] || value);
    function stats(item) {
      const values = [[item.overview.projects,'项目'],[item.overview.documents,'需求文档'],[item.overview.sharedDocuments,'已分享'],[item.overview.prototypeVersions,'原型版本'],[item.overview.syncErrors,'同步异常']];
      $('stats').innerHTML = values.map(([value,label],i) => '<div class="stat '+(i===4&&value?'is-warn':'')+'"><b>'+value+'</b><span>'+label+'</span></div>').join('');
    }
    function projectCard(item) {
      const docs = item.documents.length;
      const sharedCount = item.documents.filter(shared).length;
      const prototype = item.currentPrototype ? '有原型' : '待生成';
      return '<article class="project-card"><div class="card-head"><div><h2>'+esc(item.project.name)+'</h2><span class="badge '+statusClass(item.project.status)+'">'+esc(item.project.status||'进行中')+'</span></div><span class="badge">'+esc(prototype)+'</span></div><p class="card-desc">'+esc(item.project.description||'还没有项目简介')+'</p><div class="mini-metrics"><div class="mini"><b>'+docs+'</b><span>文档</span></div><div class="mini"><b>'+sharedCount+'</b><span>已分享</span></div><div class="mini"><b>'+item.prototypeVersions.length+'</b><span>原型版本</span></div></div><div class="card-foot"><small>最近同步 '+date(item.project.lastSyncedAt)+'</small><button class="primary" data-project="'+esc(item.project.projectId)+'">进入项目</button></div></article>';
    }
    function renderProjects(filter='all') {
      let list = DATA.projects.slice();
      if (filter === 'attention') list = list.filter(item => item.documents.some(doc => doc.shareStatus !== 'tenant_readable' || doc.syncStatus === 'conflict' || doc.syncStatus === 'error') || item.recentSyncs.some(run => run.result === 'failed'));
      if (filter === 'recent') list = list.sort((a,b) => String(b.project.lastSyncedAt||'').localeCompare(String(a.project.lastSyncedAt||''))).slice(0,6);
      $('projects').innerHTML = list.length ? list.map(projectCard).join('') : '<div class="empty">暂时没有符合条件的项目</div>';
      $('projects').querySelectorAll('[data-project]').forEach(button => button.onclick = () => openProject(button.dataset.project));
    }
    function openProject(projectId) {
      const item = DATA.projects.find(entry => entry.project.projectId === projectId);
      if (!item) return;
      $('dashboard').classList.add('hidden');
      $('project-view').classList.add('active');
      const docs = item.documents.length ? item.documents.map(doc => '<div class="doc-item"><div><strong>'+esc(doc.title)+'</strong><small>'+esc(doc.category)+' · 修订 '+doc.revision+' · '+date(doc.lastSyncedAt)+'</small><div class="doc-meta"><span class="chip '+(shared(doc)?'shared':'')+'">'+(shared(doc)?'组织内可读':'仅自己')+'</span><span class="chip">'+esc(doc.status||'规划中')+'</span></div></div><a class="secondary" href="'+esc(docLink(doc))+'" target="_blank" rel="noreferrer">打开文档</a></div>').join('') : '<div class="empty">这个项目还没有需求文档</div>';
      const prototype = item.currentPrototype ? '<div class="prototype-card"><small>当前原型</small><b>'+esc(item.currentPrototype.label)+'</b><p>'+date(item.currentPrototype.createdAt)+' · 共 '+item.prototypeVersions.length+' 个版本</p><div class="prototype-links"><a href="'+esc(item.documents[0]?prototypeLink(item.documents[0]):item.currentPrototype.fileUrl)+'" target="_blank" rel="noreferrer">打开可交互原型</a><a href="'+esc(item.currentPrototype.fileUrl)+'" target="_blank" rel="noreferrer">查看版本文件</a></div></div>' : '<div class="empty">还没有同步原型</div>';
      const syncs = item.recentSyncs.slice(0,6).map(run => '<div class="sync-row '+(run.result==='failed'?'failed':'')+'"><span><b>'+operation(run.operation)+'</b> · '+date(run.createdAt)+'</span><span>'+(run.result==='failed'?'失败':'完成')+'</span></div>').join('');
      $('project-view').innerHTML = '<button class="back" id="back">← 返回总览</button><div class="project-head"><div><h2>'+esc(item.project.name)+'</h2><p>'+esc(item.project.description||'还没有项目简介')+'</p></div><span class="badge '+statusClass(item.project.status)+'">'+esc(item.project.status||'进行中')+'</span></div><div class="detail-grid"><section class="panel"><h3>需求文档</h3><div class="doc-list">'+docs+'</div></section><aside class="panel"><h3>原型</h3>'+prototype+'<h3 style="margin-top:18px">最近同步</h3><div class="sync-list">'+(syncs||'<div class="empty">还没有同步记录</div>')+'</div></aside></div>';
      $('back').onclick = () => { $('project-view').classList.remove('active'); $('dashboard').classList.remove('hidden'); };
    }
    $('sync-time').textContent = '已同步 · ' + date(DATA.generatedAt);
    $('back-home').onclick = () => { $('project-view').classList.remove('active'); $('dashboard').classList.remove('hidden'); };
    document.querySelectorAll('[data-filter]').forEach(tab => tab.onclick = () => { document.querySelectorAll('[data-filter]').forEach(item => item.classList.remove('active')); tab.classList.add('active'); renderProjects(tab.dataset.filter); });
    stats(DATA); renderProjects();
  </script>
</body>
</html>`;
}
