// Kitchen prep list ("Lista de cocina") for a Menú del Día or a Menú cerrado, sized for one A4 page.
// - Each savory dish is one row with up to three check boxes: Principal, Guarnición, Salsa.
// - Desserts are not made to order: one line, one box per dessert, to confirm there is enough.
// - A few shared tasks ("Mise en place general") fit on one line as well.
// Pure helpers are exported for Node tests; the overlay UI runs only in the browser.
// Lists are kept per menu in localStorage (prep_v2_<scope>), with their check marks.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PrepList = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SECTIONS = [
    { key: 'picapica', label: 'Picapica' },
    { key: 'primeros', label: 'Primeros' },
    { key: 'segundos', label: 'Segundos' }
  ];
  const PARTS = [
    { key: 'main', label: 'Principal' },
    { key: 'side', label: 'Guarnición' },
    { key: 'sauce', label: 'Salsa' }
  ];
  const PART_KEYS = PARTS.map(p => p.key);
  const COURSE_KEYS = ['picapica', 'primeros', 'segundos', 'postres'];
  const MAX_TEXT = 120;

  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const uid = () => 'p' + Math.random().toString(36).slice(2, 10);
  const clip = (s, n = MAX_TEXT) => String(s || '').trim().slice(0, n);

  // Which kitchen section a menu course belongs to, from its title; position decides otherwise.
  function courseKey(title, index = 0, count = 1) {
    const t = norm(title);
    if (/pica|tapa|aperitiv|compartir|centro|snack|para picar|starters? to share/.test(t)) return 'picapica';
    if (/postre|dulce|dolc|dessert|sobremesa|reposteria|pastis/.test(t)) return 'postres';
    if (/segundo|segon|princip|main|carne|pescado|peix|carn/.test(t)) return 'segundos';
    if (/primer|entrante|entrant|starter|sopa|ensalada|amanida/.test(t)) return 'primeros';
    if (count <= 1) return 'primeros';
    if (index === count - 1) return 'postres';
    return index === 0 ? 'primeros' : 'segundos';
  }

  // courses: [{ title, key?, dishes: [name] }] → [{ key, title, dishes }] without empty names.
  function normalizeCourses(courses) {
    const list = (courses || []).map(c => ({ title: String(c?.title || '').trim(), key: c?.key,
      dishes: (c?.dishes || []).map(d => String(d || '').trim()).filter(Boolean) }));
    return list.map((c, i) => ({ ...c, key: COURSE_KEYS.includes(c.key) ? c.key : courseKey(c.title, i, list.length) }))
      .filter(c => c.dishes.length);
  }

  function signature(courses) {
    return normalizeCourses(courses).map(c => `${c.key}:${c.dishes.map(norm).join('|')}`).join('#');
  }

  const newRow = (section, dish) => ({ id: uid(), section, dish, parts: [{ key: 'main', text: '', done: false }] });

  // { rows, desserts, extras } for a menu, before any AI detail.
  function baseList(courses) {
    const cs = normalizeCourses(courses);
    return {
      rows: cs.filter(c => c.key !== 'postres').flatMap(c => c.dishes.map(d => newRow(c.key, d))),
      desserts: cs.filter(c => c.key === 'postres').flatMap(c => c.dishes.map(d => ({ dish: d, done: false }))),
      extras: []
    };
  }

  // Keep what still applies after the menu changed: rows for removed dishes go, new dishes get a row.
  function reconcile(list, courses) {
    const base = baseList(courses);
    const byDish = new Map((list?.rows || []).map(r => [`${r.section}|${norm(r.dish)}`, r]));
    const rows = base.rows.map(r => byDish.get(`${r.section}|${norm(r.dish)}`) || r);
    const kept = rows.filter(r => byDish.has(`${r.section}|${norm(r.dish)}`)).length;
    const doneDessert = new Set((list?.desserts || []).filter(d => d.done).map(d => norm(d.dish)));
    const desserts = base.desserts.map(d => ({ ...d, done: doneDessert.has(norm(d.dish)) }));
    const oldDesserts = new Set((list?.desserts || []).map(d => norm(d.dish)));
    return {
      list: { rows, desserts, extras: list?.extras || [] },
      added: rows.length - kept + desserts.filter(d => !oldDesserts.has(norm(d.dish))).length,
      removed: (list?.rows || []).length - kept + [...oldDesserts].filter(n => !desserts.some(d => norm(d.dish) === n)).length
    };
  }

  // Gemini result { dishes: [{ dish, main, side, sauce }], general: [text] } → list.
  // Every menu dish keeps its row; a box stays checked when its text did not change.
  function fromAi(prep, courses, previous) {
    const base = baseList(courses);
    const ai = new Map((prep?.dishes || []).map(d => [norm(d?.dish), d]));
    const prevRows = new Map((previous?.rows || []).map(r => [`${r.section}|${norm(r.dish)}`, r]));
    const rows = base.rows.map(row => {
      const d = ai.get(norm(row.dish));
      if (!d) return prevRows.get(`${row.section}|${norm(row.dish)}`) || row;
      const prev = prevRows.get(`${row.section}|${norm(row.dish)}`);
      const parts = PART_KEYS.map(key => {
        const text = clip(d[key]);
        if (key !== 'main' && !text) return null;
        const old = prev?.parts?.find(p => p.key === key);
        return { key, text, done: !!old?.done && norm(old.text) === norm(text) };
      }).filter(Boolean);
      return { ...row, parts };
    });
    const oldExtras = new Map((previous?.extras || []).map(e => [norm(e.text), e]));
    const extras = (prep?.general || []).map(t => clip(t)).filter(Boolean).slice(0, 6)
      .map(text => ({ id: uid(), text, done: !!oldExtras.get(norm(text))?.done }));
    const manual = (previous?.extras || []).filter(e => e.manual && !extras.some(x => norm(x.text) === norm(e.text)));
    const desserts = base.desserts.map(d => ({ ...d, done: !!previous?.desserts?.find(p => norm(p.dish) === norm(d.dish))?.done }));
    return { rows, desserts, extras: [...extras, ...manual] };
  }

  function progress(list) {
    const boxes = [...(list?.rows || []).flatMap(r => r.parts), ...(list?.desserts || []), ...(list?.extras || [])];
    return { done: boxes.filter(b => b.done).length, total: boxes.length };
  }

  // ==================== Browser UI ====================
  const STYLE = `
.prep-overlay{position:fixed;inset:0;z-index:2000;background:rgba(20,17,13,.55);overflow:auto;padding:24px 12px}
.prep-panel{max-width:900px;margin:0 auto;background:var(--paper,#faf8f5);border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.25)}
.prep-toolbar{position:sticky;top:-24px;z-index:1;display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:14px 18px;background:var(--paper-warm,#f5f0ea);border-bottom:1px solid var(--cream,#ede7dd);border-radius:12px 12px 0 0}
.prep-toolbar .prep-spacer{flex:1}
.prep-toolbar label{font-size:13px;display:flex;gap:6px;align-items:center;color:var(--ink-soft,#2f2923)}
.prep-toolbar input[type=number]{width:70px;padding:6px 8px;border:1px solid var(--cream,#ede7dd);border-radius:6px;font:inherit}
.prep-btn{padding:8px 14px;border-radius:8px;border:1px solid var(--cream,#ede7dd);background:#fff;font:600 13px var(--font-body,sans-serif);cursor:pointer;color:var(--ink,#14110d)}
.prep-btn:hover{background:var(--paper-hover,#f0ebe3)}
.prep-btn.primary{background:var(--terracotta,#c4652a);border-color:var(--terracotta,#c4652a);color:#fff}
.prep-btn.primary:hover{background:var(--terracotta-dark,#a14f1b)}
.prep-btn:disabled{opacity:.55;cursor:wait}
.prep-notice{margin:12px 18px 0;padding:10px 12px;border-radius:8px;background:var(--terracotta-light,#f8e8dc);font-size:13px}
.prep-notice:empty{display:none}
.prep-sheet{padding:22px 28px 28px;color:var(--ink,#14110d);font-family:var(--font-body,sans-serif);font-size:14px}
.prep-head{display:flex;justify-content:space-between;gap:16px;align-items:flex-end;border-bottom:2px solid var(--ink,#14110d);padding-bottom:8px}
.prep-head h1{font:700 24px var(--font-display,Georgia,serif);margin:0}
.prep-head .prep-meta{font-size:13px;text-align:right;line-height:1.4}
.prep-progress{font-size:12px;color:var(--ink-faint,#4e463f);margin:4px 0 4px}
.prep-section{margin-top:12px}
.prep-section h2{display:flex;justify-content:space-between;align-items:baseline;font:700 13px var(--font-body,sans-serif);text-transform:uppercase;letter-spacing:.06em;margin:0;padding-bottom:3px;border-bottom:1px solid var(--ink,#14110d)}
.prep-section h2 small{font-weight:500;letter-spacing:0;text-transform:none;color:var(--ink-faint,#4e463f)}
.prep-row{display:grid;grid-template-columns:minmax(120px,26%) 1fr;gap:4px 12px;padding:6px 0;border-bottom:1px solid var(--cream,#ede7dd);break-inside:avoid}
.prep-dish{font-weight:700;line-height:1.3;padding-top:2px}
.prep-parts{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:center;min-width:0}
.prep-part,.prep-chip{display:inline-flex;align-items:center;gap:5px;min-width:0}
.prep-part{flex:0 1 auto;max-width:100%}
.prep-part-label{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:var(--olive-dark,#3d4c28);white-space:nowrap}
.prep-part-label::after{content:':'}
.prep-text{flex:0 1 auto;min-width:60px;max-width:100%;border:0;border-bottom:1px solid var(--cream,#ede7dd);background:transparent;font:13px var(--font-body,sans-serif);color:inherit;padding:2px 0}
.prep-text:focus{outline:none;border-bottom-color:var(--terracotta,#c4652a)}
.prep-text-print{display:none}
input.prep-check{width:18px;height:18px;margin:0;flex:none;accent-color:var(--olive,#5a6e3c);cursor:pointer}
.prep-done .prep-text,.prep-done .prep-chip-name{text-decoration:line-through;color:var(--ink-faint,#4e463f)}
.prep-x{border:0;background:none;color:var(--wine,#7a2e3b);cursor:pointer;font-size:13px;padding:0 4px;opacity:.5}
.prep-x:hover{opacity:1}
.prep-add-part,.prep-add{border:1px dashed var(--cream,#ede7dd);background:none;color:var(--olive,#5a6e3c);font:600 12px var(--font-body,sans-serif);cursor:pointer;padding:2px 8px;border-radius:6px}
.prep-inline{display:flex;flex-wrap:wrap;gap:6px 18px;align-items:center;padding:7px 0;border-bottom:1px solid var(--cream,#ede7dd)}
.prep-inline .prep-chip .prep-text{min-width:180px}
.prep-hint{font-weight:500;text-transform:none;letter-spacing:0;font-size:12px;color:var(--ink-faint,#4e463f)}
.prep-foot{margin-top:18px;display:flex;gap:30px;font-size:12px}
.prep-foot span{flex:1;border-top:1px solid var(--ink,#14110d);padding-top:4px}
.prep-print-box{display:none}
@media (max-width:600px){body.prep-open>*:not(.prep-overlay){display:none!important}.prep-overlay{padding:0;position:absolute;min-height:100%;overflow:visible}.prep-panel{border-radius:0;min-height:100vh}.prep-toolbar{top:0;border-radius:0}.prep-sheet{padding:16px}.prep-head{flex-direction:column;align-items:flex-start}.prep-head .prep-meta{text-align:left}.prep-row{grid-template-columns:1fr}}
@media print{
  @page{size:A4;margin:10mm}
  body.prep-open>*:not(.prep-overlay){display:none!important}
  body.prep-open{background:#fff!important;min-height:0}
  .prep-overlay{position:static;padding:0;background:none;overflow:visible}
  .prep-panel{box-shadow:none;max-width:none;border-radius:0;background:#fff}
  .prep-toolbar,.prep-notice,.prep-ai-hint,.prep-x,.prep-add-part,.prep-add,.prep-empty{display:none!important}
  .prep-sheet{padding:0;color:#000;font-size:12px}
  .prep-head h1{font-size:20px}
  input.prep-check,.prep-text{display:none}
  .prep-text-print{display:inline}
  .prep-text-print:empty{display:none}
  .prep-print-box{display:inline-block;width:12px;height:12px;border:1.3px solid #000;flex:none;position:relative}
  .prep-done .prep-print-box::after{content:'✓';position:absolute;top:-4px;left:1px;font-size:12px}
  .prep-done .prep-text-print,.prep-done .prep-chip-name{text-decoration:none;color:#000}
  .prep-row{padding:4px 0;border-bottom-color:#bbb}
  .prep-inline{padding:5px 0;border-bottom-color:#bbb}
  .prep-part{flex:0 1 auto}
  .prep-part-label{color:#000}
  .prep-section{margin-top:9px}
}`;

  let state = null;
  const $ = sel => state?.el.querySelector(sel);
  const escHtml = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const storageKey = scope => `prep_v2_${scope}`;
  const partLabel = key => PARTS.find(p => p.key === key)?.label || key;

  function load(scope) {
    try { return JSON.parse(localStorage.getItem(storageKey(scope))) || null; } catch { return null; }
  }
  function save() {
    if (!state) return;
    const { scope, sig, list, covers, ai } = state;
    try { localStorage.setItem(storageKey(scope), JSON.stringify({ sig, list, covers, ai, updated: new Date().toISOString() })); } catch {}
  }

  function injectStyle() {
    let style = document.getElementById('prepListStyle');
    if (!style) { style = document.createElement('style'); style.id = 'prepListStyle'; document.head.appendChild(style); }
    style.textContent = STYLE;
  }

  function setNotice(text) { const n = $('.prep-notice'); if (n) n.textContent = text || ''; }

  const box = (attrs, done, label) =>
    `<input type="checkbox" class="prep-check" ${attrs} ${done ? 'checked' : ''} aria-label="${escHtml(label)}"><span class="prep-print-box" aria-hidden="true"></span>`;
  const textField = (attrs, text, placeholder) =>
    `<input class="prep-text" ${attrs} value="${escHtml(text)}" placeholder="${escHtml(placeholder)}" maxlength="${MAX_TEXT}" size="${Math.max(8, Math.min(40, text.length + 2))}"><span class="prep-text-print">${escHtml(text)}</span>`;

  function renderRow(row) {
    const parts = row.parts.map(p => `
      <span class="prep-part${p.done ? ' prep-done' : ''}" data-row="${row.id}" data-part="${p.key}">
        ${box('data-kind="part"', p.done, `${partLabel(p.key)}: ${row.dish}`)}
        <span class="prep-part-label">${partLabel(p.key)}</span>
        ${textField('data-kind="part"', p.text, p.key === 'main' ? 'qué preparar' : '')}
        ${p.key === 'main' ? '' : `<button type="button" class="prep-x" data-kind="del-part" title="Quitar" aria-label="Quitar ${partLabel(p.key)}">✕</button>`}
      </span>`).join('');
    const missing = PARTS.filter(p => p.key !== 'main' && !row.parts.some(x => x.key === p.key))
      .map(p => `<button type="button" class="prep-add-part" data-kind="add-part" data-row="${row.id}" data-part="${p.key}">+ ${p.label}</button>`).join('');
    return `<div class="prep-row"><div class="prep-dish">${escHtml(row.dish)}</div><div class="prep-parts">${parts}${missing}</div></div>`;
  }

  function renderSheet() {
    const { list } = state;
    const p = progress(list);
    const sections = SECTIONS.map(s => {
      const rows = list.rows.filter(r => r.section === s.key);
      if (!rows.length) return '';
      const parts = rows.flatMap(r => r.parts);
      return `<section class="prep-section"><h2>${s.label} <small>${parts.filter(x => x.done).length}/${parts.length}</small></h2>${rows.map(renderRow).join('')}</section>`;
    }).join('');
    const desserts = list.desserts.length ? `
      <section class="prep-section"><h2><span>Postres <span class="prep-hint">· comprobar que hay suficiente</span></span> <small>${list.desserts.filter(d => d.done).length}/${list.desserts.length}</small></h2>
        <div class="prep-inline">${list.desserts.map((d, i) => `
          <span class="prep-chip${d.done ? ' prep-done' : ''}" data-dessert="${i}">${box('data-kind="dessert"', d.done, `Postre suficiente: ${d.dish}`)}<span class="prep-chip-name">${escHtml(d.dish)}</span></span>`).join('')}
        </div></section>` : '';
    const extras = `
      <section class="prep-section${list.extras.length ? '' : ' prep-empty'}"><h2>Mise en place general <small>${list.extras.filter(e => e.done).length}/${list.extras.length}</small></h2>
        <div class="prep-inline">${list.extras.map(e => `
          <span class="prep-chip${e.done ? ' prep-done' : ''}" data-extra="${e.id}">${box('data-kind="extra"', e.done, e.text)}${textField('data-kind="extra"', e.text, 'tarea')}<button type="button" class="prep-x" data-kind="del-extra" title="Quitar" aria-label="Quitar tarea">✕</button></span>`).join('')}
          <button type="button" class="prep-add" data-kind="add-extra">+ Añadir tarea</button>
        </div></section>`;
    $('.prep-content').innerHTML = `
      <div class="prep-progress">${p.done} de ${p.total} hechas${state.ai ? '<span class="prep-ai-hint"> · detallada con IA, revísala antes de imprimir</span>' : ''}</div>
      ${sections}${desserts}${extras}`;
  }

  const findRow = id => state.list.rows.find(r => r.id === id);

  async function detailWithAi() {
    if (!state.generate) return;
    const courses = normalizeCourses(state.courses);
    const dishes = courses.filter(c => c.key !== 'postres').flatMap(c => c.dishes.map(name => ({ course: c.key, name })));
    if (!dishes.length) return setNotice('Solo hay postres: no hace falta detallar.');
    const btn = $('.prep-ai');
    btn.disabled = true; btn.textContent = 'Detallando…';
    setNotice('');
    try {
      const res = await state.generate({ dishes, covers: state.covers || null });
      if (!res?.prep) throw new Error(res?.error || 'respuesta vacía');
      state.list = fromAi(res.prep, state.courses, state.list);
      state.ai = true;
      save(); renderSheet();
    } catch (e) {
      setNotice(`No se pudo detallar con IA: ${String(e.message || e).slice(0, 160)}. La lista básica sigue disponible.`);
    } finally {
      btn.disabled = false; btn.textContent = '✨ Detallar con IA';
    }
  }

  function close() {
    if (!state) return;
    save();
    state.el.remove();
    document.body.classList.remove('prep-open');
    window.scrollTo(0, state.scrollY || 0);
    document.removeEventListener('keydown', onKey);
    state = null;
  }
  function onKey(e) { if (e.key === 'Escape' && !e.target.closest?.('input,select')) close(); }

  function onClick(e) {
    const t = e.target;
    if (t === state.el || t.closest('.prep-close')) return close();
    if (t.closest('.prep-print')) return window.print();
    if (t.closest('.prep-ai')) return detailWithAi();
    if (t.closest('.prep-reset')) {
      const { rows, desserts, extras } = state.list;
      [...rows.flatMap(r => r.parts), ...desserts, ...extras].forEach(b => { b.done = false; });
      save(); return renderSheet();
    }
    const kind = t.closest('[data-kind]')?.dataset.kind;
    if (kind === 'add-part') {
      const btn = t.closest('[data-kind]');
      const row = findRow(btn.dataset.row);
      if (row && !row.parts.some(p => p.key === btn.dataset.part)) {
        row.parts.push({ key: btn.dataset.part, text: '', done: false });
        row.parts.sort((a, b) => PART_KEYS.indexOf(a.key) - PART_KEYS.indexOf(b.key));
      }
      save(); renderSheet();
      return state.el.querySelector(`[data-row="${btn.dataset.row}"][data-part="${btn.dataset.part}"] .prep-text`)?.focus();
    }
    if (kind === 'del-part') {
      const span = t.closest('[data-part]');
      const row = findRow(span.dataset.row);
      if (row) row.parts = row.parts.filter(p => p.key !== span.dataset.part);
      save(); return renderSheet();
    }
    if (kind === 'add-extra') {
      const extra = { id: uid(), text: '', done: false, manual: true };
      state.list.extras.push(extra);
      save(); renderSheet();
      return state.el.querySelector(`[data-extra="${extra.id}"] .prep-text`)?.focus();
    }
    if (kind === 'del-extra') {
      const id = t.closest('[data-extra]').dataset.extra;
      state.list.extras = state.list.extras.filter(x => x.id !== id);
      save(); return renderSheet();
    }
  }

  // Box or text of a part, dessert or extra, from an element inside it.
  function target(el) {
    const part = el.closest('[data-part][data-row]');
    if (part) return findRow(part.dataset.row)?.parts.find(p => p.key === part.dataset.part);
    const dessert = el.closest('[data-dessert]');
    if (dessert) return state.list.desserts[Number(dessert.dataset.dessert)];
    const extra = el.closest('[data-extra]');
    if (extra) return state.list.extras.find(x => x.id === extra.dataset.extra);
    return null;
  }

  // opts: { scope, title, subtitle, courses: [{ title, key?, dishes: [name] }], generate?: async ({ dishes, covers }) => ({ prep } | { error }) }
  function open(opts) {
    if (state) close();
    injectStyle();
    const courses = normalizeCourses(opts.courses);
    if (!courses.length) return false;
    const sig = signature(courses);
    const saved = load(opts.scope);
    let list, ai = false, notice = '';
    if (saved?.list && saved.sig === sig) { list = saved.list; ai = !!saved.ai; }
    else if (saved?.list) {
      const r = reconcile(saved.list, courses);
      list = r.list; ai = !!saved.ai;
      if (r.removed || r.added) notice = `El menú ha cambiado: ${r.added} plato(s) nuevo(s), ${r.removed} quitado(s). Puedes volver a detallar con IA.`;
    } else list = baseList(courses);

    const el = document.createElement('div');
    el.className = 'prep-overlay';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'Lista de cocina');
    el.innerHTML = `
      <div class="prep-panel">
        <div class="prep-toolbar">
          <label>Raciones <input type="number" class="prep-covers" min="0" max="999" placeholder="—" title="Opcional: la IA ajusta cantidades"></label>
          ${opts.generate ? '<button type="button" class="prep-btn prep-ai">✨ Detallar con IA</button>' : ''}
          <button type="button" class="prep-btn prep-reset" title="Quitar todas las marcas">↺ Desmarcar</button>
          <span class="prep-spacer"></span>
          <button type="button" class="prep-btn primary prep-print">🖨️ Imprimir</button>
          <button type="button" class="prep-btn prep-close">Cerrar</button>
        </div>
        <div class="prep-notice" role="status"></div>
        <article class="prep-sheet">
          <header class="prep-head">
            <h1>Lista de cocina</h1>
            <div class="prep-meta"><strong>${escHtml(opts.title || '')}</strong><br>${escHtml(opts.subtitle || '')}<span class="prep-covers-print"></span></div>
          </header>
          <div class="prep-content"></div>
          <footer class="prep-foot"><span>Responsable</span><span>Hora inicio</span><span>Hora fin</span></footer>
        </article>
      </div>`;
    const scrollY = window.scrollY;
    document.body.appendChild(el);
    document.body.classList.add('prep-open');
    if (window.matchMedia?.('(max-width:600px)').matches) window.scrollTo(0, 0);
    state = { el, scrollY, scope: opts.scope, courses, sig, list, ai, covers: saved?.covers || '', generate: opts.generate };
    $('.prep-covers').value = state.covers || '';
    const showCovers = () => { $('.prep-covers-print').textContent = state.covers ? ` · ${state.covers} raciones` : ''; };
    showCovers();
    setNotice(notice);
    save();
    renderSheet();

    el.addEventListener('click', onClick);
    el.addEventListener('change', e => {
      if (!e.target.classList.contains('prep-check')) return;
      const item = target(e.target);
      if (item) item.done = e.target.checked;
      save(); renderSheet();
    });
    el.addEventListener('input', e => {
      if (e.target.classList.contains('prep-covers')) {
        const n = Math.max(0, Math.min(999, parseInt(e.target.value, 10) || 0));
        state.covers = n || '';
        showCovers(); save(); return;
      }
      if (!e.target.classList.contains('prep-text')) return;
      const item = target(e.target);
      if (!item) return;
      item.text = e.target.value.slice(0, MAX_TEXT);
      const print = e.target.nextElementSibling;
      if (print?.classList.contains('prep-text-print')) print.textContent = item.text;
      save();
    });
    document.addEventListener('keydown', onKey);
    return true;
  }

  return { SECTIONS, PARTS, courseKey, normalizeCourses, signature, baseList, reconcile, fromAi, progress, open, close };
});
