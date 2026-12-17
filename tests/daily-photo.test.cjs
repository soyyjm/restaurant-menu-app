const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../daily-photo.js');
const read = (es, category='primer', extra={}) => ({
  category, es, ca:'Lectura', en:'Reading', uncertain:false, crossed:false, supplement:null, ...extra
});
const dish = (spanish, category='primer') => ({category, spanish, catalan:'Biblioteca', english:'Library'});
const index = (items=[], history={}) => P.catalogue(items, history, '2026-12-17');

test('handwritten sheet: only uncancelled items count towards the four usual supplement positions', () => {
  const section = (cat, names) => names.map(es=>read(es, cat, {crossed:es==='Sepia'}));
  const rows = P.prepare([
    ...section('primer',['Ensalada','Crema','Pasta','Rollitos','Lacón']),
    ...section('segundo',['Fish and chips','Pavo','Paella','Solomillo','Sepia','Entrecot','Bacalao']),
    ...section('postre',['Tarta de queso','Melón','Helado','Pudín','Tiramisú','Mató','Coulant'])
  ],[]);
  assert.equal(rows.filter(r=>r.selected).length,18);
  assert.deepEqual(rows.filter(P.issue).map(r=>r.es),['Lacón','Entrecot','Bacalao','Coulant']);
  assert.ok(rows.every(r=>!r.price));
  rows.at(-1).selected=false;
  rows[9].selected=true;
  P.positions(rows);
  assert.ok(P.issue(rows.at(-2)));
  assert.ok(P.issue(rows[9]));
  assert.equal(P.issue(rows.at(-1)),'');
});

test('same garnishes in different order reuse the library, including both translations', () => {
  for (const prefix of ['', 'Merluza con ']) {
    const [r]=P.prepare([read(prefix+'alioli y patata frita')],index([dish(prefix+'patata frita y alioli (+2,50 €)')]));
    assert.equal(r.label,'Mismos ingredientes');
    assert.equal(r.price,'2,50');
    assert.equal(P.issue(r),'Revisar');
    r.checked=true;
    assert.equal(P.issue(r),'');
    assert.deepEqual(P.dish(r), {category:'primer',spanish:prefix+'patata frita y alioli (+2,50 €)',catalan:'Biblioteca (+2,50 €)',english:'Library (+2,50 €)'});
  }
});

test('never auto-replace a protein, sauce, negative qualifier or course', () => {
  const entries = index([dish('Pavo con patatas y alioli'),dish('Sin sal y pimienta'),dish('Melón','postre')]);
  for(const s of ['Pollo con patatas y alioli','Pavo con patatas y mayonesa','Pimienta y sin sal','Melón']) {
    assert.equal(P.prepare([read(s)],entries)[0].hit,null);
  }
  assert.equal(P.match(read('pav'),entries,[],1,true).options[0].d.es,'Pavo con patatas y alioli');
});

test('only approved corrections are learned and deleted matches are ignored', () => {
  const entries=index([dish('Entrecot de Girona a la parrilla (+4 €)','segundo')]);
  const raw=read('Entrecot de Girona','segundo');
  const [r]=P.prepare([raw],entries);
  assert.equal(r.hit,null);
  P.choose(r, r.options[0].d, 'Biblioteca');
  assert.deepEqual(P.learn([], [r]),[]);
  r.checked=true;
  const aliases=P.learn([], [r]);
  const [learned]=P.prepare([raw],entries,aliases);
  assert.equal(learned.label,'Aprendido');
  assert.equal(learned.price,'4,00');
  assert.equal(P.prepare([raw],[],aliases)[0].hit,null);
  assert.equal(P.prepare([read('Entrecot de Girona con salsa','segundo')],entries,aliases)[0].hit,null);
  r.selected=false;
  assert.deepEqual(P.learn([], [r]),[]);
});

test('rank recurring last desserts by prior position only, never silently replace an unknown', () => {
  const menu={postre:[dish('Coulant (+2 €)','postre')]};
  const entries=index([],{'2026-12-15':menu,'2026-12-16':menu,'2026-12-17':menu,'2026-12-18':menu});
  const [r]=P.prepare([read('Dulce','postre')],entries);
  assert.equal(r.hit,null);
  assert.equal(r.price,'');
  assert.equal(r.options[0].times,2);
  assert.equal(r.options[0].d.es,'Coulant');
  assert.equal(P.match(r.original,entries,[],2).options.length,0);
});

test('history can supply a missing price but conflicting amounts require review', () => {
  const past={'2026-12-15':{primer:[dish('Lacón (+2 €)')]}};
  const raw=read('Lacon');
  const [r]=P.prepare([raw],index([dish('Lacón')],past));
  assert.equal(r.price,'2,00');
  assert.ok(r.hit.historicalPrice);
  const [current]=P.prepare([raw],index([dish('Lacón (+3 €)')],past));
  assert.equal(current.price,'3,00');
  const [conflict]=P.prepare([raw],index([dish('Lacón (+3 €)'), dish('Lacón (+4 €)')]));
  assert.equal(conflict.price,'');
  assert.ok(conflict.priceConflict);
  const [photo]=P.prepare([{...raw,supplement:4}],index([dish('Lacón (+3 €)')]));
  assert.ok(photo.priceConflict);
  assert.equal(photo.price,'4,00');
  assert.ok(P.issue(photo));
  photo.checked=true;
  assert.equal(P.dish(photo).spanish,'Lacón (+4,00 €)');
  for (const value of ['0','-1','1.554','abc']) { photo.price=value; assert.ok(P.issue(photo)); }
});
