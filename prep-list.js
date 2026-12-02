// Kitchen prep list ("Lista de preparación") for a Menú del Día or a Menú cerrado.
// Pure helpers are exported for Node tests; the overlay UI runs only in the browser.
// Lists are kept per menu in localStorage (prep_v1_<scope>), with their check marks.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PrepList = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SECTIONS = [
    { key: 'picapica', label: 'Picapica / para compartir' },
    { key: 'primeros', label: 'Primeros platos' },
    { key: 'segundos', label: 'Segundos platos' },
    { key: 'guarniciones', label: 'Guarniciones' },
    { key: 'salsas', label: 'Salsas, fondos y aliños' },
    { key: 'postres', label: 'Postres' },
    { key: 'general', label: 'Mise en place general' }
  ];
  const SECTION_KEYS = SECTIONS.map(s => s.key);
  const COURSE_KEYS = ['picapica', 'primeros', 'segundos', 'postres'];

  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const uid = () => 'p' + Math.random().toString(36).slice(2, 10);

  // Which kitchen section a menu course belongs to, from its title; position decides otherwise.
  function courseKey(title, index = 0, count = 1) {
    const t = norm(title);
    if (/pica|tapa|aperitiv|compartir|centro|snack|entrants? per|para picar|starters? to share/.test(t)) return 'picapica';
    if (/postre|dulce|dessert|postres|sobremesa|reposteria|pastis/.test(t)) return 'postres';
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

  function baseItems(courses) {
    return normalizeCourses(courses).flatMap(c => c.dishes.map(dish => ({ id: uid(), section: c.key, dish, task: '', done: false })));
  }

  // Keep what still applies after the menu changed: tasks for removed dishes go, new dishes get a line.
  function reconcile(items, courses) {
    const current = normalizeCourses(courses);
    const names = new Set(current.flatMap(c => c.dishes.map(norm)));
    const kept = (items || []).filter(it => !it.dish || names.has(norm(it.dish)) || it.manual);
    const covered = new Set(kept.map(it => norm(it.dish)));
    const added = baseItems(current).filter(it => !covered.has(norm(it.dish)));
    return { items: [...kept, ...added], removed: (items || []).length - kept.length, added: added.length };
  }

  // Gemini result { sections: [{ key, items: [{ dish, task }] }] } → items; every menu dish keeps at least one line.
  function fromAi(prep, courses, previous = []) {
    const done = new Set((previous || []).filter(it => it.done).map(it => `${it.section}|${norm(it.dish)}|${norm(it.task)}`));
    const items = [];
    for (const sec of prep?.sections || []) {
      const key = SECTION_KEYS.includes(sec?.key) ? sec.key : 'general';
      for (const it of sec?.items || []) {
        const task = String(it?.task || '').trim().slice(0, 300);
        const dish = String(it?.dish || '').trim().slice(0, 200);
        if (!task) continue;
        items.push({ id: uid(), section: key, dish, task, done: done.has(`${key}|${norm(dish)}|${norm(task)}`) });
      }
    }
    const covered = new Set(items.map(it => norm(it.dish)));
    for (const it of baseItems(courses)) if (!covered.has(norm(it.dish))) items.push(it);
    return items;
  }

  function grouped(items) {
    return SECTIONS.map(s => ({ ...s, items: (items || []).filter(it => it.section === s.key) }));
  }

  // ==================== Browser UI ====================
  const STYLE = `
.prep-overlay{position:fixed;inset:0;z-index:2000;background:rgba(20,17,13,.55);overflow:auto;padding:24px 12px}
.prep-panel{max-width:860px;margin:0 auto;background:var(--paper,#faf8f5);border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.25)}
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
.prep-sheet{padding:22px 28px 28px;color:var(--ink,#14110d);font-family:var(--font-body,sans-serif)}
.prep-head{display:flex;justify-content:space-between;gap:16px;align-items:flex-end;border-bottom:2px solid var(--ink,#14110d);padding-bottom:10px;margin-bottom:6px}
.prep-head h1{font:700 26px var(--font-display,Georgia,serif);margin:0}
.prep-head .prep-meta{font-size:13px;text-align:right;line-height:1.5}
.prep-progress{font-size:12px;color:var(--ink-faint,#4e463f);margin:4px 0 8px}
.prep-section{margin-top:18px;break-inside:avoid-page}
.prep-section h2{display:flex;justify-content:space-between;align-items:baseline;font:700 15px var(--font-body,sans-serif);text-transform:uppercase;letter-spacing:.06em;margin:0 0 6px;padding-bottom:4px;border-bottom:1px solid var(--cream,#ede7dd)}
.prep-section h2 small{font-weight:500;letter-spacing:0;text-transform:none;color:var(--ink-faint,#4e463f)}
.prep-list{list-style:none;margin:0;padding:0}
.prep-item{display:flex;align-items:flex-start;gap:10px;padding:6px 0;border-bottom:1px dashed var(--cream,#ede7dd);break-inside:avoid}
.prep-item input[type=checkbox]{width:20px;height:20px;margin-top:2px;flex:none;accent-color:var(--olive,#5a6e3c);cursor:pointer}
.prep-body{flex:1;min-width:0;display:flex;flex-wrap:wrap;gap:2px 8px;align-items:baseline}
.prep-dish{font-weight:700;font-size:14px}
.prep-dish:empty{display:none}
.prep-task{flex:1 1 220px;min-width:0;border:0;border-bottom:1px solid transparent;background:transparent;font:14px var(--font-body,sans-serif);color:inherit;padding:1px 0}
.prep-task:hover,.prep-task:focus{border-bottom-color:var(--cream,#ede7dd);outline:none}
.prep-item.done .prep-dish,.prep-item.done .prep-task{text-decoration:line-through;color:var(--ink-faint,#4e463f)}
.prep-del{border:0;background:none;color:var(--wine,#7a2e3b);cursor:pointer;font-size:15px;padding:2px 6px;opacity:.6}
.prep-del:hover{opacity:1}
.prep-add{margin-top:6px;border:0;background:none;color:var(--olive,#5a6e3c);font:600 13px var(--font-body,sans-serif);cursor:pointer;padding:4px 0}
.prep-foot{margin-top:26px;display:flex;gap:30px;font-size:13px}
.prep-foot span{flex:1;border-top:1px solid var(--ink,#14110d);padding-top:4px}
.prep-print-box{display:none}
@media (max-width:600px){body.prep-open>*:not(.prep-overlay){display:none!important}.prep-overlay{padding:0;position:absolute;min-height:100%;overflow:visible}.prep-panel{border-radius:0;min-height:100vh}.prep-toolbar{top:0;border-radius:0}.prep-sheet{padding:16px}.prep-head{flex-direction:column;align-items:flex-start}.prep-head .prep-meta{text-align:left}}
@media print{
  @page{size:A4;margin:12mm}
  body.prep-open>*:not(.prep-overlay){display:none!important}
  body.prep-open{background:#fff!important;min-height:0}
  .prep-overlay{position:static;padding:0;background:none;overflow:visible}
  .prep-panel{box-shadow:none;max-width:none;border-radius:0;background:#fff}
  .prep-toolbar,.prep-notice,.prep-ai-hint,.prep-del,.prep-add,.prep-add-row,.prep-empty-section{display:none!important}
  .prep-sheet{padding:0;color:#000}
  .prep-item input[type=checkbox]{display:none}
  .prep-print-box{display:block;width:14px;height:14px;border:1.5px solid #000;flex:none;margin-top:2px;position:relative}
  .prep-item.done .prep-print-box::after{content:'✓';position:absolute;top:-5px;left:1px;font-size:14px}
  .prep-item.done .prep-dish,.prep-item.done .prep-task{text-decoration:none;color:#000}
  .prep-task{border:0!important}
  .prep-item{border-bottom:1px solid #ccc}
}`;

  let state = null;
  const $ = sel => state?.el.querySelector(sel);
  const escHtml = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const storageKey = scope => `prep_v1_${scope}`;

  function load(scope) {
    try { return JSON.parse(localStorage.getItem(storageKey(scope))) || null; } catch { return null; }
  }
  function save() {
    if (!state) return;
    const { scope, sig, items, covers, ai } = state;
    try { localStorage.setItem(storageKey(scope), JSON.stringify({ sig, items, covers, ai, updated: new Date().toISOString() })); } catch {}
  }

  function injectStyle() {
    if (document.getElementById('prepListStyle')) return;
    const style = document.createElement('style');
    style.id = 'prepListStyle';
    style.textContent = STYLE;
    document.head.appendChild(style);
  }

  function setNotice(text) { const n = $('.prep-notice'); if (n) n.textContent = text || ''; }

  function renderSheet() {
    const groups = grouped(state.items);
    const total = state.items.length, done = state.items.filter(i => i.done).length;
    const options = SECTIONS.map(s => `<option value="${s.key}">${escHtml(s.label)}</option>`).join('');
    $('.prep-content').innerHTML = `
      <div class="prep-progress">${done} de ${total} tareas hechas${state.ai ? '<span class="prep-ai-hint"> · detallada con IA, revísala antes de imprimir</span>' : ''}</div>
      ${groups.map(g => `
        <section class="prep-section${g.items.length ? '' : ' prep-empty-section'}" data-section="${g.key}" ${g.items.length ? '' : 'hidden'}>
          <h2>${escHtml(g.label)} <small>${g.items.filter(i => i.done).length}/${g.items.length}</small></h2>
          <ul class="prep-list">${g.items.map(it => `
            <li class="prep-item${it.done ? ' done' : ''}" data-id="${it.id}">
              <input type="checkbox" ${it.done ? 'checked' : ''} aria-label="Hecho: ${escHtml(it.dish || it.task)}">
              <span class="prep-print-box" aria-hidden="true"></span>
              <div class="prep-body">
                <span class="prep-dish">${escHtml(it.dish)}</span>
                <input class="prep-task" value="${escHtml(it.task)}" placeholder="${it.dish ? 'Qué preparar (opcional)' : 'Tarea'}" aria-label="Tarea">
              </div>
              <button type="button" class="prep-del" title="Quitar" aria-label="Quitar">✕</button>
            </li>`).join('')}
          </ul>
          <button type="button" class="prep-add" data-add="${g.key}">+ Añadir tarea</button>
        </section>`).join('')}
      <div class="prep-add-row" style="margin-top:14px;display:flex;gap:8px;align-items:center">
        <select class="prep-add-section" style="padding:6px;border-radius:6px;border:1px solid var(--cream,#ede7dd)">${options}</select>
        <button type="button" class="prep-btn prep-add-any">+ Añadir tarea en esta sección</button>
      </div>`;
  }

  function addItem(section) {
    const item = { id: uid(), section, dish: '', task: '', done: false, manual: true };
    state.items.push(item);
    save(); renderSheet();
    state.el.querySelector(`[data-id="${item.id}"] .prep-task`)?.focus();
  }

  async function detailWithAi() {
    if (!state.generate) return;
    if (state.items.some(i => i.done) && !confirm('Se rehará la lista con IA. Las tareas añadidas a mano se sustituirán. ¿Continuar?')) return;
    const btn = $('.prep-ai');
    btn.disabled = true; btn.textContent = 'Detallando…';
    setNotice('');
    const courses = normalizeCourses(state.courses);
    try {
      const res = await state.generate({
        dishes: courses.flatMap(c => c.dishes.map(name => ({ course: c.key, name }))),
        covers: state.covers || null
      });
      if (!res?.prep) throw new Error(res?.error || 'respuesta vacía');
      state.items = fromAi(res.prep, state.courses, state.items);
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

  // opts: { scope, title, subtitle, courses: [{ title, key?, dishes: [name] }], generate?: async ({ dishes, covers }) => ({ prep } | { error }) }
  function open(opts) {
    if (state) close();
    injectStyle();
    const courses = normalizeCourses(opts.courses);
    if (!courses.length) return false;
    const sig = signature(courses);
    const saved = load(opts.scope);
    let items, ai = false, notice = '';
    if (saved?.items && saved.sig === sig) { items = saved.items; ai = !!saved.ai; }
    else if (saved?.items?.length) {
      const r = reconcile(saved.items, courses);
      items = r.items; ai = !!saved.ai;
      if (r.removed || r.added) notice = `El menú ha cambiado: ${r.added} plato(s) nuevo(s), ${r.removed} tarea(s) quitada(s). Puedes volver a detallar con IA.`;
    } else items = baseItems(courses);

    const el = document.createElement('div');
    el.className = 'prep-overlay';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'Lista de preparación para cocina');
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
            <h1>Lista de preparación · Cocina</h1>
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
    state = { el, scrollY, scope: opts.scope, courses, sig, items, ai, covers: saved?.covers || '', generate: opts.generate };
    $('.prep-covers').value = state.covers || '';
    const showCovers = () => { $('.prep-covers-print').textContent = state.covers ? ` · ${state.covers} raciones` : ''; };
    showCovers();
    setNotice(notice);
    save();
    renderSheet();

    el.addEventListener('click', e => {
      const t = e.target;
      if (t === el || t.closest('.prep-close')) return close();
      if (t.closest('.prep-print')) return window.print();
      if (t.closest('.prep-ai')) return detailWithAi();
      if (t.closest('.prep-reset')) { state.items.forEach(i => { i.done = false; }); save(); return renderSheet(); }
      if (t.closest('.prep-add-any')) return addItem($('.prep-add-section').value);
      const add = t.closest('[data-add]');
      if (add) return addItem(add.dataset.add);
      const li = t.closest('.prep-item');
      if (li && t.closest('.prep-del')) {
        state.items = state.items.filter(i => i.id !== li.dataset.id);
        save(); return renderSheet();
      }
    });
    el.addEventListener('change', e => {
      const li = e.target.closest('.prep-item');
      if (li && e.target.type === 'checkbox') {
        const it = state.items.find(i => i.id === li.dataset.id);
        if (it) it.done = e.target.checked;
        save(); renderSheet();
      }
    });
    el.addEventListener('input', e => {
      if (e.target.classList.contains('prep-covers')) {
        const n = Math.max(0, Math.min(999, parseInt(e.target.value, 10) || 0));
        state.covers = n || '';
        showCovers(); save(); return;
      }
      const li = e.target.closest('.prep-item');
      if (li && e.target.classList.contains('prep-task')) {
        const it = state.items.find(i => i.id === li.dataset.id);
        if (it) { it.task = e.target.value.slice(0, 300); save(); }
      }
    });
    document.addEventListener('keydown', onKey);
    return true;
  }

  return { SECTIONS, courseKey, normalizeCourses, signature, baseItems, reconcile, fromAi, grouped, open, close };
});
