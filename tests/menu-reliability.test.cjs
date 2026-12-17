const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync(require('node:path').join(__dirname, '..', 'index.html'), 'utf8');
const inline = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('function saveMenu'));
const startup = 'init();\nmcInitTabs();';
assert(inline.includes(startup));

function harness({ user = true, fail = false, storage, response } = {}) {
  const elements = new Map();
  const el = id => {
    if (!elements.has(id)) elements.set(id, { value: '', textContent: '', innerHTML: '', hidden: false, disabled: false, placeholder: '', classList: { add() {}, remove() {}, toggle() {} }, focus() {} });
    return elements.get(id);
  };
  el('menuDate').value = '2026-09-06';
  el('menuPrice').value = '21.50 €';
  const saved = storage || new Map();
  const writes = [];
  let failing = fail;
  const cloud = { from(table) {
    let op = 'select', payload;
    const q = {
      select() { return q; }, order() { return q; }, limit() { return q; }, maybeSingle() { return q; }, eq(field,value) { (q.filters ||= []).push([field,value]); return q; }, single() { return q; }, gt(field,value) { (q.filters ||= []).push([field,value]);return q; }, gte() { return q; }, lt() { return q; }, abortSignal() { return q; },
      upsert(data) { op = 'upsert'; payload = JSON.parse(JSON.stringify(data)); return q; },
      delete() { op = 'delete'; return q; },
      insert(data) { op='insert';payload=JSON.parse(JSON.stringify(data));return q; },
      update(data) { op='update';payload=JSON.parse(JSON.stringify(data));return q; },
      then(resolve, reject) {
        return (async () => {
          if (op !== 'select') writes.push({ table, op, payload, filters:q.filters });
          if (response) return response({ table, op, payload, filters:q.filters });
          return { error: failing ? { message: 'simulated rejection' } : null, data: op === 'select' ? (['dishes','menu_history'].includes(table) ? [] : null) : null };
        })().then(resolve, reject);
      }
    };
    return q;
  } };
  const context = { DailyPhoto: require('../daily-photo.js'), MenuWorkflows: require('../menu-workflows.js'), Intl, Date, AbortSignal, setTimeout, clearTimeout, console: { warn() {}, error() {} },
    document: { getElementById: el, querySelector: () => null, createElement: () => ({ className: '', textContent: '', remove() {} }) },
    localStorage: { getItem: k => saved.get(k) ?? null, setItem: (k,v) => saved.set(k,v), removeItem: k => saved.delete(k) },
    window: {}, alert: () => {}, confirm: () => true, fetch: async () => { throw Error('offline'); }, cloud };
  vm.createContext(context);
  vm.runInContext(inline.replace(startup, `globalThis.api = {
    applyDailyPhoto, mcDuplicateMenu, mcImportPdf, mcTranslateAll, setTranslateDish: fn => mcTranslateOneDish = fn,
    readHistoryCloud, mergeCloudHistory, moveInMenu, setDate, defaultPriceFor, normalizePrintSettings, parseHolidays, dailyMenuIssues, deleteFromLibrary, restoreLibraryDish, removeFromMenu, lastServedIndex, setPrint: v => printSettings = v, setHistory: v => menuHistory = v, saveLocal, findHistoryDate, searchHistoryMonth, planningDate, openPlanningToday, copyRelativeMenu, reviewDailyBackup, restoreDailyBackup, mcPersistCurrent, mcRestoreDrafts, mcSaveMenu, mcSelectMenuById, mcValidateMenu, mcDishAllergens, mcGetDisplayLangs, mcExportBackup, mcReviewRestore, mcApplyRestore, mcGetLayout, mcLayoutTag, addBatch, translateBatch, prepareBatch, localDate, changeMenuDate, saveMenu, saveLibrary, saveSettings, deleteFromCloud, syncPending, loadAll, stageMenu, unpackMenu, doTranslate, addToMenu, clearMenu, restoreUndo, loadFromHistory, mcTranslateOneDish,
    state: () => ({ todayMenu, menuHistory, menuMetadata, pendingSaves, printSettings, cacheOwner, mcDrafts, mcCurrentMenu, mcCurrentId, mcMenus, batchDraft, library, dishPreferences }),
    setMenu: m => todayMenu = m,
    setBatch: b => batchDraft = b,
    setClosed: (menu, menus=[]) => { mcCurrentMenu=menu; mcCurrentId=menu?.id;mcMenus=menus;
      mcGatherFromEditor=()=>({}); mcRenderLibrary=()=>{}; mcRenderEditor=()=>{}; mcRenderDraftStatus=()=>{};
    },
    setLibrary: m => library = m,
    setTranslate: fn => translateText = fn,
    bumpTranslation: () => translationRevision++,
    bumpAuth: () => authGeneration++,
    setUser: id => currentUser = id ? {id} : null,
    setup: u => { supabase = globalThis.cloud; isCloud = true; currentUser = u ? { id: 'manager-test' } : null; cacheOwner = u ? 'manager-test' : 'local';
      renderAll = () => {}; renderMenuBuilder = () => {}; renderPreview = () => {}; renderLibrary = () => {}; renderBatch=()=>{}; toast = () => {};
      syncUI = (status, message) => { globalThis.status = { status, message }; };
    }
  };`), context);
  context.api.setup(user);
  return { api: context.api, el, saved, writes, context, setFail: value => failing = value };
}
const menu = name => ({ primer: [{ id: 1, spanish: name, catalan: name, category: 'primer' }], segundo: [], postre: [] });
const plain = value => JSON.parse(JSON.stringify(value));

test('Madrid business date crosses midnight independently of UTC and DST', () => {
  const {api} = harness();
  assert.equal(api.localDate(new Date('2026-09-05T23:00:00Z')), '2026-09-06');
  assert.equal(api.localDate(new Date('2026-01-01T23:30:00Z')), '2026-01-02');
});

test('rejected cloud save stays pending, with complete price/date, then retries successfully', async () => {
  const h = harness({fail:true}); h.api.setMenu(menu('Soup'));
  assert.equal(await h.api.saveMenu(), false);
  assert.equal(h.context.status.status, 'error');
  assert.match(h.context.status.message, /pendiente/);
  assert.equal(h.api.state().pendingSaves.menus['2026-09-06']._meta.price, '21.50 €');
  h.setFail(false); assert.equal(await h.api.syncPending(), true);
  assert.equal(Object.keys(h.api.state().pendingSaves.menus).length, 0);
  assert.deepEqual(Object.keys(h.writes.find(x=>x.table==='selected_menu').payload.dishes), ['primer','segundo','postre']);
  assert.equal(h.writes.find(x=>x.table==='settings').payload.print_settings.menu_state_v1.date, '2026-09-06');
});

