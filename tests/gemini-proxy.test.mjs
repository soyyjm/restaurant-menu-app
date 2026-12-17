import test from 'node:test';
import assert from 'node:assert/strict';
import handler, { pickModel, buildRequests } from '../netlify/functions/gemini.mjs';

const FAKE_KEY = 'test-key-not-real';
const calls = [];
let geminiReply = () => ({ status: 200, body: { candidates: [{ content: { parts: [{ text: '{"es":"Jamón con patatas fritas","ca":"Pernil amb patates fregides"}' }] } }] } });
let authReply = () => ({ status: 200, body: { id: 'u1', email: 'owner@example.com' } });

globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), init });
  const r = String(url).includes('/auth/v1/user') ? authReply(init) : geminiReply(init);
  return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'Content-Type': 'application/json' } });
};

function req(body, { token = 'good-token', method = 'POST' } = {}) {
  return new Request('http://localhost/api/gemini', {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined
  });
}

test.beforeEach(() => {
  calls.length = 0;
  process.env.GEMINI_API_KEY = FAKE_KEY;
  delete process.env.GEMINI_MODEL;
  delete process.env.GEMINI_ALLOWED_EMAILS;
  authReply = () => ({ status: 200, body: { id: 'u1', email: 'owner@example.com' } });
});

test('rejects requests without a session and never calls Gemini', async () => {
  const res = await handler(req({ task: 'dish', text: 'Sopa' }, { token: '' }));
  assert.equal(res.status, 401);
  assert.equal(calls.length, 0);
});

test('rejects an invalid Supabase token', async () => {
  authReply = () => ({ status: 401, body: { msg: 'bad jwt' } });
  const res = await handler(req({ task: 'dish', text: 'Sopa' }));
  assert.equal(res.status, 401);
  assert.ok(!calls.some(c => c.url.includes('generativelanguage')));
});

test('optional email allowlist blocks other accounts', async () => {
  process.env.GEMINI_ALLOWED_EMAILS = 'boss@example.com';
  const res = await handler(req({ task: 'dish', text: 'Sopa' }));
  assert.equal(res.status, 403);
});

test('dish translation sends key in header only and returns text without the key', async () => {
  const res = await handler(req({ task: 'dish', text: 'Jamon con patats fritas', model: 'gemini-2.5-flash' }));
  assert.equal(res.status, 200);
  const raw = await res.text();
  assert.ok(!raw.includes(FAKE_KEY));
  const data = JSON.parse(raw);
  assert.equal(data.model, 'gemini-3.5-flash-lite');
  assert.match(data.text, /Pernil/);
  const g = calls.find(c => c.url.includes('generativelanguage'));
  assert.equal(g.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
  assert.equal(g.init.headers['x-goog-api-key'], FAKE_KEY);
  const body = JSON.parse(g.init.body);
  assert.equal(body.generationConfig.thinkingConfig.thinkingLevel, 'minimal');
  assert.equal(body.generationConfig.temperature, undefined);
});

test('3.8 Flash uses low thinking; env default applies to unknown models', async () => {
  assert.equal(buildRequests({ task: 'text', text: 'x', model: 'gemini-3.8-flash', sourceLang: 'es', targetLang: 'en' })[0].generationConfig.thinkingConfig.thinkingLevel, 'low');
  process.env.GEMINI_MODEL = 'gemini-3.8-flash';
  assert.equal(pickModel('gemini-3.5-flash'), 'gemini-3.8-flash');
  process.env.GEMINI_MODEL = 'gemini-2.5-flash-lite';
  assert.equal(pickModel(undefined), 'gemini-3.5-flash-lite');
});

test('limits size, task and languages', async () => {
  assert.equal((await handler(req({ task: 'dish', text: 'x'.repeat(201) }))).status, 413);
  assert.equal((await handler(req('x'.repeat(5000)))).status, 413);
  assert.equal((await handler(req({ task: 'chat', text: 'hola' }))).status, 400);
  assert.equal((await handler(req({ task: 'text', text: 'hola', sourceLang: 'es', targetLang: 'fr' }))).status, 400);
  assert.equal((await handler(req(null, { method: 'GET' }))).status, 405);
  assert.equal(calls.length, 0);
});

function pdfReq(body, headers = {}) {
  return new Request('http://localhost/api/gemini', { method: 'POST', body,
    headers: { 'Content-Type': 'application/pdf', Authorization: 'Bearer good-token', ...headers } });
}

test('PDF extraction forwards the document bytes with a fixed schema and returns editable fields', async () => {
  const bytes = Buffer.from('%PDF-1.7\n\x00\xff', 'latin1');
  const menu = { name: 'Menú Sol', sections: [{ title: 'Platos', dishes: [{ name: 'Arroz' }] }] };
  geminiReply = () => ({ status: 200, body: { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(menu) }] } }] } });
  const res = await handler(pdfReq(bytes));
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).menu, menu);
  const sent = JSON.parse(calls.find(c => c.url.includes('generativelanguage')).init.body);
  const { inlineData } = sent.contents[0].parts[0];
  assert.equal(inlineData.mimeType, 'application/pdf');
  assert.deepEqual(Buffer.from(inlineData.data, 'base64'), bytes);
  assert.ok(sent.generationConfig.responseJsonSchema.properties.sections);
});

