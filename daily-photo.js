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
  const words = text => new Set(name(text).split(' ').filter(w => w && !/^(a|de|del|con|el|la|los|las|y|e|al)$/.test(w)));
  // Only commute complete items in a list. Keep the main preparation and phrases like "sin sal" intact.
  function ingredients(text) {
    const clean = strip(text).toLowerCase();
    if (/\b(sin|no|ni|o|excepto|menos|aparte)\b/.test(clean)) return '';
    const parts = clean.split(/\s+con\s+/);
    if (parts.length > 2) return '';
    const sides = parts.pop().split(/\s*[,;]\s*|\s+(?:y|e)\s+/).map(name).filter(Boolean);
    return sides.length > 1 ? name(parts[0]) + '|' + sides.sort().join('|') : '';
  }
  function catalogue(library, history, date) {
    const entries = new Map();
    function add(d, cat, source, position) {
      if (!d?.spanish || !categories.includes(cat)) return;
      const id = key(cat, d.spanish);
      if (!entries.has(id)) entries.set(id, {
        id, cat, es: strip(d.spanish), ca: strip(d.catalan), en: strip(d.english), source,
        signature: ingredients(d.spanish), tokens: words(d.spanish), prices: new Set(), past: new Set(),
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
    const signature = ingredients(row.es), tokens = words(row.es);
    const ranked = [];
    for (const d of entries) {
      if (d.cat !== row.category) continue;
      const overlap = [...tokens].filter(w => d.tokens.has(w)).length;
      const same = d.id === source;
      const learned = d.id === remembered?.to;
      const reordered = !!signature && signature === d.signature;
      const prefix = typing && name(row.es).length >= 2 && d.id.includes(name(row.es));
      const score = learned ? 5 : same ? 4 : reordered ? 3 : prefix ? 2 :
        (2 * overlap / (tokens.size + d.tokens.size || 1));
      const times = d.positions[position] || 0;
      if (score >= .35 || overlap && overlap === tokens.size || (!typing && times >= 2)) {
        ranked.push({ d, score, times, learned, reordered });
      }
    }
    ranked.sort((a,b) => b.score - a.score || b.times - a.times);
    const top = ranked[0];
    const auto = top && top.score >= 3 && top.score !== ranked[1]?.score;
    return {
      options: ranked.slice(0, 4), hit: auto ? top.d : null,
      label: !auto ? 'Foto' : top.learned ? 'Aprendido' : top.score === 3 ? 'Mismos ingredientes' : top.d.source
    };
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
    if (!r.selected) return notes;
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
      if (!r.selected || r.original.crossed || !r.original.es || r.original.es.includes('?') || issue(r)) continue;
      const from = key(r.category, r.original.es), to = key(r.category, r.es);
      next = next.filter(a => a.from !== from);
      if (from !== to) next.unshift({ from, to });
    }
    return next.slice(0, 300);
  }

  const api = { categories, key, catalogue, match, prepare, choose, positions, reasons, issue, dish, learn };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DailyPhoto = api;
})(globalThis);