test('local edits survive reload and stale cloud reads, with pending history on multiple dates', async () => {
  const h = harness({fail:true}); h.api.setMenu(menu('Local A')); await h.api.saveMenu();
  h.el('menuDate').value='2026-09-07'; h.api.setMenu(menu('Local B')); h.el('menuPrice').value='18.00 €'; await h.api.saveMenu();
  const reloaded = harness({storage:h.saved, response: ({table}) => ({error:null,data:table==='selected_menu'?{dishes:menu('Stale cloud')}:table==='menu_history'?[]:table==='dishes'?[]:null})});
  await reloaded.api.loadAll();
  assert.equal(reloaded.api.state().todayMenu.primer[0].spanish,'Local B');
  assert.equal(reloaded.el('menuDate').value,'2026-09-07');
  assert.equal(reloaded.el('menuPrice').value,'18.00 €');
  assert.deepEqual(Object.keys(reloaded.api.state().pendingSaves.menus).sort(),['2026-09-06','2026-09-07']);
});

test('clearing stores an empty history consistently and undo restores exact content and price', async () => {
  const h = harness({user:false}); h.api.setMenu(menu('Original')); await h.api.saveMenu();
  await h.api.clearMenu();
  assert.equal(h.api.state().menuHistory['2026-09-06'].primer.length,0);
  assert.equal(h.api.state().pendingSaves.menus['2026-09-06'].primer.length,0);
  await h.api.restoreUndo();
  assert.equal(h.api.state().todayMenu.primer[0].spanish,'Original');
  assert.equal(h.el('menuPrice').value,'21.50 €');
});

test('history copy keeps target price/date; restore brings back original price/date', async () => {
  const h = harness({user:false}); h.api.setMenu(menu('Sunday')); await h.api.saveMenu();
  h.el('menuDate').value='2026-09-07'; h.el('menuPrice').value='14.50 €'; h.api.setMenu(menu('Monday')); await h.api.saveMenu();
  await h.api.loadFromHistory('2026-09-06');
  assert.equal(h.el('menuDate').value,'2026-09-07'); assert.equal(h.el('menuPrice').value,'14.50 €');
  await h.api.loadFromHistory('2026-09-06',true);
  assert.equal(h.el('menuDate').value,'2026-09-06'); assert.equal(h.el('menuPrice').value,'21.50 €');
});

test('different accounts do not inherit menu drafts, including when cloud is empty', async () => {
  const h=harness({fail:true}); h.api.setMenu(menu('Account A')); await h.api.saveMenu();
  h.api.setUser('manager-b'); await h.api.loadAll();
  assert.equal(h.api.state().todayMenu.primer.length,0);
  assert.equal(Object.keys(h.api.state().pendingSaves.menus).length,0);
  h.api.setUser('manager-test'); await h.api.loadAll();
  assert.equal(h.api.state().todayMenu.primer[0].spanish,'Account A');
});

test('translation cannot insert loading text or overwrite newer user input', async () => {
  const h=harness({user:false}); let finish;
  h.api.setTranslate(()=>new Promise(resolve=>finish=resolve));
  h.el('inputEs').value='Soup'; h.el('inputCategory').value='primer';
  const pending=h.api.doTranslate();
  assert.equal(h.el('inputCa').value,''); assert.equal(h.el('btnAddMenu').disabled,true);
  await h.api.addToMenu(); assert.equal(h.api.state().todayMenu.primer.length,0);
  h.el('inputEs').value='Fish'; h.api.bumpTranslation();
  finish({catalan:'Sopa',correctedSpanish:'Soup',provider:'gemini'});
  assert.equal(await pending,false); assert.equal(h.el('inputEs').value,'Fish');
  assert.equal(h.el('inputCa').value,''); assert.equal(h.el('btnAddMenu').disabled,false);
});

test('closed-menu translation failure rejects instead of treating original as translated',async()=>{
  const h=harness(); await assert.rejects(h.api.mcTranslateOneDish('Pollo al horno','en'));
});

test('failed local storage never claims a local save',async()=>{
  const h=harness({user:false}); h.api.setMenu(menu('Soup'));
  h.context.localStorage.setItem=()=>{throw Error('quota');};
  assert.equal(await h.api.saveMenu(),false);
  assert.match(h.context.status.message,/No se pudo guardar/);
});

test('a second edit arriving during a cloud write is retained and synchronized last',async()=>{
  let release, first=true;
  const h=harness({response:async({op})=>{if(op==='upsert'&&first){first=false;await new Promise(r=>release=r);}return {error:null};}});
  h.api.setMenu(menu('First')); const saving=h.api.saveMenu();
  await new Promise(r=>setImmediate(r));
  h.api.setMenu(menu('Second')); const next=h.api.saveMenu(); release(); await Promise.all([saving,next]);
  const last=h.writes.filter(w=>w.table==='selected_menu').at(-1);
  assert.equal(last.payload.dishes.primer[0].spanish,'Second');
  assert.equal(Object.keys(h.api.state().pendingSaves.menus).length,0);
});

test('new-device load restores cloud date, price and historical price without changing dish JSON shape',async()=>{
  const h=harness({response:({table})=>({error:null,data:table==='selected_menu'?{dishes:menu('Cloud menu')}:table==='settings'?{print_settings:{mainEs:19,menu_state_v1:{date:'2026-09-07',price:'19.00 €',history:{'2026-09-07':{date:'2026-09-07',price:'19.00 €'}}}}}:table==='menu_history'?[{date:'2026-09-07',dishes:menu('Cloud menu')}]:[]})});
  await h.api.loadAll();
  assert.equal(h.el('menuDate').value,'2026-09-07');
  assert.equal(h.el('menuPrice').value,'19.00 €');
  assert.equal(h.api.state().menuMetadata['2026-09-07'].price,'19.00 €');
  assert.equal(h.api.state().printSettings.mainEs,19);
  assert.deepEqual(Object.keys(h.api.state().todayMenu),['primer','segundo','postre']);
});

test('a partial multi-table failure never clears the pending record',async()=>{
  let rejectSettings=true;
  const h=harness({response:({table,op})=>({error:rejectSettings&&table==='settings'&&op==='upsert'?{message:'settings rejected'}:null})});
  h.api.setMenu(menu('Soup')); assert.equal(await h.api.saveMenu(),false);
  assert.equal(Object.keys(h.api.state().pendingSaves.menus).length,1);
  rejectSettings=false; assert.equal(await h.api.syncPending(),true);
  assert.equal(h.context.status.status,'ok');
});