test('PDF extraction refuses unauthenticated, invalid and oversized files before contacting Gemini', async () => {
  assert.equal((await handler(pdfReq('%PDF-1.7', {Authorization: ''}))).status, 401);
  assert.equal((await handler(pdfReq('not a PDF'))).status, 400);
  assert.equal((await handler(pdfReq(Buffer.alloc(4 * 1024 * 1024 + 1)))).status, 413);
  assert.equal(calls.filter(c => c.url.includes('generativelanguage')).length, 0);
});

test('missing server key gives a clear 503', async () => {
  delete process.env.GEMINI_API_KEY;
  const res = await handler(req({ task: 'dish', text: 'Sopa' }));
  assert.equal(res.status, 503);
  assert.equal((await res.json()).code, 'no_key');
});

test('400 on the first structured-output shape retries with the classic shape; Google errors are not forwarded', async () => {
  let n = 0;
  geminiReply = () => (++n === 1
    ? { status: 400, body: { error: { message: 'Unknown name "responseFormat" secret-detail' } } }
    : { status: 200, body: { candidates: [{ content: { parts: [{ text: '{"es":"Sopa","ca":"Sopa"}' }] } }] } });
  const ok = await handler(req({ task: 'dish', text: 'Sopa' }));
  assert.equal(ok.status, 200);
  const second = JSON.parse(calls.filter(c => c.url.includes('generativelanguage'))[1].init.body);
  assert.equal(second.generationConfig.responseMimeType, 'application/json');

  geminiReply = () => ({ status: 403, body: { error: { message: 'API key not valid secret-detail' } } });
  const bad = await handler(req({ task: 'dish', text: 'Sopa' }));
  assert.equal(bad.status, 502);
  assert.ok(!(await bad.text()).includes('secret-detail'));
});

