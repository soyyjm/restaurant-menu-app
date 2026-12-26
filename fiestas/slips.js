// Receipt slips for the 80 mm printers: draws a slip, turns it into ESC/POS bytes (image + cut) and hands
// it to the "Comandas Sol" program on the restaurant's till computer (tools/comandas-sol), which sends the
// bytes to the printer we name. Text goes as an image, so accents never depend on the printer's code page.
(function () {
  'use strict';
  const HOST = 'http://127.0.0.1:17890', FULL = 576, NARROW = 448, PAD = 12; // 72 mm printable at 203 dpi; narrow = 56 mm, keeps off a print head that is weak on the right
  const FONT = 'Jost, "Segoe UI", Arial, sans-serif';

  function wrap(g, text, max) {
    const out = [];
    for (const para of String(text).split(/\n/)) {
      let line = '';
      for (let word of para.replace(/\([^()]{1,18}\)/g, m => m.replace(/\s+/g, '\u00a0')).split(/[^\S\u00a0]+/).filter(Boolean)) { // "(4 + 3 pers.)" stays on one line
        while (g.measureText(word).width > max) { // a word longer than the paper
          let n = word.length - 1;
          while (n > 1 && g.measureText(word.slice(0, n)).width > max) n--;
          if (line) { out.push(line); line = ''; }
          out.push(word.slice(0, n)); word = word.slice(n);
        }
        const t = line ? line + ' ' + word : word;
        if (g.measureText(t).width > max) { out.push(line); line = word; } else line = t;
      }
      if (line) out.push(line);
    }
    return out;
  }

  // d: { title, mesa, name, info, alert, lines: [{ n, text }], comment }
  function draw(d, copy, narrow) {
    const W = narrow ? NARROW : FULL;
    const c = document.createElement('canvas'); c.width = W; c.height = 6000;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, c.height); g.fillStyle = '#000'; g.textBaseline = 'top';
    let y = 10;
    const font = (px, w = 600) => { g.font = `${w} ${px}px ${FONT}`; };
    const text = (s, px, w, x = PAD, max = W - PAD - x) => { font(px, w); for (const l of wrap(g, s, max)) { g.fillText(l, x, y); y += Math.round(px * 1.22); } };
    const box = (s, px) => { const top = y; y += 12; text(s, px, 700, PAD + 14, W - 2 * PAD - 28); y += 8; g.lineWidth = 5; g.strokeStyle = '#000'; g.strokeRect(PAD + 2, top + 2, W - 2 * PAD - 4, y - top - 4); y += 12; };
    font(38, 700); const cw = g.measureText(copy).width + 28;
    g.fillText(d.title, PAD, y + 7);
    g.fillRect(W - PAD - cw, y, cw, 54); g.fillStyle = '#fff'; g.fillText(copy, W - PAD - cw + 14, y + 7); g.fillStyle = '#000';
    y += 62;
    text(d.mesa, 88, 700); y -= 4;
    text(d.name, 38, 700); text(d.info, 32, 600);
    y += 6; g.fillRect(PAD, y, W - 2 * PAD, 5); y += 16;
    if (d.alert) box(d.alert, 34);
    for (const l of d.lines) {
      const top = y; font(46, 700); g.fillText(l.n + '×', PAD, top - 4);
      text(l.text, 36, 600, PAD + 84); y = Math.max(y, top + 46) + 6;
      for (let x = PAD; x < W - PAD; x += 12) g.fillRect(x, y, 7, 2);
      y += 12;
    }
    if (d.comment) { y += 4; text(d.comment, 32, 600); }
    const h = Math.min(c.height, y + 10);
    return { w: W, h, px: g.getImageData(0, 0, W, h).data };
  }

  function escpos({ w, h, px }) {
    const row = w / 8, out = [0x1b, 0x40, 0x1b, 0x61, 0x00]; // reset, align left
    for (let y0 = 0; y0 < h; y0 += 128) { // bands: small printers have small buffers
      const n = Math.min(128, h - y0);
      out.push(0x1d, 0x76, 0x30, 0, row & 255, row >> 8, n & 255, n >> 8);
      for (let y = y0; y < y0 + n; y++) for (let b = 0; b < row; b++) {
        let v = 0;
        for (let i = 0; i < 8; i++) if (px[(y * w + b * 8 + i) * 4] < 150) v |= 128 >> i;
        out.push(v);
      }
    }
    out.push(0x1d, 0x56, 0x42, 0x00); // feed to the blade and cut
    return Uint8Array.from(out);
  }

  async function bytes(d, copy, narrow) {
    try { await Promise.all(['600 36px Jost', '700 36px Jost'].map(f => document.fonts.load(f, 'Mésa 1×'))); } catch {}
    return escpos(draw(d, copy, narrow));
  }

  async function call(path, body) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 20000);
    try {
      const r = await fetch(HOST + path, { signal: ctl.signal, ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || r.status);
      return j;
    } finally { clearTimeout(t); }
  }
  const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };

  window.FiestasSlips = {
    draw, escpos, bytes,
    status: () => call('/status'),
    print: async (printer, d, copy, narrow) => call('/print', { printer, title: `${d.title} ${d.mesa} ${copy}`, data: b64(await bytes(d, copy, narrow)) }),
  };
})();
