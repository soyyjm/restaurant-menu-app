const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../prep-list.js');

const menu = [
  { key: 'primeros', dishes: ['Crema de calabaza', ' '] },
  { key: 'segundos', dishes: ['Entrecot a la brasa', 'Merluza en salsa verde'] },
  { key: 'postres', dishes: ['Flan casero', 'Tarta de queso'] }
];

test('course titles map to kitchen sections', () => {
  assert.equal(P.courseKey('Para picar al centro', 0, 4), 'picapica');
  assert.equal(P.courseKey('Primer plato', 1, 4), 'primeros');
  assert.equal(P.courseKey('Segundos a elegir', 2, 4), 'segundos');
  assert.equal(P.courseKey('Postres', 3, 4), 'postres');
  assert.equal(P.courseKey('Dolç final', 0, 3), 'postres');
  assert.equal(P.courseKey('', 0, 3), 'primeros');
  assert.equal(P.courseKey('', 1, 3), 'segundos');
  assert.equal(P.courseKey('', 2, 3), 'postres');
});

test('basic list: one row per savory dish with a main box; desserts as one line of boxes', () => {
  const list = P.baseList(menu);
  assert.deepEqual(list.rows.map(r => [r.section, r.dish, r.parts.map(p => p.key).join()]), [
    ['primeros', 'Crema de calabaza', 'main'],
    ['segundos', 'Entrecot a la brasa', 'main'],
    ['segundos', 'Merluza en salsa verde', 'main']
  ]);
  assert.deepEqual(list.desserts, [{ dish: 'Flan casero', done: false }, { dish: 'Tarta de queso', done: false }]);
  assert.deepEqual(P.progress(list), { done: 0, total: 5 });
});

test('AI detail: three boxes only where needed, check marks kept while text is unchanged', () => {
  const prev = P.baseList(menu);
  prev.desserts[0].done = true;
  const first = P.fromAi({ dishes: [
    { dish: 'entrecot a la brasa', main: 'porcionar 180 g', side: 'patatas panadera', sauce: 'salsa de pimienta' },
    { dish: 'Crema de calabaza', main: 'asar calabaza y triturar', side: '', sauce: '' },
    { dish: 'Plato inventado', main: 'x', side: '', sauce: '' }
  ], general: ['Encender horno', ''] }, menu, prev);
  assert.deepEqual(first.rows.map(r => [r.dish, r.parts.map(p => `${p.key}:${p.text}`).join(' | ')]), [
    ['Crema de calabaza', 'main:asar calabaza y triturar'],
    ['Entrecot a la brasa', 'main:porcionar 180 g | side:patatas panadera | sauce:salsa de pimienta'],
    ['Merluza en salsa verde', 'main:']
  ]);
  assert.equal(first.desserts[0].done, true);
  assert.deepEqual(first.extras.map(e => e.text), ['Encender horno']);

  first.rows[1].parts[0].done = true;   // main, same text next time
  first.rows[1].parts[1].done = true;   // side, text will change
  first.extras.push({ id: 'm', text: 'Limpiar cámara', done: false, manual: true });
  const second = P.fromAi({ dishes: [{ dish: 'Entrecot a la brasa', main: 'Porcionar 180 g', side: 'patatas fritas', sauce: '' }] }, menu, first);
  const entrecot = second.rows[1];
  assert.deepEqual(entrecot.parts.map(p => [p.key, p.done]), [['main', true], ['side', false]]);
  assert.equal(second.rows[0].parts[0].text, 'asar calabaza y triturar', 'dishes missing from the AI answer keep their row');
  assert.deepEqual(second.extras.map(e => e.text), ['Limpiar cámara']);
});

test('menu changes keep rows that still apply and add new dishes', () => {
  const list = P.fromAi({ dishes: [{ dish: 'Entrecot a la brasa', main: 'porcionar', side: 'patatas', sauce: '' }] }, menu, P.baseList(menu));
  list.desserts[1].done = true;
  const changed = [{ key: 'segundos', dishes: ['Entrecot a la brasa', 'Pollo asado'] }, { key: 'postres', dishes: ['Tarta de queso'] }];
  const r = P.reconcile(list, changed);
  assert.deepEqual(r.list.rows.map(x => [x.dish, x.parts.length]), [['Entrecot a la brasa', 2], ['Pollo asado', 1]]);
  assert.deepEqual(r.list.desserts, [{ dish: 'Tarta de queso', done: true }]);
  assert.equal(r.added, 1);
  assert.equal(r.removed, 3);
});

test('signature changes when dishes change', () => {
  const a = P.signature([{ key: 'primeros', dishes: ['Sopa'] }]);
  assert.equal(a, P.signature([{ key: 'primeros', dishes: [' sopa '] }]));
  assert.notEqual(a, P.signature([{ key: 'primeros', dishes: ['Sopa', 'Ensalada'] }]));
});
