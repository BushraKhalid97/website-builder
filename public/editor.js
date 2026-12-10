/* global SiteRenderer */
(function () {
  'use strict';
  const R = SiteRenderer;
  const boot = JSON.parse(document.getElementById('boot').textContent);

  const S = {
    kind: boot.kind, // 'site' | 'template'
    id: boot.id,
    name: boot.name,
    data: boot.data,
    meta: boot.meta || {},
    pageIdx: 0,
    sel: null, // number (block index) | 'theme' | 'seo' | 'page'
    device: 'desktop',
    dirty: false,
    saving: false,
    lastError: '',
  };
  S.data.theme = Object.assign({}, R.DEFAULT_THEME, S.data.theme || {});
  S.data.seo = S.data.seo || {};

  // ---------- tiny DOM helper ----------
  function h(tag, attrs) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const k in attrs) {
        const v = attrs[k];
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else if (k === 'value') el.value = v;
        else if (k === 'checked') el.checked = !!v;
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    for (let i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function append(el, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) c.forEach((x) => append(el, x));
    else el.appendChild(c.nodeType ? c : document.createTextNode(String(c)));
  }
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const page = () => S.data.pages[S.pageIdx];

  // ---------- layout ----------
  const els = {};
  function buildShell() {
    const app = document.getElementById('app');
    els.name = h('input', { class: 'name', value: S.name, maxlength: 80, 'aria-label': 'Name', oninput: (e) => { S.name = e.target.value; markDirty(false); } });
    els.status = h('span', { class: 'status' });
    els.pageSel = h('select', { 'aria-label': 'Page', onchange: (e) => switchPage(+e.target.value) });
    els.devices = h('div', { class: 'seg' }, ['desktop', 'tablet', 'mobile'].map((d) =>
      h('button', { 'data-d': d, title: d, onclick: () => { S.device = d; renderDevice(); } }, d === 'desktop' ? '🖥' : d === 'tablet' ? '▭' : '📱')));

    const actions = S.kind === 'site'
      ? [
        h('button', { class: 'btn ghost', onclick: saveAsTemplate }, 'Save as template'),
        h('a', { class: 'btn ghost', href: '/sites/' + S.id + '/settings' }, 'Domains'),
        h('button', { class: 'btn ghost', onclick: () => save().then(() => window.open('/preview/site/' + S.id + '/' + page().slug, '_blank')) }, 'Preview'),
        h('button', { class: 'btn ghost', onclick: () => save() }, 'Save'),
        h('button', { class: 'btn', onclick: publish }, 'Publish'),
      ]
      : [
        h('button', { class: 'btn ghost', onclick: templateSettings }, 'Template settings'),
        h('button', { class: 'btn ghost', onclick: () => save().then(() => window.open('/templates/' + S.id + '/preview/' + page().slug, '_blank')) }, 'Preview'),
        h('button', { class: 'btn', onclick: () => save() }, 'Save template'),
      ];

    els.top = h('header', { class: 'top' },
      h('a', { class: 'back', href: S.kind === 'site' ? '/dashboard' : '/templates?f=mine', title: 'Back' }, '←'),
      h('span', { class: 'kind' }, S.kind === 'site' ? 'Site' : 'Template'),
      els.name,
      h('div', { class: 'grow' }),
      h('label', { class: 'pagepick' }, 'Page ', els.pageSel),
      els.devices,
      els.status,
      actions);

    els.left = h('aside', { class: 'left' });
    els.right = h('aside', { class: 'right' });
    els.frame = h('iframe', { title: 'Preview', class: 'frame' });
    els.stage = h('main', { class: 'stage' }, h('div', { class: 'device' }, els.frame));
    els.toast = h('div', { class: 'toast', role: 'status' });
    append(app, [els.top, h('div', { class: 'body' }, els.left, els.stage, els.right), els.toast]);

    els.frame.addEventListener('load', onFrameLoad);
    window.addEventListener('message', onMessage);
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); }
    });
    window.addEventListener('beforeunload', (e) => { if (S.dirty) { e.preventDefault(); e.returnValue = ''; } });
  }

  // ---------- rendering ----------
  function renderAll() {
    renderPageSelect();
    renderLeft();
    renderRight();
    renderDevice();
    renderStatus();
    refreshPreview(true);
  }

  function renderPageSelect() {
    els.pageSel.textContent = '';
    S.data.pages.forEach((p, i) => append(els.pageSel, h('option', { value: i }, p.title + '  (/' + p.slug + ')')));
    els.pageSel.value = S.pageIdx;
  }

  function renderDevice() {
    els.stage.dataset.device = S.device;
    els.devices.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.d === S.device));
  }

  function renderStatus() {
    els.status.className = 'status' + (S.lastError ? ' err' : '');
    els.status.textContent = S.lastError ? '⚠ ' + S.lastError : S.saving ? 'Saving…' : S.dirty ? 'Unsaved changes' : 'All changes saved';
  }

  function blockSummary(b) {
    const p = b.props || {};
    const t = p.heading || p.brand || p.caption || p.text || p.body || '';
    return String(t).replace(/[*_[\]()]/g, '').slice(0, 40);
  }

  function renderLeft() {
    const L = els.left;
    L.textContent = '';
    const blocks = page().blocks;

    append(L, h('div', { class: 'panel-h' }, 'Pages'));
    append(L, h('ul', { class: 'pages' }, S.data.pages.map((p, i) =>
      h('li', { class: i === S.pageIdx ? 'on' : '' },
        h('button', { class: 'pg', onclick: () => switchPage(i) }, p.title, h('small', null, '/' + p.slug)),
        h('button', { class: 'ico', title: 'Page settings', onclick: () => { switchPage(i); select('page'); } }, '⚙')))));
    append(L, h('button', { class: 'add', onclick: addPage }, '+ Add page'));

    append(L, h('div', { class: 'panel-h' }, 'Site'));
    append(L, h('div', { class: 'site-btns' },
      h('button', { class: S.sel === 'theme' ? 'on' : '', onclick: () => select('theme') }, '🎨 Theme & fonts'),
      h('button', { class: S.sel === 'seo' ? 'on' : '', onclick: () => select('seo') }, '🔎 SEO & title')));

    append(L, h('div', { class: 'panel-h' }, 'Blocks on “' + page().title + '”'));
    const ul = h('ul', { class: 'blocks' });
    blocks.forEach((b, i) => {
      const def = R.BLOCKS[b.type] || { label: b.type, icon: '?' };
      append(ul, h('li', { class: S.sel === i ? 'on' : '', draggable: 'true', 'data-i': i },
        h('button', { class: 'bl', onclick: () => select(i, true) }, h('span', { class: 'bi' }, def.icon), h('span', { class: 'bt' }, def.label, h('small', null, blockSummary(b)))),
        h('span', { class: 'bctl' },
          h('button', { title: 'Move up', disabled: i === 0, onclick: () => moveBlock(i, -1) }, '↑'),
          h('button', { title: 'Move down', disabled: i === blocks.length - 1, onclick: () => moveBlock(i, 1) }, '↓'),
          h('button', { title: 'Duplicate', onclick: () => duplicateBlock(i) }, '⧉'),
          h('button', { title: 'Delete', class: 'del', onclick: () => deleteBlock(i) }, '✕'))));
    });
    enableDrag(ul);
    append(L, ul);

    append(L, h('div', { class: 'panel-h' }, 'Add a block'));
    append(L, h('div', { class: 'addgrid' }, Object.keys(R.BLOCKS).map((type) =>
      h('button', { onclick: () => addBlock(type), title: 'Add ' + R.BLOCKS[type].label }, h('span', null, R.BLOCKS[type].icon), R.BLOCKS[type].label))));
  }

  function enableDrag(ul) {
    let from = null;
    ul.addEventListener('dragstart', (e) => { const li = e.target.closest('li'); from = +li.dataset.i; li.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; });
    ul.addEventListener('dragend', (e) => { const li = e.target.closest('li'); if (li) li.classList.remove('dragging'); });
    ul.addEventListener('dragover', (e) => { e.preventDefault(); });
    ul.addEventListener('drop', (e) => {
      e.preventDefault();
      const li = e.target.closest('li');
      if (!li || from == null) return;
      const to = +li.dataset.i;
      if (to === from) return;
      const blocks = page().blocks;
      const [b] = blocks.splice(from, 1);
      blocks.splice(to, 0, b);
      S.sel = to;
      from = null;
      changed(true);
    });
  }

  // ---------- inspector ----------
  function renderRight() {
    const P = els.right;
    P.textContent = '';
    if (S.sel === 'theme') return renderTheme(P);
    if (S.sel === 'seo') return renderSeo(P);
    if (S.sel === 'page') return renderPageSettings(P);
    const b = typeof S.sel === 'number' ? page().blocks[S.sel] : null;
    if (!b) {
      append(P, h('div', { class: 'hint' }, h('h3', null, 'Click any block to edit it'), h('p', null, 'Select a block in the preview or in the list on the left. Add new blocks, pages, and change colors and fonts from the left panel.')));
      return;
    }
    const def = R.BLOCKS[b.type];
    b.props = b.props || {};
    append(P, h('div', { class: 'panel-h' }, def.icon + ' ' + def.label));
    def.fields.forEach((f) => append(P, field(f, b.props, () => changed(false), () => renderRight())));
  }

  function field(f, obj, onChange, onStructure) {
    const set = (v) => { obj[f.key] = v; onChange(); };
    const val = obj[f.key] == null ? '' : obj[f.key];
    const wrap = h('div', { class: 'field f-' + f.type });
    const label = h('label', null, f.label);
    append(wrap, label);

    if (f.type === 'text') append(wrap, h('input', { value: val, oninput: (e) => set(e.target.value) }));
    else if (f.type === 'textarea') append(wrap, h('textarea', { rows: 4, oninput: (e) => set(e.target.value) }, val));
    else if (f.type === 'select') {
      const sel = h('select', { onchange: (e) => set(e.target.value) }, f.options.map(([v, l]) => h('option', { value: v }, l)));
      sel.value = val || f.options[0][0];
      append(wrap, sel);
    } else if (f.type === 'image') append(wrap, imageInput(val, set));
    else if (f.type === 'color') append(wrap, colorInput(val, set));
    else if (f.type === 'list') {
      const items = Array.isArray(val) ? val : (obj[f.key] = []);
      const box = h('div', { class: 'items' });
      items.forEach((it, i) => {
        const card = h('details', { class: 'item', open: items.length <= 3 ? true : null },
          h('summary', null, h('span', null, (i + 1) + '. ' + String(it.title || it.name || it.label || it.q || it.value || it.caption || 'Item').slice(0, 30)),
            h('span', { class: 'ictl' },
              h('button', { title: 'Move up', disabled: i === 0, onclick: (e) => { e.preventDefault(); items.splice(i - 1, 0, items.splice(i, 1)[0]); onChange(); onStructure(); } }, '↑'),
              h('button', { title: 'Move down', disabled: i === items.length - 1, onclick: (e) => { e.preventDefault(); items.splice(i + 1, 0, items.splice(i, 1)[0]); onChange(); onStructure(); } }, '↓'),
              h('button', { title: 'Remove', class: 'del', onclick: (e) => { e.preventDefault(); items.splice(i, 1); onChange(); onStructure(); } }, '✕'))));
        f.itemFields.forEach((sf) => append(card, field(sf, it, onChange, onStructure)));
        append(box, card);
      });
      append(box, h('button', { class: 'add', onclick: () => { items.push(clone(f.newItem || {})); onChange(); onStructure(); } }, '+ Add item'));
      append(wrap, box);
    }
    return wrap;
  }

  function imageInput(val, set) {
    const preview = h('div', { class: 'thumb' });
    const showThumb = (u) => { preview.textContent = ''; if (R.safeUrl(u)) append(preview, h('img', { src: R.safeUrl(u), alt: '' })); };
    const input = h('input', { value: val, placeholder: 'https://… or upload', oninput: (e) => { set(e.target.value); showThumb(e.target.value); } });
    const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', hidden: true, onchange: async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      toast('Uploading…');
      try {
        const r = await fetch('/api/upload', { method: 'POST', headers: { 'Content-Type': f.type }, body: f });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'Upload failed');
        input.value = j.url; set(j.url); showThumb(j.url); toast('Image uploaded');
      } catch (err) { toast(err.message, true); }
    } });
    showThumb(val);
    return h('div', { class: 'img-in' }, preview, h('div', { class: 'row' }, input,
      h('button', { class: 'btn sm ghost', onclick: () => file.click() }, 'Upload'),
      h('button', { class: 'btn sm ghost', title: 'Clear', onclick: () => { input.value = ''; set(''); showThumb(''); } }, '✕')), file);
  }

  function colorInput(val, set) {
    const txt = h('input', { value: val, maxlength: 9, oninput: (e) => { if (/^#[0-9a-f]{6}$/i.test(e.target.value)) pick.value = e.target.value; set(e.target.value); } });
    const pick = h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(val) ? val : '#000000', oninput: (e) => { txt.value = e.target.value; set(e.target.value); } });
    return h('div', { class: 'row color' }, pick, txt);
  }

  const PALETTES = [
    ['Indigo', { primary: '#4f46e5', background: '#ffffff', surface: '#f5f5f7', text: '#1d1d1f', muted: '#6e6e73' }],
    ['Ocean', { primary: '#0284c7', background: '#ffffff', surface: '#f0f9ff', text: '#0c4a6e', muted: '#64748b' }],
    ['Forest', { primary: '#15803d', background: '#fbfdf9', surface: '#f0f7ec', text: '#1a2e1a', muted: '#5f6f5f' }],
    ['Terracotta', { primary: '#c2410c', background: '#fffaf5', surface: '#f8eee4', text: '#2b211b', muted: '#7c6a5d' }],
    ['Rose', { primary: '#e11d48', background: '#fffafb', surface: '#fff1f3', text: '#2a1218', muted: '#80606a' }],
    ['Midnight', { primary: '#a78bfa', background: '#0f0f14', surface: '#1a1a22', text: '#ededf2', muted: '#a1a1b5' }],
    ['Mono', { primary: '#111111', background: '#ffffff', surface: '#f3f3f3', text: '#111111', muted: '#666666' }],
  ];

  function renderTheme(P) {
    const t = S.data.theme;
    const onC = () => changed(false);
    append(P, h('div', { class: 'panel-h' }, '🎨 Theme'));
    append(P, h('div', { class: 'field' }, h('label', null, 'Color presets'),
      h('div', { class: 'palettes' }, PALETTES.map(([n, p]) => h('button', { title: n, onclick: () => { Object.assign(t, p); changed(false); renderRight(); } },
        h('span', { style: 'background:' + p.background }), h('span', { style: 'background:' + p.primary }), h('span', { style: 'background:' + p.text }))))));
    [['primary', 'Brand color'], ['background', 'Background'], ['surface', 'Subtle background'], ['text', 'Text'], ['muted', 'Secondary text']]
      .forEach(([k, l]) => append(P, field({ key: k, label: l, type: 'color' }, t, onC)));
    const fonts = Object.keys(R.FONTS).map((k) => [k, R.FONTS[k].label]);
    append(P, field({ key: 'headingFont', label: 'Heading font', type: 'select', options: fonts }, t, onC));
    append(P, field({ key: 'bodyFont', label: 'Body font', type: 'select', options: fonts }, t, onC));
    const r = h('input', { type: 'range', min: 0, max: 32, value: t.radius, oninput: (e) => { t.radius = e.target.value; rv.textContent = e.target.value + 'px'; onC(); } });
    const rv = h('span', { class: 'muted' }, t.radius + 'px');
    append(P, h('div', { class: 'field' }, h('label', null, 'Corner roundness ', rv), r));
    append(P, h('div', { class: 'field' }, h('label', null, 'Custom CSS (advanced)'),
      h('textarea', { rows: 6, class: 'mono', placeholder: '.hero h1 { letter-spacing: -0.03em }', oninput: (e) => { t.customCss = e.target.value; onC(); } }, t.customCss || '')));
  }

  function renderSeo(P) {
    const s = S.data.seo;
    const onC = () => changed(false);
    append(P, h('div', { class: 'panel-h' }, '🔎 SEO & site info'));
    append(P, field({ key: 'title', label: 'Site title (browser tab & search results)', type: 'text' }, s, onC));
    append(P, field({ key: 'description', label: 'Description (search results & social sharing)', type: 'textarea' }, s, onC));
    append(P, field({ key: 'favicon', label: 'Favicon', type: 'image' }, s, onC));
    append(P, field({ key: 'lang', label: 'Language code', type: 'text' }, s, onC));
  }

  function renderPageSettings(P) {
    const p = page();
    const home = S.pageIdx === 0;
    append(P, h('div', { class: 'panel-h' }, '⚙ Page settings'));
    append(P, field({ key: 'title', label: 'Page name (shown in navigation)', type: 'text' }, p, () => { changed(false); renderPageSelect(); }));
    if (home) append(P, h('p', { class: 'muted small' }, 'This is the home page — it lives at “/”. The first page is always the home page.'));
    else {
      append(P, h('div', { class: 'field' }, h('label', null, 'URL'), h('div', { class: 'affix' }, h('span', null, '/'),
        h('input', { value: p.slug, oninput: (e) => { const v = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''); e.target.value = v; p.slug = v; changed(false); renderPageSelect(); } }))));
    }
    append(P, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!p.hideInNav, onchange: (e) => { p.hideInNav = e.target.checked; changed(false); } }), ' Hide from navigation bar'));
    append(P, h('div', { class: 'row', style: 'margin-top:16px' },
      !home && h('button', { class: 'btn sm ghost', onclick: () => movePage(-1), disabled: S.pageIdx <= 1 }, '↑ Move up'),
      !home && h('button', { class: 'btn sm ghost', onclick: () => movePage(1), disabled: S.pageIdx >= S.data.pages.length - 1 }, '↓ Move down'),
      h('button', { class: 'btn sm ghost', onclick: duplicatePage }, 'Duplicate page'),
      !home && h('button', { class: 'btn sm ghost danger', onclick: deletePage }, 'Delete page')));
  }

  // ---------- actions ----------
  function select(sel, scroll) {
    S.sel = sel;
    renderLeft();
    renderRight();
    highlightInFrame(scroll);
  }

  function switchPage(i) {
    if (i < 0 || i >= S.data.pages.length) return;
    S.pageIdx = i;
    if (typeof S.sel === 'number') S.sel = null;
    renderPageSelect();
    renderLeft();
    renderRight();
    refreshPreview(true);
  }

  function addBlock(type) {
    const blocks = page().blocks;
    // Insert after the selected block, or before a trailing footer.
    let at = typeof S.sel === 'number' ? S.sel + 1 : blocks.length;
    if (typeof S.sel !== 'number' && blocks.length && blocks[blocks.length - 1].type === 'footer') at = blocks.length - 1;
    if (type === 'navbar') at = 0;
    blocks.splice(at, 0, R.newBlock(type));
    S.sel = at;
    changed(true, true);
  }
  function moveBlock(i, d) {
    const blocks = page().blocks;
    const j = i + d;
    if (j < 0 || j >= blocks.length) return;
    [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
    S.sel = j;
    changed(true, true);
  }
  function duplicateBlock(i) {
    const b = clone(page().blocks[i]);
    b.id = R.uid();
    page().blocks.splice(i + 1, 0, b);
    S.sel = i + 1;
    changed(true, true);
  }
  function deleteBlock(i) {
    if (!confirm('Delete this ' + (R.BLOCKS[page().blocks[i].type] || {}).label + ' block?')) return;
    page().blocks.splice(i, 1);
    S.sel = null;
    changed(true);
  }

  function uniqueSlug(base) {
    let s = base, n = 2;
    while (S.data.pages.some((p) => p.slug === s)) s = base + '-' + n++;
    return s;
  }
  function addPage() {
    const title = prompt('Page name', 'New page');
    if (!title) return;
    const slug = uniqueSlug(title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'page');
    const home = S.data.pages[0].blocks;
    const nav = home.find((b) => b.type === 'navbar');
    const foot = home.find((b) => b.type === 'footer');
    const blocks = [];
    if (nav) blocks.push(Object.assign(clone(nav), { id: R.uid() }));
    blocks.push(Object.assign(R.newBlock('text'), { props: Object.assign(R.newBlock('text').props, { heading: title }) }));
    if (foot) blocks.push(Object.assign(clone(foot), { id: R.uid() }));
    S.data.pages.push({ id: R.uid(), slug, title, blocks });
    S.pageIdx = S.data.pages.length - 1;
    S.sel = 'page';
    changed(true);
    renderPageSelect();
  }
  function duplicatePage() {
    const p = clone(page());
    p.id = R.uid();
    p.title += ' copy';
    p.slug = uniqueSlug((p.slug || 'home') + '-copy');
    p.blocks.forEach((b) => (b.id = R.uid()));
    S.data.pages.splice(S.pageIdx + 1, 0, p);
    S.pageIdx++;
    changed(true);
    renderPageSelect();
  }
  function deletePage() {
    if (S.pageIdx === 0) return;
    if (!confirm('Delete the page “' + page().title + '”?')) return;
    S.data.pages.splice(S.pageIdx, 1);
    S.pageIdx = 0;
    S.sel = null;
    changed(true);
    renderPageSelect();
  }
  function movePage(d) {
    const i = S.pageIdx, j = i + d;
    if (i === 0 || j < 1 || j >= S.data.pages.length) return;
    [S.data.pages[i], S.data.pages[j]] = [S.data.pages[j], S.data.pages[i]];
    S.pageIdx = j;
    changed(true);
    renderPageSelect();
  }

  // ---------- change tracking & preview ----------
  let saveTimer = null;
  function markDirty() {
    S.dirty = true;
    S.lastError = '';
    renderStatus();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => save(true), 2000);
  }
  function changed(structural, scroll) {
    markDirty();
    if (structural) { renderLeft(); renderRight(); }
    else updateLeftSummaries();
    refreshPreview(false, scroll);
  }
  function updateLeftSummaries() {
    els.left.querySelectorAll('.blocks li').forEach((li) => {
      const b = page().blocks[+li.dataset.i];
      const sm = li.querySelector('.bt small');
      if (b && sm) sm.textContent = blockSummary(b);
    });
  }

  let previewTimer = null, pendingScroll = false, keepScroll = 0;
  function refreshPreview(immediate, scrollToSel) {
    clearTimeout(previewTimer);
    if (scrollToSel) pendingScroll = true;
    const run = () => {
      try { keepScroll = els.frame.contentWindow ? els.frame.contentWindow.scrollY : 0; } catch (e) { keepScroll = 0; }
      els.frame.srcdoc = R.renderPage(S.data, page().slug, { mode: 'edit', selected: typeof S.sel === 'number' ? S.sel : -1 });
    };
    if (immediate) { keepScroll = 0; els.frame.srcdoc = R.renderPage(S.data, page().slug, { mode: 'edit', selected: typeof S.sel === 'number' ? S.sel : -1 }); }
    else previewTimer = setTimeout(run, 120);
  }
  function onFrameLoad() {
    const w = els.frame.contentWindow;
    if (!w) return;
    if (pendingScroll) { pendingScroll = false; highlightInFrame(true); }
    else w.scrollTo(0, keepScroll);
  }
  function highlightInFrame(scroll) {
    let doc;
    try { doc = els.frame.contentDocument; } catch (e) { return; }
    if (!doc) return;
    doc.querySelectorAll('.wsb-b').forEach((el) => el.classList.toggle('sel', +el.dataset.i === S.sel));
    if (scroll && typeof S.sel === 'number') {
      const el = doc.querySelector('.wsb-b[data-i="' + S.sel + '"]');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }
  function onMessage(e) {
    if (e.source !== els.frame.contentWindow || !e.data || !e.data.wsb) return;
    if (e.data.wsb === 'select') select(e.data.index);
    if (e.data.wsb === 'navigate') {
      const i = S.data.pages.findIndex((p) => p.slug === e.data.slug);
      if (i >= 0) switchPage(i);
    }
  }

  // ---------- persistence ----------
  async function api(method, url, body) {
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    let j = {};
    try { j = await r.json(); } catch (e) { /* ignore */ }
    if (r.status === 401) throw new Error('Your session expired — please log in again in another tab.');
    if (!r.ok) throw new Error(j.error || 'Request failed (' + r.status + ')');
    return j;
  }

  let savePromise = null;
  async function save(auto) {
    clearTimeout(saveTimer);
    if (savePromise) await savePromise.catch(() => {});
    if (!S.dirty && auto) return;
    S.saving = true;
    renderStatus();
    const url = S.kind === 'site' ? '/api/sites/' + S.id : '/api/templates/' + S.id;
    const body = { name: S.name, data: S.data };
    if (S.kind === 'template') body.meta = S.meta;
    S.dirty = false;
    savePromise = api('PUT', url, body);
    try {
      await savePromise;
      S.lastError = '';
      if (!auto) toast('Saved');
    } catch (e) {
      S.dirty = true;
      S.lastError = e.message;
      toast(e.message, true);
      throw e;
    } finally {
      S.saving = false;
      savePromise = null;
      renderStatus();
    }
  }

  async function publish() {
    try {
      await save(true);
      const j = await api('POST', '/api/sites/' + S.id + '/publish');
      toast(h('span', null, '🎉 Published! ', h('a', { href: j.url, target: '_blank' }, j.url.replace(/^https?:\/\//, '') + ' ↗')), false, 8000);
    } catch (e) { toast(e.message, true); }
  }

  function modal(title, fields, submitLabel, onSubmit) {
    const vals = {};
    fields.forEach((f) => (vals[f.key] = f.value));
    const box = h('div', { class: 'modal-bg', onclick: (e) => { if (e.target === box) box.remove(); } },
      h('form', { class: 'modal', onsubmit: async (e) => { e.preventDefault(); try { await onSubmit(vals); box.remove(); } catch (err) { toast(err.message, true); } } },
        h('h2', null, title),
        fields.map((f) => f.type === 'checkbox'
          ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!f.value, onchange: (e) => (vals[f.key] = e.target.checked) }), ' ' + f.label)
          : h('div', { class: 'field' }, h('label', null, f.label), f.type === 'textarea'
            ? h('textarea', { rows: 3, oninput: (e) => (vals[f.key] = e.target.value) }, f.value || '')
            : h('input', { value: f.value || '', required: f.required, oninput: (e) => (vals[f.key] = e.target.value) }))),
        h('div', { class: 'row end' }, h('button', { type: 'button', class: 'btn ghost', onclick: () => box.remove() }, 'Cancel'), h('button', { class: 'btn' }, submitLabel))));
    document.body.appendChild(box);
    const first = box.querySelector('input,textarea');
    if (first) first.focus();
  }

  function saveAsTemplate() {
    modal('Save as a new template', [
      { key: 'name', label: 'Template name', value: S.name + ' template', required: true },
      { key: 'category', label: 'Category', value: 'Custom' },
      { key: 'description', label: 'Description', value: '', type: 'textarea' },
      { key: 'is_public', label: 'Share with all users (public template)', value: false, type: 'checkbox' },
    ], 'Save template', async (v) => {
      await save(true);
      const j = await api('POST', '/api/sites/' + S.id + '/save-as-template', v);
      toast(h('span', null, 'Template saved. ', h('a', { href: '/editor/template/' + j.id }, 'Edit template →')), false, 6000);
    });
  }

  function templateSettings() {
    modal('Template settings', [
      { key: 'name', label: 'Template name', value: S.name, required: true },
      { key: 'category', label: 'Category', value: S.meta.category || 'Custom' },
      { key: 'description', label: 'Description', value: S.meta.description || '', type: 'textarea' },
      { key: 'is_public', label: 'Share with all users (public template)', value: !!S.meta.is_public, type: 'checkbox' },
    ], 'Apply', async (v) => {
      S.name = v.name;
      els.name.value = v.name;
      S.meta = { category: v.category, description: v.description, is_public: !!v.is_public };
      S.dirty = true;
      await save();
    });
  }

  let toastTimer;
  function toast(msg, err, ms) {
    els.toast.textContent = '';
    append(els.toast, msg);
    els.toast.className = 'toast show' + (err ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (els.toast.className = 'toast'), ms || 2500);
  }

  buildShell();
  renderAll();
})();
