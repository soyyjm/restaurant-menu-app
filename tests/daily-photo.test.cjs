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

test('kitchen spellings, plurals and short service wording keep the exact library spelling', () => {
  const menu = index([
    dish('Pudin','postre'), dish('Pudín de pistacho','postre'), dish('Helado vainilla','postre'),
    dish('Paella del señorito','segundo'), dish('Paella de mariscos al momento','segundo'),
    dish('Bacalao a la muselina de ajos con patatas panaderas (+4.00€)','segundo'),
    dish('Crema de calabaza con picatostes y cebolla frita'),
    dish('Pollo con patatas fritas y alioli')
  ]);
  for(const [category, es, expected] of [
    ['postre','Pudding','Pudin'], ['postre','Pudín','Pudin'], ['postre','Helado de vainilla','Helado vainilla'],
    ['segundo','Paella de marisco','Paella de mariscos al momento'],
    ['segundo','Bacalao a la muselina de ajo y patatas panadera','Bacalao a la muselina de ajos con patatas panaderas'],
    ['primer','Crema de calabaza c/ crutones y cebolla frita','Crema de calabaza con picatostes y cebolla frita'],
    ['primer','Pollo con allioli y patata frita','Pollo con patatas fritas y alioli']
  ]) {
    const [r]=P.prepare([read(es,category)],menu);
    assert.equal(r.hit?.es,expected);
    assert.equal(r.original.es,es);
    assert.equal(r.ca,'Biblioteca');
  }
  assert.equal(P.prepare([read('Pudding de chocolate','postre')],menu)[0].hit,null);
  assert.equal(P.prepare([read('Paella de verduras','segundo')],menu)[0].hit,null);
  assert.equal(P.prepare([read('Pollo s/ patatas fritas y alioli')],menu)[0].hit,null);
});

test('fixed supplements require matching words, a repeated slot, one rate and confirmation', () => {
  const dessert=dish('Coulant de chocolate (+ 2.00€)','postre');
  const steak=dish('Entrecot de ternera a la parrilla con su guarnición (+5.00€)','segundo');
  const fish=dish('Bacalao con patatas (+4 €)','segundo');
  const day={postre:[dessert],segundo:[steak,fish]};
  const past={'2026-12-10':day,'2026-12-11':day};
  const items=index([dessert,steak,fish],past);
  const input=[read('Entrecot de ternera','segundo'),read('Bacalao con patatas','segundo'),read('Coulant','postre')];
  const rows=P.prepare(input,items);
  assert.deepEqual(rows.map(x=>x.price),['5,00','4,00','2,00']);
  assert.ok(rows.every(P.issue));
  assert.equal(rows[0].label,'Suplemento habitual');
  assert.equal(P.prepare([read('Entrecot de Girona','segundo')],items)[0].hit,null);
  assert.equal(P.prepare([read('Coulant de limón','postre')],items)[0].hit,null);
  assert.equal(P.prepare([input[2],read('Flan','postre')],items)[0].hit,null);
  assert.equal(P.prepare([input[2]],index([dessert]))[0].hit,null);
  const costly=dish('Coulant de chocolate (+4 €)','postre');
  assert.equal(P.prepare([input[2]],index([dessert,costly],past))[0].hit,null);
  const other=dish('Coulant de pistacho (+2 €)','postre');
  assert.equal(P.prepare([input[2]],index([dessert,other],past))[0].hit,null);
});

test('stroke detector distinguishes a long line through letters from a word correction or separator',()=>{
  const width=720,height=300,data=new Uint8ClampedArray(width*height*4).fill(255);
  const pen=(x,y)=>data.fill(20,4*(width*y+x),4*(width*y+x+1));
  for(let x=45;x<410;x++) {
    pen(x,40);
    if(x<170) pen(x,100);
    pen(x,180+Math.round(x/25));
    if(x%6===0) for(let j=-10;j<=10;j++) { pen(x,100+j); pen(x,180+Math.round(x/25)+j); }
  }
  const lines=P.strikeLines({data,width,height});
  assert.equal(lines.length,1);
  assert.ok(Math.abs(lines[0]-625)<12);
});

test('only exclude a likely visual strike in an overfull section, and allow recovery',()=>{
  const mains=Array.from({length:7},(_,i)=>read('Plato '+i,'segundo',{top:320+i*50,bottom:360+i*50}));
  const plain=structuredClone(mains);
  assert.ok(P.checkStrikes(plain,[]).every(x=>!x.crossed));
  assert.ok(P.checkStrikes(plain.slice(0,6),[540]).every(x=>!x.crossed));
  plain[4].mark='correction';
  assert.ok(P.checkStrikes(plain,[540]).every(x=>!x.crossed));
  const rows=P.prepare(P.checkStrikes(mains,[540]),[]);
  assert.deepEqual(rows.filter(x=>!x.selected).map(x=>x.es),['Plato 4']);
  assert.deepEqual(rows.filter(x=>x.special).map(x=>x.es),['Plato 5','Plato 6']);
  rows[4].selected=true;
  assert.ok(P.issue(rows[4]));
});

test('a crossed continuation and a scribble before dessert cannot cancel two extra dishes',()=>{
  const marked=(es,top,category='segundo')=>read(es,category,{top,bottom:top+45,crossed:true,mark:'strike'});
  const data=[marked('Sepia',510),marked('Entrecot de ternera',559),marked('Tiramisú',850,'postre')];
  const rows=P.prepare(P.checkStrikes(data,[533]),[]);
  assert.deepEqual(rows.map(r=>r.selected),[false,true,true]);
  assert.ok(rows[1].original.checkMark && rows[2].original.checkMark);
  assert.ok(P.issue(rows[2]));
  const [sweet]=P.prepare([read('Pudim','postre')],index([dish('Pudin','postre'),dish('Pudín de pistacho','postre')]));
  assert.equal(sweet.es,'Pudin');
});

test('the cut outranks shared sides but a changed side cannot force a match or a price',()=>{
  const beef=dish('Entrecot de ternera a la parrilla con su guarnición (+5.00€)','segundo');
  const distractors=['chimichurri','salsa de alcaparras','vinagreta','salsa de pimienta'].map(
    sauce=>dish('Vacío de ternera con '+sauce+' y verduras salteadas','segundo'));
  const day={segundo:[beef]};
  const entries=index([...distractors,beef],{'2026-12-10':day,'2026-12-11':day});
  const [r]=P.prepare([read('Entrecot de ternera con verduras salteadas','segundo')],entries);
  assert.equal(r.hit,null);
  assert.equal(r.options[0].d.es,'Entrecot de ternera a la parrilla con su guarnición');
  assert.equal(r.price,'');
  assert.ok(P.issue(r));
});
