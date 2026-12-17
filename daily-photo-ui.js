// Uses the daily editor's authenticated proxy, date, menu, library and save queue.
window.bindDailyPhoto = function bindDailyPhoto(editor) {
  'use strict';
  const { $, esc, toast, menuDateLabel, callGeminiProxy, translateText, summarizeGeminiError, menuDishCount, state, apply } = editor;
  const P = DailyPhoto, dialog = $('photoDialog'), list = $('photoList');
  const titles = {primer:'Primeros', segundo:'Segundos', postre:'Postres'};
  let draft;
  const valid = d => dialog.open && draft === d && d.owner === state().cacheOwner &&
    d.generation === state().authGeneration && d.date === state().activeDate && d.date === $('menuDate').value;
  const alert = message => { $('photoAlert').textContent = message; };

  function clearImage() {
    const img = $('photoImage');
    if (img.src) URL.revokeObjectURL(img.src);
    img.removeAttribute('src');
    $('photoOriginal').open = false;
    $('photoOriginal').hidden = true;
  }
  function cancel() {
    if (!draft?.rows.length || confirm('¿Descartar la revisión de la foto? El menú no cambiará.')) dialog.close();
  }
  dialog.oncancel = e => { e.preventDefault(); cancel(); };
  $('photoCancel').onclick = cancel;
  dialog.onclose = () => {
    draft = null;
    clearImage();
    list.replaceChildren();
  };
  $('photoOpen').onclick = () => {
    const { currentUser, activeDate, editingId, cacheOwner, authGeneration, todayMenu, aliases } = state();
    if (!currentUser) return toast('Inicia sesión en Ajustes para leer una foto.', 'info');
    if (!activeDate || activeDate !== $('menuDate').value) return toast('Espera a que se cargue la fecha.', 'info');
    if (editingId !== null) return toast('Termina de editar el plato antes de importar.', 'info');
    draft = { owner:cacheOwner, generation:authGeneration, date:activeDate, rows:[], entries:[],
      snapshot:JSON.stringify(todayMenu), aliases };
    $('photoDate').textContent = menuDateLabel(activeDate, {weekday:'long', day:'numeric', month:'long', year:'numeric'});
    $('photoPick').hidden = false;
    $('photoActions').hidden = $('photoReview').hidden = true;
    $('photoStatus').textContent = '';
    $('photoLibrary').checked = true;
    $('photoMode').value = 'merge';
    alert('');
    dialog.showModal();
    $('photoBody').scrollTop = 0;
  };
  $('photoCamera').onclick = () => $('photoCapture').click();
  $('photoBrowse').onclick = () => $('photoFile').click();
  $('photoFile').onchange = $('photoCapture').onchange = async e => {
    const d = draft, file = e.target.files[0];
    e.target.value = '';
    if (!file || !d || !valid(d) || $('photoPick').hidden) return;
    $('photoPick').hidden = true;
    $('photoStatus').textContent = 'Preparando la foto…';
    try {
      const {photo,lines} = await compress(file);
      if (!valid(d)) return;
      $('photoImage').src = URL.createObjectURL(photo);
      $('photoOriginal').hidden = false;
      $('photoStatus').textContent = 'Leyendo platos, tachaduras y traducciones…';
      const result = await callGeminiProxy({ photo, lines });
      if (!valid(d)) return;
      if (!result.rows?.length) throw Error(result.error || 'No se han encontrado platos.');
      d.entries = P.catalogue(state().library, state().menuHistory, d.date);
      d.rows = P.prepare(P.checkStrikes(result.rows, lines), d.entries, d.aliases);
      $('photoStatus').textContent = '';
      $('photoExisting').hidden = !menuDishCount();
      $('photoActions').hidden = $('photoReview').hidden = false;
      render();
    } catch (error) {
      if (!valid(d)) return;
      clearImage();
      $('photoStatus').textContent = 'No se pudo leer la foto. ' + summarizeGeminiError(error.message);
      $('photoPick').hidden = false;
    }
  };

  // Re-encode upright pixels, without camera metadata or the original filename.
  async function compress(file) {
    if (file.size > 32*1024*1024 || !file.type.startsWith('image/')) throw Error('Usa una imagen de hasta 32 MB.');
    const img = new Image();
    img.src = URL.createObjectURL(file);
    try {
      await img.decode().catch(() => { throw Error('Prueba con JPEG o PNG.'); });
      const scale = Math.min(1, 2600 / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth*scale);
      canvas.height = Math.round(img.naturalHeight*scale);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'white';
      ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(img, 0,0,canvas.width,canvas.height);
      const preview = document.createElement('canvas');
      preview.width = 720;
      preview.height = Math.min(1280, Math.round(720*canvas.height/canvas.width));
      const small = preview.getContext('2d');
      small.imageSmoothingQuality = 'high';
      small.drawImage(canvas,0,0,preview.width,preview.height);
      const lines = P.strikeLines(small.getImageData(0,0,preview.width,preview.height));
      for (const quality of [.91,.8,.67]) {
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
        if (blob?.size && blob.size <= 4*1024*1024) return {photo:blob, lines};
      }
      throw Error('Prueba con una foto más pequeña.');
    } finally { URL.revokeObjectURL(img.src); }
  }

  function showLine(row, card) {
    const area = card.querySelector('.photo-line');
    if (area.childNodes.length) { area.hidden = !area.hidden; return; }
    const { top, bottom } = row.original;
    const img = $('photoImage');
    if (!img.naturalWidth || top == null) {
      $('photoOriginal').open = true;
      $('photoOriginal').scrollIntoView({block:'start'});
      return;
    }
    const from = Math.max(0, top-22)/1000, to = Math.min(1000, bottom+22)/1000;
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = Math.ceil(img.naturalHeight*(to-from));
    canvas.getContext('2d').drawImage(img, 0, -from*img.naturalHeight);
    canvas.title = 'Ampliar o reducir';
    canvas.onclick = () => canvas.classList.toggle('zoom');
    area.append(canvas);
  }

  function choices(r) {
    const options = r.options.map(({d,times}, j) => {
      const amount = [...d.prices].map(p => p ? '+'+p+' €' : 'sin extra').join(' / ');
      const frequent = times >= 2 ? ' · '+times+' veces aquí' : '';
      return `<option value="${j}" ${r.hit===d?'selected':''}>${esc(d.source+' · '+d.es+' · '+amount+frequent)}</option>`;
    }).join('');
    return `<option value="">${esc('Foto · '+r.original.es)}</option>${options}`;
  }
  function card(r, i) {
    const original = r.original;
    return `<article class="photo-row ${r.selected?'':'excluded'}" data-photo-row="${i}">
      <div class="photo-row-head">
        <label><input type="checkbox" data-field="selected" ${r.selected?'checked':''}> ${r.selected?'Incluir':original.possibleStrike?'Posible tachado · recuperar':original.crossed?'Tachado · recuperar':'Volver a incluir'}</label>
        ${original.es ? '<button class="photo-link" data-action="line">Ver manuscrito</button>' : ''}
        ${r.selected ? `<select data-field="category" aria-label="Categoría">${P.categories.map(c => `<option value="${c}" ${c===r.category?'selected':''}>${titles[c]}</option>`).join('')}</select>` : ''}
      </div>
      <div class="photo-line"></div>
      ${!r.selected ? `<s>${esc(r.es)}</s>` : `
      <div class="photo-note"></div>
      <select data-field="choice" class="photo-choice" aria-label="Elegir coincidencia" ${r.options.length?'':'hidden'}>${choices(r)}</select>
      <div class="photo-fields">
        <label>Español<textarea data-field="es" rows="2" lang="es" maxlength="300">${esc(r.es)}</textarea></label>
        <label>Català<textarea data-field="ca" rows="2" lang="ca" maxlength="300">${esc(r.ca)}</textarea></label>
      </div>
      <div class="photo-row-bottom">
        <button class="photo-link" data-action="translate">Traducir</button>
        <label class="photo-price">Supl. + <input type="text" inputmode="decimal" data-field="price" value="${esc(r.price)}" placeholder="—" maxlength="6"> €</label>
        <button class="btn btn-olive btn-small" data-action="check"></button>
      </div>`}
    </article>`;
  }

  function render() {
    const rows = draft.rows;
    P.positions(rows);
    list.innerHTML = P.categories.map(c => `<h3>${titles[c]}</h3>` +
      rows.map((r,i) => r.category === c ? card(r,i) : '').join('') +
      `<button class="photo-link" data-add="${c}">+ Añadir plato</button>`).join('');
    update();
  }

  function update() {
    alert('');
    const rows = draft.rows, selected = rows.filter(r=>r.selected);
    const counts = P.categories.map(c=>selected.filter(r=>r.category===c).length);
    const unusual = counts[0]!==5 || counts[1]!==6 || !counts[2];
    const excluded = rows.length-selected.length;
    const matched = selected.filter(r=>r.hit).length;
    const suggestions = selected.filter(r=>!r.hit && r.options.length).length;
    $('photoCounts').classList.toggle('warn', unusual);
    $('photoCounts').textContent = `${counts[0]} primeros · ${counts[1]} segundos · ${counts[2]} postres · ${excluded} ${excluded===1?"excluido":"excluidos"}` +
      (unusual ? ' · Comprueba si falta algún plato.' : '') +
      `\nCon coincidencia: ${matched} · Con sugerencias: ${suggestions} · Sin coincidencia: ${selected.length-matched-suggestions}`;
    let pending = 0;
    for (const el of list.querySelectorAll('[data-photo-row]')) {
      const r = rows[el.dataset.photoRow];
      if (!r.selected) continue;
      const issue = P.issue(r);
      if (issue) pending++;
      el.classList.toggle('pending', !!issue);
      const note = el.querySelector('.photo-note');
      const reasons = P.reasons(r);
      const extra = r.price ? '+'+r.price+' €' : 'sin extra';
      const source = r.hit && r.es !== r.original.es ? 'Foto «'+r.original.es+'»' : '';
      note.textContent = [r.label, source, r.special ? 'Posición habitual de suplemento' : '',
        issue ? reasons.join(' · ') : r.checked ? 'Revisado' : '', issue !== 'Revisar' ? issue : ''].filter(Boolean).join(' · ');
      const button = el.querySelector('[data-action=check]');
      button.hidden = !reasons.length || r.checked;
      button.textContent = 'Confirmar ' + (r.special || r.price || r.priceConflict || r.original.supplement != null || r.hit?.suffix ? extra : 'plato');
    }
    $('photoPending').disabled = !pending;
    $('photoPending').textContent = pending ? `Revisar (${pending}) ↓` : '✓ Revisado';
    $('photoApply').textContent = !menuDishCount() ? 'Crear menú' : $('photoMode').value === 'replace' ? 'Reemplazar menú' : 'Añadir al menú';
    $('photoApply').disabled = !selected.length;
  }
  $('photoMode').onchange = update;
  $('photoPending').onclick = () => list.querySelector('.pending')?.scrollIntoView({block:'center'});


  list.oninput = e => {
    const field = e.target.dataset.field;
    if (!['es','ca','price'].includes(field)) return;
    const el = e.target.closest('[data-photo-row]');
    const r = draft.rows[el.dataset.photoRow];
    r[field] = e.target.value;
    r.checked = false;
    if (field === 'es') {
      r.hit = null;
      r.label = 'Editado';
      r.ca = r.en = '';
      el.querySelector('[data-field=ca]').value = '';
      const select = el.querySelector('[data-field=choice]');
      r.options = P.match(r, draft.entries, draft.aliases, r.position, true).options;
      select.innerHTML = choices(r);
      select.hidden = !r.options.length;
      select.prepend(new Option('Buscar en la biblioteca · '+r.options.length, 'manual', true, true));
      select.options[0].disabled = true;
      if (r.price) {
        r.priceConflict = true;
        r.price = '';
        el.querySelector('[data-field=price]').value = '';
      }
    }
    update();
  };

  list.onchange = e => {
    const field = e.target.dataset.field;
    if (!['category','selected','choice'].includes(field)) return;
    const r = draft.rows[e.target.closest('[data-photo-row]').dataset.photoRow];
    if (field === 'selected') {
      r.selected = e.target.checked;
      r.checked = false;
    } else if (field === 'choice') {
      const hit = r.options[e.target.value]?.d;
      P.choose(r, hit, hit?.source || 'Foto');
    } else {
      r.category = e.target.value;
      r.hit = null;
      r.checked = false;
      r.label = 'Editado';
      P.positions(draft.rows);
      r.options = P.match(r, draft.entries, draft.aliases, r.position).options;
    }
    render();
  };

  list.onclick = async e => {
    const d = draft;
    if (!d || !valid(d)) return;
    const { add, action } = e.target.dataset;
    if (add) {
      const [r] = P.prepare([{category:add, es:'', ca:'', en:'', supplement:null}], []);
      d.rows.push(r);
      render();
      list.querySelector('[data-photo-row="'+(d.rows.length-1)+'"] textarea').focus();
      return;
    }
    if (!action) return;
    const el = e.target.closest('[data-photo-row]');
    const r = d.rows[el.dataset.photoRow];
    if (action === 'line') return showLine(r, el);
    if (action === 'check') {
      r.checked = true;
      if (P.issue(r)) { r.checked = false; return alert(P.issue(r)); }
      update();
      $('photoPending').click();
    }
    if (action === 'translate') {
      const es = r.es.trim(), ca = r.ca;
      if (!es) return alert('Escribe primero el nombre en español.');
      e.target.disabled = true;
      e.target.textContent = 'Traduciendo…';
      try {
        const result = await translateText(es);
        if (!valid(d) || !el.isConnected || es !== r.es.trim() || r.ca !== ca) return;
        r.ca = result.catalan;
        el.querySelector('[data-field=ca]').value = r.ca;
        r.checked = false;
        update();
      } catch {
        if (valid(d)) alert('No se pudo traducir. Puedes escribir el catalán.');
      } finally {
        e.target.disabled = false;
        e.target.textContent = 'Traducir';
      }
    }
  };

  $('photoApply').onclick = () => {
    const d = draft;
    if (!d || !valid(d) || d.snapshot !== JSON.stringify(state().todayMenu)) {
      return alert('Ha cambiado la fecha, la sesión o el menú. Vuelve a abrir la foto.');
    }
    if (d.rows.some(P.issue)) {
      $('photoPending').click();
      return alert('Revisa los platos marcados antes de guardar.');
    }
    const error = apply(d);
    if (error) return alert(error);
    dialog.close();
  };
};