test('library deletion is retained on rejection and retried after reload',async()=>{
  const h=harness({fail:true}); assert.equal(await h.api.deleteFromCloud(123),false);
  const reloaded=harness({storage:h.saved}); await reloaded.api.loadAll();
  assert.deepEqual(plain(reloaded.api.state().pendingSaves.deletes),[123]);
  await reloaded.api.syncPending(); assert.equal(reloaded.writes.filter(w=>w.op==='delete').length,1);
  assert.equal(reloaded.api.state().pendingSaves.deletes.length,0);
});

test('price input is durable before blur or any cloud write',async()=>{
  const h=harness({user:false}); h.api.setMenu(menu('Soup')); h.el('menuPrice').value='22.50 €'; h.api.stageMenu();
  const reloaded=harness({user:false,storage:h.saved});await reloaded.api.loadAll();
  assert.equal(reloaded.el('menuPrice').value,'22.50 €');
  assert.equal(reloaded.api.state().pendingSaves.menus['2026-09-06']._meta.price,'22.50 €');
  assert.equal(h.writes.length,0);
});

test('session changes stop remaining writes and preserve the old account pending copy',async()=>{
  let release;
  const h=harness({response:async()=>{await new Promise(r=>release=r);return {error:null};}});
  h.api.setMenu(menu('Private draft')); const saving=h.api.saveMenu(); await new Promise(r=>setImmediate(r));
  h.api.bumpAuth(); release(); assert.equal(await saving,false);
  assert.equal(h.writes.length,1); assert.equal(Object.keys(h.api.state().pendingSaves.menus).length,1);
});

test('switching date opens that date menu instead of overwriting it with the current menu',async()=>{
  const h=harness({user:false}); h.api.setMenu(menu('Sunday')); await h.api.saveMenu();
  h.el('menuDate').value='2026-09-07'; await h.api.changeMenuDate();
  assert.equal(h.api.state().todayMenu.primer.length,0);
  h.api.setMenu(menu('Monday')); h.el('menuPrice').value='17.50 €'; await h.api.saveMenu();
  h.el('menuDate').value='2026-09-06'; await h.api.changeMenuDate();
  assert.equal(h.api.state().todayMenu.primer[0].spanish,'Sunday');
  assert.equal(h.el('menuPrice').value,'21.50 €');
  assert.equal(h.api.state().menuHistory['2026-09-07'].primer[0].spanish,'Monday');
  await h.api.restoreUndo();
  assert.equal(h.el('menuDate').value,'2026-09-07');
  assert.equal(h.api.state().todayMenu.primer[0].spanish,'Monday');
});
const closedMenu=()=>({id:'closed-1',name:'Menu prueba',language:'es',version:1,type:'otro',price:25,drinks:'Agua',updated_at:'2026-09-06T10:00:00Z',sections:[{id:'sec',title:'Entrantes',dishes:[{id:'dish',name:'Sopa'}]}]});
test('duplicating a legacy version creates a separate menu and keeps its existing translations and allergens', async () => {
 const h = harness({response: ({payload}) => ({error: null, data: payload[0]})});
 const root = closedMenu();
 const source = {...closedMenu(), id: 'closed-v2', parent_id: root.id, version: 2, tags: ['status:listo']};
 const ca = {...plain(source), id: 'closed-v2-ca', language: 'ca'};
 Object.assign(ca.sections[0].dishes[0], {name: 'Sopa catalana', allergens: ['gluten']});
 h.api.setClosed(plain(source), [root, source, ca]);
 h.api.mcDuplicateMenu();
 const draft = h.api.state().mcCurrentMenu;
 assert.notEqual(draft.id, source.id);
 assert.equal(draft.parent_id, null);
 assert.equal(draft.version, 1);
 assert.equal(draft.name, 'Menu prueba (copia)');
 assert.deepEqual(plain(draft.tags), ['status:borrador']);
 assert.equal(draft.sections[0].dishes[0].translations.ca.name.text, 'Sopa catalana');
 assert.deepEqual(plain(draft.sections[0].dishes[0].allergens), ['gluten']);
 draft.sections[0].dishes[0].name = 'Crema';
 await h.api.mcSaveMenu();
 assert.deepEqual(h.writes.map(w => [w.op, w.payload[0].id]), [['insert', draft.id]]);
 assert.equal(h.api.state().mcMenus.find(m => m.id === source.id).sections[0].dishes[0].name, 'Sopa');
});

test('a translated copy is a new draft even when the source has a translation in its legacy family', async () => {
 const h = harness(), source = {...closedMenu(), version: 3};
 const ca = {...closedMenu(), id: 'old-ca', parent_id: source.id, language: 'ca', version: 3};
 h.api.setTranslateDish(async text => `CA: ${text}`);
 h.api.setClosed(plain(source), [source, ca]);
 await h.api.mcTranslateAll('ca');
 const {mcCurrentMenu: draft, mcDrafts} = h.api.state();
 assert.equal(draft.language, 'ca');
 assert.equal(draft.parent_id, null);
 assert.equal(draft.version, 1);
 assert.equal(mcDrafts[draft.id].name, 'CA: Menu prueba');
 assert.equal(h.writes.length, 0);
});