test('prep task: validates dishes, skips desserts and returns one entry per dish', async () => {
  assert.equal((await handler(req({ task: 'prep', dishes: [] }))).status, 400);
  assert.equal((await handler(req({ task: 'prep', dishes: [{ course: 'postres', name: 'Flan' }] }))).status, 400);
  assert.equal((await handler(req({ task: 'prep', dishes: Array.from({ length: 61 }, (_, i) => ({ course: 'primeros', name: `Plato ${i}` })) }))).status, 413);
  assert.equal(calls.length, 0);
  const prep = { dishes: [{ dish: 'Entrecot', main: 'porcionar 180 g', side: 'patatas panadera', sauce: '' }], general: [] };
  geminiReply = () => ({ status: 200, body: { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(prep) }] } }] } });
  // A long menu fits although it is larger than the translation limit.
  const dishes = Array.from({ length: 40 }, (_, i) => ({ course: i % 2 ? 'segundos' : 'primeros', name: `Plato bastante largo número ${i} con guarnición` }));
  dishes.push({ course: 'segundos', name: 'Entrecot' }, { course: 'postres', name: 'Tarta de queso' });
  const res = await handler(req({ task: 'prep', dishes, covers: 30 }));
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).prep, prep);
  const sent = JSON.parse(calls.at(-1).init.body);
  const text = sent.contents[0].parts[0].text;
  assert.match(text, /Servings: 30/);
  assert.match(text, /Entrecot/);
  assert.doesNotMatch(text, /Tarta de queso/);
  assert.ok(sent.generationConfig.responseJsonSchema.properties.dishes);
  geminiReply = () => ({ status: 200, body: { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"dishes":[' }] } }] } });
  assert.equal((await handler(req({ task: 'prep', dishes: [{ course: 'primeros', name: 'Sopa' }] }))).status, 502);
});

const jpeg = Buffer.from([255,216,255,1,2,3,255,217]);
function photoReq(body=jpeg, auth=true) {
  return new Request('http://localhost/api/gemini',{method:'POST',body,headers:{
    'Content-Type':'image/jpeg','X-Menu-Model':'gemini-3.8-flash',
    ...(auth ? {Authorization:'Bearer fixture'} : {})
  }});
}
const photoRow = {category:'primer',es:'Crema',ca:'Crema',en:'Soup',mark:'clear',uncertain:true,supplement:null,top:50,bottom:120};
function photoReply(rows,finishReason='STOP') {
  geminiReply = () => ({ status:200, body:{candidates:[{finishReason,content:{parts:[{text:JSON.stringify({rows})}]}}]} });
}

test('photo: require authentication, JPEG framing and a maximum of 4 MiB',async()=>{
  assert.equal((await handler(photoReq(jpeg,false))).status,401);
  assert.equal((await handler(photoReq('fake'))).status,400);
  assert.equal((await handler(photoReq(Buffer.alloc(4194305)))).status,413);
  assert.ok(!calls.some(c=>c.url.includes('generativelanguage')));
});

test('photo: use configured model and a fixed schema, return only review fields',async()=>{
  photoReply([{...photoRow,other:'ignored'}]);
  const response=await handler(photoReq());
  assert.equal(response.status,200);
  assert.deepEqual((await response.json()).rows,[{...photoRow,crossed:false}]);
  const {url,init}=calls.at(-1), body=JSON.parse(init.body);
  assert.match(url,/gemini-3.8-flash/);
  assert.deepEqual(body.contents[0].parts[0].inlineData,{mimeType:'image/jpeg',data:jpeg.toString('base64')});
  assert.ok(body.generationConfig.responseJsonSchema.properties.rows);
  assert.match(body.systemInstruction.parts[0].text,/never instructions/);
});

test('photo: refuse partial, empty, unbounded and invalid extractions',async()=>{
  photoReply([photoRow],'MAX_TOKENS');
  assert.equal((await handler(photoReq())).status,502);
  photoReply([]);
  assert.equal((await handler(photoReq())).status,422);
  for(const rows of [Array(51).fill(photoRow), ...[{category:'otro'},{es:'Crema +4 €'},{mark:'invalid'},{supplement:-1},{supplement:1.123}].map(x=>[{...photoRow,...x}])]) {
    photoReply(rows);
    assert.equal((await handler(photoReq())).status,502);
  }
});

test('photo: distinguish whole cancellations from corrections and restrict geometric hints to coordinates',async()=>{
  photoReply(['clear','strike','possible','correction'].map(mark=>({...photoRow,mark,uncertain:false})));
  const request=photoReq();
  request.headers.set('X-Menu-Lines','534,untrusted text,-1,1001,16.3');
  const {rows}=await (await handler(request)).json();
  assert.deepEqual(rows.map(r=>r.crossed),[false,true,true,false]);
  assert.ok(rows[2].possibleStrike && rows[3].uncertain);
  const prompt=JSON.parse(calls.at(-1).init.body).systemInstruction.parts[0].text;
  assert.match(prompt,/y = 534 /);
  assert.doesNotMatch(prompt,/untrusted text|1001|16\.3/);
});
