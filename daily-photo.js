// Pure matching and review rules. No photos or unconfirmed guesses are persisted.
(function (root) {
  'use strict';
  const categories = ['primer', 'segundo', 'postre'];
  const tail = { primer: 1, segundo: 2, postre: 1 };
  const suffix = /\s*\(?\s*\+\s*(\d+(?:[.,]\d{1,2})?)\s*€\s*\)?\s*$/;
  const strip = text => String(text || '').replace(suffix, '').trim();
  const euros = n => Number(n).toFixed(2).replace('.', ',');
  const name = text => strip(text).toLowerCase().normalize('NFD').replace(/\u0301/g, '')
    .normalize('NFC').replace(/[.,;:()\s]+/g, ' ').trim();
  const key = (cat, text) => cat + ':' + name(text);
  // Keep the original Spanish/price as the storage key. Only fold variants for lookup.
  const spellings = new Map([
    ['pudim','pudin'], ['pudding','pudin'], ['puding','pudin'], ['puddin','pudin'], ['budin','pudin'],
    ['allioli','alioli'], ['crutones','picatoste'], ['croutons','picatoste'],
    ['crouton','picatoste'], ['cruton','picatoste'], ['picatostes','picatoste'],
    ['entrecote','entrecot'], ['coulan','coulant']
  ]);
  const qualifiers = /\b(sin|no|ni|o|excepto|menos|aparte|solo|extra|doble|libre)\b/;
  function normal(text) {
    return name(strip(text).replace(/\bc\s*\/\s*/gi,' con ').replace(/\bs\s*\/\s*/gi,' sin '))
      .replace(/\s+al momento$/, '').replace(/^helado de /,'helado ')
      .replace(/\bpimientos? del? padron\b/g,'pimiento de padron')
      .replace(/\bsalsa soja\b/g,'salsa de soja')
      .split(' ').map(w => {
        if (spellings.has(w)) return spellings.get(w);
        // Regular Spanish plurals, preserving words such as arroz, chips, anís and couscous.
        if (/^[a-zñü]{2,}[ao]s$/.test(w) && !/^(ambos|carlos|caos|couscous|hummus)$/.test(w)) return w.slice(0,-1);
        return w;
      }).join(' ');
  }
  const words = text => new Set(normal(text).split(' ').filter(w => w && !/^(a|de|del|con|el|la|los|las|y|e|al)$/.test(w)));
  const linked = value => value.replace(/\s+(?:con|y|e)\s+/g,' + ');
  // Only commute complete items in a list. Keep the main preparation and phrases like "sin sal" intact.
  function ingredients(text) {
    const clean = strip(text).toLowerCase();
    if (qualifiers.test(normal(clean))) return '';
    const parts = clean.split(/\s+con\s+/);
    if (parts.length > 2) return '';
    const sides = parts.pop().split(/\s*[,;]\s*|\s+(?:y|e)\s+/).map(normal).filter(Boolean);
    return sides.length > 1 ? normal(parts[0]) + '|' + sides.sort().join('|') : '';
  }
  function catalogue(library, history, date) {
    const entries = new Map();
    function add(d, cat, source, position) {
      if (!d?.spanish || !categories.includes(cat)) return;
      const id = key(cat, d.spanish);
      if (!entries.has(id)) entries.set(id, {
        id, cat, es: strip(d.spanish), ca: strip(d.catalan), en: strip(d.english), source,
        form: normal(d.spanish), signature: ingredients(d.spanish), tokens: words(d.spanish), prices: new Set(), past: new Set(),
        suffix: d.spanish.match(suffix)?.[0], positions: [0,0,0]
      });
      const hit = entries.get(id);
      // A current library price takes precedence over obsolete historical rates.
      const value = d.spanish.match(suffix)?.[1];
      (source === hit.source ? hit.prices : hit.past).add(value ? euros(value.replace(',', '.')) : '');
      if (position && position <= tail[cat]) hit.positions[position]++;
    }
    for (const d of library) add(d, d.category, 'Biblioteca');
    for (const day of Object.keys(history).filter(day => day < date).sort().reverse().slice(0, 60)) {
      for (const cat of categories) {
        const list = history[day]?.[cat] || [];
        list.forEach((d,i) => add(d, cat, 'Historial', list.length-i));
      }
    }
    for (const hit of entries.values()) {
      if (hit.prices.size === 1 && hit.prices.has('') && hit.past.size) {
        hit.prices = hit.past;
        hit.historicalPrice = [...hit.past].some(Boolean);
      }
    }
    return [...entries.values()];
  }

  function match(row, entries, aliases, position, typing = false) {
    const source = key(row.category, row.es);
    const remembered = aliases.find(a => a.from === source);
    const form = normal(row.es), signature = ingredients(row.es), tokens = words(row.es);
    const fixedSlot = !typing && position > 0 && position <= tail[row.category];
    const canExpand = fixedSlot && form.length >= 4 && !qualifiers.test(form);
    // Keep the main dish ahead of coincidental side-dish matches. Similarity
    // of a cut or protein alone may rank a suggestion but never select it.
    const head = form.split(' ')[0];
    const main = form.split(/ (?:con|a la|al|en|y) /)[0];
    const ranked = [];
    for (const d of entries) {
      if (d.cat !== row.category) continue;
      const overlap = [...tokens].filter(w => d.tokens.has(w)).length;
      const same = d.id === source;
      const learned = d.id === remembered?.to;
      const reordered = !!signature && signature === d.signature;
      const sameForm = form && form === d.form;
      const sameList = !!form && !qualifiers.test(form) && linked(form) === linked(d.form) && tokens.size >= 3;
      const prefix = typing && form.length >= 2 && d.form.includes(form);
      const expansion = canExpand && d.form.startsWith(form+' ') && !qualifiers.test(d.form);
      const times = d.positions[position] || 0;
      const repeats = fixedSlot ? d.positions.slice(1).reduce((a,b)=>a+b,0) : 0;
      const sameHead = head.length >= 3 && !qualifiers.test(head) && d.form.split(' ')[0] === head;
      const sameMain = sameHead && (d.form === main || d.form.startsWith(main+' '));
      const similarity = 2 * overlap / (tokens.size + d.tokens.size || 1);
      const priority = sameMain ? 1.15 : sameHead ? .7 : 0;
      const score = learned ? 6 : same ? 5 : sameForm ? 4.5 : sameList ? 4 : reordered ? 3.5 :
        expansion ? 2.5 : prefix ? 2.4 : priority + similarity;
      if (sameMain || similarity >= .35 || score >= 2.4 || overlap && overlap === tokens.size || (!typing && times >= 2)) {
        ranked.push({ d, score, times, repeats, learned, reordered, expansion });
      }
    }
    ranked.sort((a,b) => b.score - a.score || b.times - a.times || b.repeats - a.repeats);
    const top = ranked[0], second = ranked[1];
    // A recurring position alone never identifies the dish. Require the complete
    // short name, a stable rate and no competing expansion, even at the same price.
    const fixed = top?.expansion && top.score === 2.5 && top.d.source === 'Biblioteca' &&
      top.repeats >= 2 && top.d.prices.size === 1 && !top.d.prices.has('') &&
      !ranked.slice(1).some(x => x.expansion);
    const auto = top && ((top.score >= 3 && top.score !== second?.score) || fixed);
    const label = !auto ? 'Foto' : top.learned ? 'Aprendido' : fixed ? 'Suplemento habitual' :
      top.score === 3.5 ? 'Mismos ingredientes' : top.score < 5 ? top.d.source+' · Variante' : top.d.source;
    return {options: ranked.slice(0, 4), hit: auto ? top.d : null, label};
  }

  function choose(r, hit, label) {
    const o = r.original;
    r.hit = hit;
    r.label = label;
    r.es = hit?.es || o.es;
    r.ca = hit ? hit.ca : o.ca;
    r.en = hit ? hit.en : o.en;
    const prices = hit ? [...hit.prices] : [];
    r.price = o.supplement != null ? euros(o.supplement) : prices.length === 1 ? prices[0] : '';
    r.priceConflict = prices.length > 1 || (o.supplement != null && prices.length && !prices.includes(r.price));
    r.checked = false;
  }

  function positions(rows) {
    for (const category of categories) {
      const active = rows.filter(r => r.category === category && r.selected);
      active.forEach((r,i) => {
        const position = active.length-i;
        if (position !== r.position) r.checked = false;
        r.position = position;
        r.special = position <= tail[category];
      });
    }
  }

  // Independent visual check for a long pen stroke through the dish name.
  // Work on a small RGBA preview. A short correction or an underline is not enough.
  function strikeLines({data, width:w, height:h}) {
    const gray = new Uint8Array(w*h), ink = new Uint8Array(w*h);
    for (let i=0; i<gray.length; i++) gray[i] = (data[i*4]+2*data[i*4+1]+data[i*4+2]) >> 2;
    for (let i=5*w; i<gray.length-5*w; i++) {
      if (Math.max(gray[i-5*w],gray[i+5*w],gray[i-5*w+3],gray[i+5*w-3])-gray[i] > 28) ink[i]=1;
    }
    const start=Math.round(w*.07), length=Math.round(w*.37);
    const lines=[];
    // Sample a range of slopes across the left part of the sheet, where names begin.
    for (let rise=-32; rise<=32; rise+=2) {
      for (let y=10+Math.max(0,-rise); y<h-10-Math.max(0,rise); y++) {
        let hits=0, above=0, below=0;
        for (let x=0; x<length; x++) {
          const i=(y+Math.round(x*rise/length))*w+start+x;
          if (ink[i] || ink[i-w] || ink[i+w] || ink[i-2*w] || ink[i+2*w]) hits++;
          if (x+1-hits > length*.08) break;
          if (ink[i-6*w] || ink[i-7*w]) above++;
          if (ink[i+6*w] || ink[i+7*w]) below++;
        }
        if (hits/length >= .92 && Math.min(above,below)/length >= .07) {
          const at = Math.round(1000*(y+rise/2)/h);
          if (!lines.some(line=>Math.abs(line-at)<12)) lines.push(at);
        }
      }
    }
    return lines;
  }

  function checkStrikes(rows, lines) {
    // If the model marks several rows but we see fewer strokes, keep only
    // corroborated cancellations. The other names must be checked by the user.
    const cancelled = rows.filter(r=>r.crossed);
    const confirmed = new Set(), explained = new Set();
    const distanceToName = (row,at) => Math.abs(row.top+Math.min(22,(row.bottom-row.top)/2)-at);
    if (lines.length && cancelled.length>lines.length) {
      for (const at of lines) {
        const candidates=cancelled.filter(r=>r.top!=null && !confirmed.has(r))
          .map(row=>({row, distance:distanceToName(row,at)}))
          .sort((a,b)=>a.distance-b.distance);
        const first=candidates[0];
        if (first && first.distance<=32 && (!candidates[1] || candidates[1].distance-first.distance>=6)) {
          confirmed.add(first.row);
          explained.add(at);
        }
      }
      for (const r of cancelled) {
        if (confirmed.has(r)) continue;
        r.crossed=false;
        r.uncertain=true;
        r.checkMark=true;
      }
    }
    for (const at of lines) {
      if (explained.has(at)) continue;
      // For a wrapped dish the stroke runs through its first line, not its middle.
      const near=rows.filter(r=>r.top != null && r.top <= at && r.bottom >= at)
        .map(row=>({row, distance:distanceToName(row,at)}))
        .sort((a,b)=>a.distance-b.distance);
      const best=near[0];
      if (!best || best.distance>24 || best.row.crossed || best.row.mark==='correction') continue;
      if (near[1] && near[1].distance-best.distance<6) {
        for (const {row} of near) row.uncertain=true;
        continue;
      }
      const r=best.row;
      const expected={primer:5,segundo:6}[r.category];
      const extra=rows.filter(x=>x.category===r.category && !x.crossed).length>expected;
      // Do not suppress a dish from a count alone. Mark uncertain exclusions as recoverable.
      if (extra && (r.uncertain || best.distance<=12)) {
        r.crossed=true;
        r.possibleStrike=true;
      }
      r.uncertain=true;
    }
    return rows;
  }

  function prepare(originals, entries, aliases = []) {
    const rows = originals.map(original => ({ original, selected: !original.crossed, category: original.category }));
    positions(rows);
    for (const r of rows) {
      const result = match(r.original, entries, aliases, r.position);
      r.options = result.options;
      choose(r, result.hit, result.label);
    }
    return rows;
  }

  function reasons(r) {
    const notes = [];
    if (r.original.crossed) notes.push('Tachado');
    if (r.original.checkMark) notes.push('Comprobar posible tachadura');
    if (!r.selected) return notes;
    if (r.label === 'Suplemento habitual') notes.push('Nombre abreviado');
    if (r.original.uncertain || r.original.es.includes('?')) notes.push('Lectura dudosa');
    if (!r.hit && r.options.length) notes.push('Posible coincidencia');
    if (r.priceConflict) notes.push('Precios distintos');
    if (r.price || r.special || r.original.supplement != null || r.hit?.prices.size > 1 || r.hit?.suffix)
      notes.push(r.hit?.historicalPrice ? 'Suplemento del historial' : 'Revisar suplemento');
    return notes;
  }
  function issue(r) {
    if (!r.selected) return '';
    if (!r.es.trim() || r.es.includes('?')) return 'Completa el plato';
    if (!r.ca.trim() || r.ca.includes('?')) return 'Falta el catalán';
    if (/[€]|\+\s*\d/.test(r.es + ' ' + r.ca)) return 'Usa el campo de suplemento';
    if (r.price && (!/^\d{1,3}([.,]\d{1,2})?$/.test(r.price) || Number(r.price.replace(',','.')) <= 0))
      return 'Importe no válido';
    return !r.checked && reasons(r).length ? 'Revisar' : '';
  }
  function dish(r) {
    const price = r.price && euros(r.price.replace(',','.'));
    const reuse = price && r.hit?.suffix && r.hit.prices.size === 1 && r.hit.prices.has(price);
    const extra = reuse ? r.hit.suffix : price ? ' (+' + price + ' €)' : '';
    return { category:r.category, spanish:r.es.trim()+extra, catalan:r.ca.trim()+extra,
      english:r.en.trim() ? r.en.trim()+extra : '' };
  }
  function learn(aliases, rows) {
    let next = [...aliases];
    for (const r of rows) {
      if (!r.selected || r.original.crossed || r.original.checkMark || !r.original.es || r.original.es.includes('?') || issue(r)) continue;
      const from = key(r.category, r.original.es), to = key(r.category, r.es);
      next = next.filter(a => a.from !== from);
      if (from !== to) next.unshift({ from, to });
    }
    return next.slice(0, 300);
  }

  const api = { strikeLines, checkStrikes, categories, key, catalogue, match, prepare, choose, positions, reasons, issue, dish, learn };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DailyPhoto = api;
})(globalThis);