test('importing a same-name PDF twice creates two independent drafts and keeps the open edits', async () => {
 const h = harness(), source = closedMenu();
 const file = new File(['%PDF-1.7\n'], 'Menu prueba.pdf', {type: 'application/pdf'});
 h.context.cloud.auth = {getSession: async () => ({data: {session: {access_token: 'synthetic-test-token'}}})};
 h.context.fetch = async (url, req) => {
  assert.equal(url, '/api/gemini');
  assert.equal(req.headers['Content-Type'], 'application/pdf');
  assert.equal(req.body, file);
  return new Response(JSON.stringify({menu: {name: source.name, price: 29, sections: [{title: 'Principal', mode: 'choose_one', dishes: [{name: 'Arroz', supplement: 3}]}]}}));
 };
 h.api.setClosed({...plain(source), notes: 'Unsaved edit'}, [source]);
 await h.api.mcImportPdf(file);
 const first = h.api.state().mcCurrentId;
 await h.api.mcImportPdf(file);
 const second = h.api.state().mcCurrentId;
 assert.equal(new Set([source.id, first, second]).size, 3);
 assert.equal(h.writes.length, 0);
 const reloaded = harness({storage: h.saved});
 reloaded.api.mcRestoreDrafts();
 const {mcCurrentMenu: draft, mcDrafts} = reloaded.api.state();
 assert.equal(mcDrafts[source.id].notes, 'Unsaved edit');
 assert.equal(mcDrafts[first].parent_id, null);
 assert.deepEqual([draft.parent_id, draft.version, draft.price, draft.price_label], [null, 1, 29, '']);
 assert.equal(draft.sections[0].dishes[0].supplement, 3);
});
test('closed drafts survive reload with all metadata and original cloud timestamp',()=>{
 const h=harness(),original=closedMenu(),draft={...plain(original),name:'Modified',notes:'New notes',price:30};
 h.api.setClosed(draft,[original]);assert.equal(h.api.mcPersistCurrent(),true);
 const reloaded=harness({storage:h.saved});reloaded.api.mcRestoreDrafts();
 assert.equal(reloaded.api.state().mcCurrentMenu.name,'Modified');
 assert.equal(reloaded.api.state().mcCurrentMenu.price,30);
 assert.equal(reloaded.api.state().mcCurrentMenu._baseUpdatedAt,original.updated_at);
});
test('switching closed menus preserves each unsaved draft separately',()=>{
 const h=harness(),a=closedMenu(),b={...closedMenu(),id:'closed-2',name:'Second'};
 h.api.setClosed({...plain(a),name:'Unsaved A'},[a,b]);h.api.mcSelectMenuById(b.id);
 h.api.state().mcCurrentMenu.name='Unsaved B';h.api.mcSelectMenuById(a.id);
 assert.equal(h.api.state().mcCurrentMenu.name,'Unsaved A');
 assert.equal(h.api.state().mcDrafts[b.id].name,'Unsaved B');
});
test('failed closed save preserves draft and sends optimistic timestamp filter',async()=>{
 const h=harness({fail:true}),m=closedMenu();h.api.setClosed({...plain(m),name:'Changed'},[m]);
 await h.api.mcSaveMenu();assert.equal(h.api.state().mcDrafts[m.id].name,'Changed');
 assert(h.writes[0].filters.some(([field,value])=>field==='updated_at'&&value===m.updated_at));
 assert.equal(h.writes[0].payload._baseUpdatedAt,undefined);
});
test('successful closed save preserves edits arriving while request is pending',async()=>{
 let finish;const h=harness({response:({payload})=>new Promise(resolve=>finish=()=>resolve({error:null,data:{...payload,updated_at:'new-timestamp'}}))});
 const m=closedMenu();h.api.setClosed({...plain(m),name:'First edit'},[m]);const saving=h.api.mcSaveMenu();await new Promise(r=>setImmediate(r));
 h.api.state().mcCurrentMenu.name='Later edit';finish();await saving;
 assert.equal(h.api.state().mcDrafts[m.id].name,'Later edit');assert.equal(h.api.state().mcDrafts[m.id]._baseUpdatedAt,'new-timestamp');
 assert.equal(h.api.state().mcMenus[0].name,'First edit');
});
test('batch commit skips duplicates, saves requested library entries and retains unchecked rows',async()=>{
 const h=harness({user:false});h.api.setMenu(menu('Sopa'));
 h.api.setBatch({text:'',category:'primer',rows:[{spanish:'Sopa',catalan:'Sopa CA',category:'primer',selected:true},{spanish:'Pollo',catalan:'Pollastre',category:'primer',selected:true},{spanish:'Other',catalan:'',category:'primer',selected:false}]});
 h.el('batchSaveLibrary').checked=true;await h.api.addBatch();
 assert.equal(h.api.state().todayMenu.primer.length,2);assert.equal(h.api.state().library.length,2);
 assert.equal(h.api.state().batchDraft.rows.length,1);assert.equal(h.api.state().batchDraft.rows[0].spanish,'Other');
});
test('batch refuses partially untranslated selected rows without modifying menu',async()=>{
 const h=harness({user:false});h.api.setBatch({text:'',category:'primer',rows:[{spanish:'Soup',catalan:'',category:'primer',selected:true}]});
 await h.api.addBatch();assert.equal(h.api.state().todayMenu.primer.length,0);assert.equal(h.api.state().batchDraft.rows.length,1);
});
test('uncertain closed save is confirmed by identical server content without overwriting a conflict',async()=>{
 const m=closedMenu(),draft={...plain(m),name:'Confirmed edit'};
 const h=harness({response:({op})=>op==='update'?{error:{message:'response lost'},data:null}:{error:null,data:{...draft,updated_at:'server-timestamp'}}});
 h.api.setClosed(draft,[m]);await h.api.mcSaveMenu();
 assert.equal(h.api.state().mcDrafts[m.id],undefined);assert.equal(h.api.state().mcMenus[0].name,'Confirmed edit');
 assert.equal(h.writes.length,1);
});
const importFile = () => ({size:500,text:async()=>JSON.stringify({format:'menu-daily-backup',version:1,library:[{spanish:'Imported',catalan:'Importat',category:'primer'}],favorites:[],menus:[{date:'2026-09-01',price:'19.50 €',dishes:menu('Historical')} ]})});
test('confirmed import retains active menu, persists history and stays retryable on cloud rejection',async()=>{
 const h=harness();h.api.setMenu(menu('Open draft'));
 await h.api.reviewDailyBackup(importFile());assert.equal(h.el('restoreDailyBackup').hidden,false);
 h.setFail(true);h.api.restoreDailyBackup();await h.api.syncPending();
 assert.equal(h.api.state().todayMenu.primer[0].spanish,'Open draft');
 assert.equal(h.api.state().menuHistory['2026-09-01'].primer[0].spanish,'Historical');
 assert.equal(h.api.state().pendingSaves.menus['2026-09-01']._meta.price,'19.50 €');
 assert.ok(h.saved.get('menu_v3_manager-test_snapshot'));
});
test('import storage failure rolls back all changes and makes no cloud writes',async()=>{
 const h=harness();h.api.setMenu(menu('Open'));
 await h.api.reviewDailyBackup(importFile());
 h.context.localStorage.setItem=()=>{throw Error('quota');};
 const before=plain(h.api.state());h.api.restoreDailyBackup();
 assert.deepEqual(plain(h.api.state()),before);assert.equal(h.writes.length,0);
 assert.match(h.el('dailyBackupSummary').textContent,/no se ha aplicado/);
});
test('import reviewed under another auth generation cannot be applied',async()=>{
 const h=harness();await h.api.reviewDailyBackup(importFile());h.api.bumpAuth();h.api.restoreDailyBackup();
 assert.equal(h.api.state().library.length,0);assert.equal(h.writes.length,0);
});
test('late file reads cannot replace the latest import review',async()=>{
 const h=harness();let finish;const older=h.api.reviewDailyBackup({size:1,text:()=>new Promise(r=>finish=r)});
 await h.api.reviewDailyBackup({size:1,text:async()=>'{invalid'});
 finish(await importFile().text());await older;
 assert.equal(h.el('restoreDailyBackup').hidden,true);h.api.restoreDailyBackup();assert.equal(h.writes.length,0);
});

