const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../prep-list.js');

test('course titles map to kitchen sections', () => {
  assert.equal(P.courseKey('Para picar al centro', 0, 4), 'picapica');
  assert.equal(P.courseKey('Primer plato', 1, 4), 'primeros');
  assert.equal(P.courseKey('Segundos a elegir', 2, 4), 'segundos');
  assert.equal(P.courseKey('Postres', 3, 4), 'postres');
  assert.equal(P.courseKey('', 0, 3), 'primeros');
  assert.equal(P.courseKey('', 1, 3), 'segundos');
  assert.equal(P.courseKey('Dolç final', 2, 3), 'postres');
});

test('basic list has one line per dish, grouped by section', () => {
  const items = P.baseItems([{ key: 'primeros', dishes: ['Sopa', ' '] }, { key: 'postres', dishes: ['Flan'] }]);
  assert.deepEqual(items.map(i => [i.section, i.dish]), [['primeros', 'Sopa'], ['postres', 'Flan']]);
  assert.ok(items.every(i => !i.done));
});

test('menu changes keep manual tasks, drop removed dishes, add new ones', () => {
  const old = [
    { id: 'a', section: 'primeros', dish: 'Sopa', task: 'Hacer caldo', done: true },
    { id: 'b', section: 'segundos', dish: 'Pollo', task: 'Marinar', done: false },
    { id: 'c', section: 'general', dish: '', task: 'Encender horno', done: false, manual: true }
  ];
  const r = P.reconcile(old, [{ key: 'primeros', dishes: ['sopa'] }, { key: 'segundos', dishes: ['Merluza'] }]);
  assert.deepEqual(r.items.map(i => i.id === 'a' || i.id === 'c' ? i.id : i.dish), ['a', 'c', 'Merluza']);
  assert.equal(r.removed, 1);
  assert.equal(r.added, 1);
});

test('AI result keeps check marks of identical tasks and never loses a dish', () => {
  const courses = [{ key: 'primeros', dishes: ['Sopa'] }, { key: 'segundos', dishes: ['Pollo'] }];
  const prev = [{ id: 'x', section: 'salsas', dish: 'Sopa', task: 'Hacer fondo', done: true }];
  const items = P.fromAi({ sections: [
    { key: 'salsas', items: [{ dish: 'Sopa', task: 'Hacer fondo' }, { dish: 'Sopa', task: '' }] },
    { key: 'inventado', items: [{ dish: '', task: 'Limpiar cámara' }] }
  ] }, courses, prev);
  assert.deepEqual(items.map(i => [i.section, i.dish, i.task, i.done]), [
    ['salsas', 'Sopa', 'Hacer fondo', true],
    ['general', '', 'Limpiar cámara', false],
    ['segundos', 'Pollo', '', false]
  ]);
});

test('signature changes when dishes change', () => {
  const a = P.signature([{ key: 'primeros', dishes: ['Sopa'] }]);
  assert.equal(a, P.signature([{ key: 'primeros', dishes: [' sopa '] }]));
  assert.notEqual(a, P.signature([{ key: 'primeros', dishes: ['Sopa', 'Ensalada'] }]));
});