for (const [target,source,days] of [['2026-01-01','2025-12-31',1],['2026-03-30','2026-03-23',7],['2026-10-26','2026-10-25',1]]) {
 test(`relative copy ${days} days from ${target} keeps target price and supports undo`,async()=>{
  const h=harness({user:false});h.el('menuDate').value=source;h.api.setMenu(menu('Source'));await h.api.saveMenu();
  h.el('menuDate').value=target;h.el('menuPrice').value='30.00 €';h.api.setMenu(menu('Target'));
  await h.api.copyRelativeMenu(days);
  assert.equal(h.api.state().todayMenu.primer[0].spanish,'Source');
  assert.equal(h.el('menuDate').value,target);assert.equal(h.el('menuPrice').value,'30.00 €');
  assert.equal(h.api.state().menuHistory[source].primer[0].spanish,'Source');
  await h.api.restoreUndo();assert.equal(h.api.state().todayMenu.primer[0].spanish,'Target');
 });
}
test('relative copy missing history or cancelled replacement preserves current menu',async()=>{
 const h=harness({user:false});h.api.setMenu(menu('Keep'));await h.api.copyRelativeMenu(1);
 assert.equal(h.api.state().todayMenu.primer[0].spanish,'Keep');assert.equal(h.writes.length,0);
 h.el('menuDate').value='2026-09-05';h.api.setMenu(menu('Source'));await h.api.saveMenu();
 h.el('menuDate').value='2026-09-06';h.api.setMenu(menu('Keep'));h.context.confirm=()=>false;
 await h.api.copyRelativeMenu(1);assert.equal(h.api.state().todayMenu.primer[0].spanish,'Keep');
});

test('planning opens today after loading without losing future drafts or prices',async()=>{
 const h=harness({user:false}),today=h.api.localDate(),future=h.api.planningDate(3);
 h.el('menuDate').value=today;h.api.setMenu(menu('Prepared for today'));h.el('menuPrice').value='18.00 €';await h.api.saveMenu();
 h.el('menuDate').value=future;h.api.setMenu(menu('Future'));h.el('menuPrice').value='25.00 €';await h.api.saveMenu();
 await h.api.loadAll();h.api.openPlanningToday();
 assert.equal(h.el('menuDate').value,today);assert.equal(h.api.state().todayMenu.primer[0].spanish,'Prepared for today');
 assert.equal(h.el('menuPrice').value,'18.00 €');assert.equal(h.api.state().menuHistory[future].primer[0].spanish,'Future');
 assert.equal(h.api.state().menuMetadata[future].price,'25.00 €');assert.equal(h.writes.length,0);
});
test('planning date arithmetic crosses year and daylight-saving boundaries',()=>{
 const h=harness();assert.equal(h.api.planningDate(2,'2026-12-31'),'2027-01-02');
 assert.equal(h.api.planningDate(1,'2026-03-28'),'2026-03-29');
});
test('date switch saves current unsaved content before opening a future date',async()=>{
 const h=harness({user:false});h.el('menuDate').value='2026-09-06';h.api.setMenu(menu('Initial'));await h.api.saveMenu();
 h.api.setMenu(menu('Latest draft'));h.el('menuDate').value='2026-09-10';await h.api.changeMenuDate();
 assert.equal(h.api.state().menuHistory['2026-09-06'].primer[0].spanish,'Latest draft');
 assert.equal(h.api.state().todayMenu.primer.length,0);
});
test('date switch stays on source when saving the draft fails',async()=>{
 const h=harness({user:false});h.api.setMenu(menu('Keep'));await h.api.saveMenu();
 h.context.localStorage.setItem=()=>{throw Error('quota');};
 h.el('menuDate').value='2026-09-10';await h.api.changeMenuDate();
 assert.equal(h.el('menuDate').value,'2026-09-06');assert.equal(h.api.state().todayMenu.primer[0].spanish,'Keep');
});

test('history cloud reader fetches every page and uses a date cursor',async()=>{
 let calls=0;
 const h=harness({response:({filters})=>{
  calls++;if(calls===1)return {error:null,data:Array.from({length:500},(_,i)=>({date:String(i).padStart(4,'0'),dishes:menu('Old')}))};
  assert.deepEqual(filters,[['date','0499']]);return {error:null,data:[{date:'2026-09-01',dishes:menu('Last')}]};
 }});
 const rows=await h.api.readHistoryCloud({all:true});assert.equal(rows.length,501);assert.equal(calls,2);
});
test('cloud history export read rejects partial results when a later page fails',async()=>{
 let calls=0;const h=harness({response:()=>++calls===1?{data:Array.from({length:500},(_,i)=>({date:String(i).padStart(4,'0')})),error:null}:{data:null,error:{message:'offline'}}});
 await assert.rejects(h.api.readHistoryCloud({all:true}));
});
test('local history cache caps confirmed rows while preserving pending old drafts',async()=>{
 const h=harness({user:false});h.el('menuDate').value='2020-01-01';h.api.setMenu(menu('Pending'));await h.api.saveMenu();
 const rows=Array.from({length:120},(_,i)=>({date:new Date(Date.UTC(2025,0,i+1)).toISOString().slice(0,10),dishes:menu('Cloud')}));
 h.api.mergeCloudHistory(rows);h.api.saveLocal();
 const stored=JSON.parse(h.saved.get('menu_v3_local_snapshot'));
 assert.equal(Object.keys(stored.history).length,91);assert.equal(stored.history['2020-01-01'].primer[0].spanish,'Pending');
 assert.equal(Object.keys(h.api.state().menuHistory).length,121);
});
test('looking up an unloaded date retrieves its existing cloud menu',async()=>{
 const h=harness({response:()=>({error:null,data:[{date:'2020-01-01',dishes:menu('Older cloud menu')}]})});
 assert.equal(await h.api.findHistoryDate('2020-01-01'),true);
 assert.equal(h.api.state().menuHistory['2020-01-01'].primer[0].spanish,'Older cloud menu');
});
test('closed save is not blocked by warnings, only by errors',async()=>{
 const h=harness(),m={...closedMenu(),price:null,drinks:''};h.context.confirm=()=>false;
 h.api.setClosed({...plain(m),name:'Sin precio'},[m]);await h.api.mcSaveMenu();
 assert.equal(h.writes.filter(w=>w.table==='menus_cerrados').length,1);
 const empty={...closedMenu(),id:'closed-3',name:''};h.api.setClosed(plain(empty),[]);await h.api.mcSaveMenu();
 assert.equal(h.writes.filter(w=>w.table==='menus_cerrados').length,1);
});
test('closed menu prints its own language first and only checks dish translations',()=>{
 const h=harness(),m={...closedMenu(),tags:['langs:ca-es']};
 assert.deepEqual(plain(h.api.mcGetDisplayLangs(m)),['es','ca']);
 const v=h.api.mcValidateMenu(m);assert.deepEqual(plain(v.missing),['Català: Sopa']);
 m.sections[0].dishes[0].translations={ca:{name:{text:'Sopa CA',source:'Sopa'}}};
 assert.equal(h.api.mcValidateMenu(m).missing.length,0);
});
function captureDownloads(h){
 const files=[];let pending;
 h.context.Blob=class{constructor(parts){this.text=parts.join('');}};
 h.context.URL={createObjectURL:b=>{pending=b;return 'blob:test';},revokeObjectURL(){}};
 h.context.document.body={appendChild(){}};
 h.context.document.createElement=()=>({click(){files.push({name:this.download,data:JSON.parse(pending.text)});},remove(){}});
 return files;
}
test('closed backup exports every cloud menu plus unsaved drafts',async()=>{
 const row={...closedMenu(),owner_id:'manager-test'};
 const h=harness({response:({table,op})=>({error:null,data:table==='menus_cerrados'&&op==='select'?[row]:null})});
 const files=captureDownloads(h);
 h.api.setClosed({...plain(closedMenu()),id:'draft-1',name:'Nuevo',_isNew:true},[]);h.api.mcPersistCurrent();
 await h.api.mcExportBackup();
 assert.equal(files.length,1);assert.match(files[0].name,/^menus-cerrados-\d{4}-\d{2}-\d{2}\.json$/);
 assert.equal(files[0].data.source,'cloud');assert.equal(files[0].data.menus[0].owner_id,undefined);
 assert.equal(files[0].data.drafts[0].name,'Nuevo');
});
test('closed backup never downloads a partial copy when the cloud read fails',async()=>{
 const h=harness({fail:true}),files=captureDownloads(h);
 await h.api.mcExportBackup();
 assert.equal(files.length,0);assert.equal(h.el('mc-export-btn').disabled,false);
});
const RU=n=>`${String(n).padStart(8,'0')}-0000-4000-8000-000000000000`;
const rmenu=(id,extra={})=>({...closedMenu(),id,...extra});
const restoreFile=obj=>({size:100,text:async()=>JSON.stringify(obj)});
function restoreCloud(initial,{rejectInsert=false,loseResponse=false}={}){
 const rows=[...initial];
 return {rows,response:({table,op,payload})=>{
  if(table!=='menus_cerrados')return {error:null,data:null};
  if(op==='select')return {error:null,data:[...rows]};
  if(op==='insert'){if(rejectInsert)return {error:{message:'rejected'},data:null};rows.push(...payload);return loseResponse?{error:{message:'timeout'},data:null}:{error:null,data:payload};}
  return {error:null,data:null};
 }};
}
test('closed restore inserts missing menus once and recovers drafts over their backed-up base',async()=>{
 const cloud=restoreCloud([rmenu(RU(2),{name:'Cloud'})]);
 const h=harness({response:cloud.response});h.api.setClosed(null,[]);
 const backup={format:'menus-cerrados-backup',version:1,source:'cloud',menus:[rmenu(RU(1)),rmenu(RU(2),{name:'Old'})],drafts:[rmenu(RU(1),{name:'Unsaved'}),rmenu(RU(3),{name:'Brand new'})]};
 await h.api.mcReviewRestore(restoreFile(backup));await h.api.mcApplyRestore();
 const inserts=h.writes.filter(w=>w.op==='insert');
 assert.equal(inserts.length,1);assert.deepEqual(inserts[0].payload.map(m=>m.id),[RU(1)]);
 const s=h.api.state();assert.equal(s.mcMenus.find(m=>m.id===RU(2)).name,'Cloud');
 assert.equal(s.mcDrafts[RU(1)].name,'Unsaved');assert.equal(s.mcDrafts[RU(1)]._baseUpdatedAt,closedMenu().updated_at);
 assert.equal(s.mcDrafts[RU(3)]._isNew,true);
 await h.api.mcReviewRestore(restoreFile(backup));await h.api.mcApplyRestore();
 assert.equal(h.writes.filter(w=>w.op==='insert').length,1);
});
test('closed restore accepts a lost insert response only when every row reached the cloud',async()=>{
 const cloud=restoreCloud([],{loseResponse:true});const h=harness({response:cloud.response});h.api.setClosed(null,[]);
 const backup={format:'menus-cerrados-backup',version:1,menus:[rmenu(RU(1))],drafts:[rmenu(RU(1),{name:'Draft'})]};
 await h.api.mcReviewRestore(restoreFile(backup));await h.api.mcApplyRestore();
 assert.equal(h.api.state().mcMenus.length,1);assert.equal(h.api.state().mcDrafts[RU(1)].name,'Draft');
});
test('rejected closed restore changes nothing locally',async()=>{
 const cloud=restoreCloud([],{rejectInsert:true});const h=harness({response:cloud.response});h.api.setClosed(null,[]);
 const backup={format:'menus-cerrados-backup',version:1,menus:[rmenu(RU(1))],drafts:[rmenu(RU(1),{name:'Draft'})]};
 await h.api.mcReviewRestore(restoreFile(backup));await h.api.mcApplyRestore();
 assert.equal(h.api.state().mcMenus.length,0);assert.deepEqual(plain(h.api.state().mcDrafts),{});
});
test('layout tweaks store only non-default values and ignore unknown ones',()=>{
 const h=harness();
 assert.equal(h.api.mcLayoutTag({size:'md',spacing:'auto',align:'template',accent:'template',header:'',footer:'',showType:true,showPrice:true}),'');
 const tag=h.api.mcLayoutTag({size:'lg',accent:'vino',footer:' Reservas 93 000 00 00 ',showPrice:false,align:'diagonal'});
 assert.deepEqual(JSON.parse(tag),{size:'lg',accent:'vino',footer:'Reservas 93 000 00 00',showPrice:false});
 const layout=h.api.mcGetLayout({tags:['status:listo','layout:'+tag]});
 assert.equal(layout.size,'lg');assert.equal(layout.align,'template');assert.equal(layout.showType,true);
 assert.equal(h.api.mcGetLayout({tags:['layout:{broken']}).size,'md');
});

test('price rules: weekday, weekend and configurable holidays incl. 2027; saved price is flagged as custom', () => {
  const h = harness({user:false});
  assert.equal(h.api.defaultPriceFor('2026-09-28').price, '14.50 €');
  assert.equal(h.api.defaultPriceFor('2026-09-27').price, '20.00 €');
  assert.equal(h.api.defaultPriceFor('2027-01-06').label, '🎉 Festivo');
  h.api.setPrint(h.api.normalizePrintSettings({ priceWeekday: '15.00 €', holidays: '2027-02-01\nbad-date, 2027-02-01' }));
  assert.deepEqual(plain(h.api.state().printSettings.holidays), ['2027-02-01']);
  assert.equal(h.api.defaultPriceFor('2027-02-01').price, '20.00 €');
  h.el('menuDate').value = '2027-02-02'; h.api.setDate();
  assert.equal(h.el('menuPrice').value, '15.00 €'); assert.equal(h.el('resetPrice').hidden, true);
  h.el('menuPrice').value = '16,00 €'; h.api.setDate(); // setDate re-applies the rule price
  assert.equal(h.el('menuPrice').value, '15.00 €');
});

test('old print settings stay readable and new text settings fall back to defaults when empty', () => {
  const {api} = harness({user:false});
  const s = api.normalizePrintSettings({ mainEs: 19, restaurantName: '  ', hours: '12:30 – 15:30', dishScale: 'x', caScale: 500 });
  assert.equal(s.mainEs, 19); assert.equal(s.restaurantName, 'Restaurante Sol'); assert.equal(s.hours, '12:30 – 15:30');
  assert.equal(s.dishScale, 100); assert.equal(s.caScale, 140);
  assert.ok(s.holidays.includes('2027-12-25'));
});

test('add to menu can also save to the library in one step without duplicates', async () => {
  const h = harness({user:false});
  h.el('inputEs').value = 'Sopa'; h.el('inputCa').value = 'Sopa'; h.el('inputCategory').value = 'primer'; h.el('inputSaveLibrary').checked = true;
  await h.api.addToMenu();
  assert.equal(h.api.state().todayMenu.primer.length, 1); assert.equal(h.api.state().library.length, 1);
  h.el('inputEs').value = 'Sopa'; h.el('inputCa').value = 'Sopa';
  await h.api.addToMenu();
  assert.equal(h.api.state().todayMenu.primer.length, 1); assert.equal(h.api.state().library.length, 1);
  h.el('inputSaveLibrary').checked = false; h.el('inputEs').value = 'Crema'; h.el('inputCa').value = 'Crema';
  await h.api.addToMenu();
  assert.equal(h.api.state().todayMenu.primer.length, 2); assert.equal(h.api.state().library.length, 1);
});

test('library delete can be undone at the same position and cancels the pending delete', async () => {
  const h = harness({fail:true});
  const dishes = [1,2,3].map(id => ({ id, spanish: 'D'+id, catalan: 'D'+id, category: 'primer' }));
  h.api.setLibrary(plain(dishes));
  await h.api.deleteFromLibrary(2);
  assert.deepEqual(h.api.state().library.map(d => d.id), [1,3]);
  assert.deepEqual(plain(h.api.state().pendingSaves.deletes), [2]);
  await h.api.restoreLibraryDish(dishes[1], 1);
  assert.deepEqual(h.api.state().library.map(d => d.id), [1,2,3]);
  assert.deepEqual(plain(h.api.state().pendingSaves.deletes), []);
  assert.equal(h.api.state().pendingSaves.library, true);
});

test('pre-print checks list empty sections, missing Catalan, missing price, past dates and missing holidays', () => {
  const h = harness({user:false});
  h.api.setMenu({ primer: [], segundo: [], postre: [] });
  assert.deepEqual(plain(h.api.dailyMenuIssues()), ['El menú está vacío.']);
  h.el('menuDate').value = '2099-03-02'; h.el('menuPrice').value = '';
  h.api.setMenu({ primer: [{ id: 1, spanish: 'Sopa', catalan: '', category: 'primer' }], segundo: [], postre: [] });
  const issues = h.api.dailyMenuIssues().join(' | ');
  assert.match(issues, /Falta el segundo plato/); assert.match(issues, /Faltan los postres/);
  assert.match(issues, /Sin traducción al catalán: Sopa/); assert.match(issues, /Falta el precio/);
  assert.match(issues, /No hay festivos configurados para 2099/);
  h.el('menuDate').value = '2020-01-02'; h.el('menuPrice').value = '14.50 €';
  assert.match(h.api.dailyMenuIssues().join(' | '), /ya ha pasado/);
});

test('last served index only looks at dates before the menu date', () => {
  const h = harness({user:false});
  h.api.setHistory({ '2026-09-01': menu('Paella'), '2026-09-04': menu('paella'), '2026-09-10': menu('Paella') });
  const idx = h.api.lastServedIndex('2026-09-06');
  assert.equal(idx.get('paella'), '2026-09-04');
});

test('print style defaults to the plain layout and only accepts known styles', () => {
  const {api} = harness({user:false});
  assert.equal(api.normalizePrintSettings({}).pdfStyle, 'simple');
  assert.equal(api.normalizePrintSettings({ pdfStyle: 'bw' }).pdfStyle, 'bw');
  assert.equal(api.normalizePrintSettings({ pdfStyle: 'fancy' }).pdfStyle, 'simple');
});

test('saving the library does not upload a dish another device already saved', async () => {
  const cloudDish = { id: 500, spanish: 'Sopa de verduras', catalan: 'Sopa de verdures', category: 'primer' };
  const h = harness({ response: ({ table, op }) => ({ error: null, data: table === 'dishes' && op === 'select' ? [cloudDish] : table === 'menu_history' ? [] : null }) });
  h.api.setLibrary([]);
  h.el('inputEs').value = 'Sopa de verduras'; h.el('inputCa').value = 'Sopa de verdures'; h.el('inputCategory').value = 'primer'; h.el('inputSaveLibrary').checked = true;
  await h.api.addToMenu();
  const upload = h.writes.filter(w => w.table === 'dishes' && w.op === 'upsert').pop();
  assert.deepEqual(upload.payload.map(d => d.id), [500]);
  assert.deepEqual(h.api.state().library.map(d => d.id), [500]);
  assert.equal(h.api.state().todayMenu.primer.length, 1);
});

test('dessert size is relative to dishes, defaults to 90% and is clamped', () => {
  const {api} = harness({user:false});
  assert.equal(api.normalizePrintSettings({}).postreScale, 90);
  assert.equal(api.normalizePrintSettings({ postreScale: 200 }).postreScale, 120);
  assert.equal(api.normalizePrintSettings({ postreScale: '' }).postreScale, 90);
});

test('reorder moves a dish up, down, to the top or bottom and saves; edges are no-ops', async () => {
  const h = harness({user:false});
  const ids = () => plain(h.api.state().todayMenu.postre.map(d => d.id));
  h.api.setMenu({ primer: [], segundo: [], postre: [1,2,3,4].map(id => ({ id, spanish: 'P'+id, catalan: 'P'+id, category: 'postre' })) });
  await h.api.moveInMenu(4, 'postre', 'top'); assert.deepEqual(ids(), [4,1,2,3]);
  await h.api.moveInMenu(4, 'postre', 'up'); assert.deepEqual(ids(), [4,1,2,3]);
  await h.api.moveInMenu(1, 'postre', 'bottom'); assert.deepEqual(ids(), [4,2,3,1]);
  await h.api.moveInMenu(2, 'postre', 'down'); assert.deepEqual(ids(), [4,3,2,1]);
  assert.deepEqual(plain(h.api.state().menuHistory['2026-09-06'].postre.map(d => d.id)), [4,3,2,1]);
});

test('closed-menu allergens: translations inherit by dish id, review warning, hide option', () => {
  const h = harness({user:false});
  const dish = (id, name, allergens) => allergens === undefined ? { id, name } : { id, name, allergens };
  const es = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Sugerencias', language: 'es', version: 1, tags: ['template:carta'],
    sections: [{ id: 's', title: 'Platos', mode: 'fixed', dishes: [dish('d1', 'Croquetas', ['gluten', 'lacteos', 'bogus']), dish('d2', 'Chuletón'), dish('d3', 'Ensalada', [])] }] };
  const ca = { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', parent_id: es.id, name: 'Suggeriments', language: 'ca', version: 1, tags: [],
    sections: [{ id: 's', title: 'Plats', mode: 'fixed', dishes: [dish('d1', 'Croquetes'), dish('d2', 'Xuletó')] }] };
  h.api.setClosed(ca, [es, ca]);
  assert.deepEqual(plain(h.api.mcDishAllergens(es, 0, 0)), ['gluten', 'lacteos']);   // unknown ids dropped
  assert.equal(h.api.mcDishAllergens(es, 0, 1), null);                                 // not reviewed
  assert.deepEqual(plain(h.api.mcDishAllergens(es, 0, 2)), []);                         // reviewed, none
  assert.deepEqual(plain(h.api.mcDishAllergens(ca, 0, 0)), ['gluten', 'lacteos']);     // inherited from the Spanish original
  assert.match(h.api.mcValidateMenu(es, ['es']).warnings.join(' '), /1 plato sin alérgenos revisados/);
  es.tags.push('layout:{"showAllergens":false}');
  assert.doesNotMatch(h.api.mcValidateMenu(es, ['es']).warnings.join(' '), /alérgenos/);
  const untouched = { ...es, tags: [], sections: [{ id: 's', title: 'P', mode: 'fixed', dishes: [dish('x1', 'Sopa'), dish('x2', 'Flan')] }] };
  assert.doesNotMatch(h.api.mcValidateMenu(untouched, ['es']).warnings.join(' '), /alérgenos/);   // feature unused: no nagging
});

function photoDraft() {
  const P = require('../daily-photo.js');
  const rows=P.prepare([{category:'postre',es:'Helado vainilla',ca:'Gelat de vainilla',en:'Vanilla ice cream'}],[]);
  rows[0].es='Helado de vainilla';
  rows[0].checked=true;
  return {date:'2026-09-06',rows,aliases:[]};
}

test('photo import: only confirmed rows for the selected date can reach menu, library and settings',async()=>{
  const h=harness(), draft=photoDraft();
  h.api.setMenu(menu('Soup'));
  h.el('photoLibrary').checked=true;
  assert.ok(h.api.applyDailyPhoto({...draft,date:'2026-09-05'}));
  draft.rows[0].checked=false;
  assert.ok(h.api.applyDailyPhoto(draft));
  assert.equal(h.writes.length,0);
  assert.equal(h.saved.size,0);
  draft.rows[0].checked=true;
  assert.equal(h.api.applyDailyPhoto(draft),undefined);
  await h.api.syncPending();
  const state=h.api.state();
  assert.equal(state.todayMenu.primer[0].spanish,'Soup');
  assert.equal(state.todayMenu.postre[0].english,'Vanilla ice cream');
  assert.equal(state.library.length,1);
  assert.equal(state.library[0].spanish,'Helado de vainilla');
  const settings=h.writes.find(x=>x.table==='settings').payload.print_settings;
  assert.equal(settings.dish_preferences_v1.photoAliases[0].to,'postre:helado de vainilla');
  assert.equal(settings.menu_state_v1.price,'21.50 €');
  assert.ok(h.api.applyDailyPhoto(draft));
  assert.equal(h.api.state().todayMenu.postre.length,1);
  await h.api.restoreUndo();
  assert.deepEqual(plain(h.api.state().todayMenu),menu('Soup'));
});

test('photo import: storage failure rolls back the menu, learning and library before sync',()=>{
  const h=harness();
  h.api.setMenu(menu('Soup'));
  h.el('photoLibrary').checked=true;
  h.el('photoMode').value='replace';
  h.context.localStorage.setItem=()=>{throw Error('quota');};
  const before=plain(h.api.state());
  assert.match(h.api.applyDailyPhoto(photoDraft()),/Sin espacio/);
  assert.deepEqual(plain(h.api.state()),before);
  assert.equal(h.writes.length,0);
});
