import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const memory=new Map();
Object.defineProperty(globalThis,'localStorage',{value:{getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)},configurable:true});
const db=await import('../frontend/store.js');
const view=await import('../frontend/views.js');
const knowledge=JSON.parse(fs.readFileSync(new URL('../frontend/knowledge.json',import.meta.url),'utf8'));
test('Crop registration, lifecycle, reminder idempotence, and persisted activity',()=>{
 const id=db.save('crop',{crop:'Potato',field:'North',sowing_date:db.today()});
 assert.equal(db.stage(db.get('crop',id),knowledge),'Sowing & establishment');
 db.ensureReminders(knowledge);db.ensureReminders(knowledge);
 assert.equal(db.reminders().filter(r=>r.crop_id===id).length,1);
 const reminder=db.reminders()[0];db.save('reminder',{...reminder,done:true},reminder.id);
 db.ensureReminders(knowledge);assert.equal(db.reminders().length,0);
 db.save('activity',{crop_id:id,type:'Crop inspection completed',date:db.today()});
 assert.equal(db.all('activity').length,1);assert.match(view.history(),/Crop inspection completed/);
});
test('All main views render',()=>{
 const state={messages:[],diagnosis:null};
 for(const html of [view.home(knowledge),view.doctor(state),view.assistant(state,knowledge),view.crops(knowledge),view.reminders(),view.weather(),view.soil(knowledge),view.guide(knowledge),view.kvk(knowledge),view.expert(knowledge),view.history(),view.settings()])assert.match(html,/<h1>/);
 assert.equal(view.esc('<script>'),'&lt;script&gt;');
});

test('Crop Doctor gives backend errors time to arrive and displays their details', async (context) => {
  const timeout = context.mock.method(AbortSignal, 'timeout', () => new AbortController().signal);
  const backendReply = context.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/diagnose');
    assert.equal(options.method, 'POST');
    assert.equal(JSON.parse(options.body).image, 'test-photo-data');
    return new Response(JSON.stringify({detail: 'Gemini quota or rate limit reached.'}), {status: 429});
  });
  await assert.rejects(db.api('diagnose', {method:'POST', body:JSON.stringify({image:'test-photo-data'})}), /Gemini quota or rate limit reached/);
  assert.equal(timeout.mock.calls[0].arguments[0], 120000);
  assert.equal(backendReply.mock.callCount(), 1);
});

test('Crop Doctor handles browser timeout and network failure messages', async (context) => {
  const network = context.mock.method(globalThis, 'fetch', async () => { throw new DOMException('signal timed out','TimeoutError'); });
  await assert.rejects(db.api('diagnose'), /Crop analysis timed out waiting for the backend/);
  network.mock.mockImplementation(async () => { throw new TypeError('Failed to fetch'); });
  await assert.rejects(db.api('diagnose'), /Cannot connect to the backend/);
  network.mock.mockImplementation(async () => new Response(JSON.stringify({detail:'Gemini timed out while processing the request.'}), {status:504}));
  await assert.rejects(db.api('diagnose'), /Gemini timed out while processing the request/);
});

test('The service worker upgrades frontend files while retaining offline model assets', async () => {
  const origin = 'http://127.0.0.1:8000';
  const cacheContents = new Map([
    ['kisansaathi-v1', new Map([[`${origin}/store.js`, 'old frontend'], [`${origin}/models/manifest.json`, 'offline model manifest'], [`${origin}/models/crop.onnx`, 'offline model bytes']])],
    ['kisansaathi-v2', new Map([[`${origin}/store.js`, 'updated frontend']])],
    ['separate-model-cache', new Map([[`${origin}/models/runtime.js`, 'model runtime']])],
  ]);
  const caches = {
    keys: async () => [...cacheContents.keys()],
    open: async (name) => {
      const entries = cacheContents.get(name);
      return {
        keys: async () => [...entries.keys()].map(url => ({url})),
        match: async request => entries.get(request.url),
        put: async (request, response) => entries.set(request.url, response),
      };
    },
    delete: async (name) => cacheContents.delete(name),
  };
  const listeners = new Map();
  const self = {addEventListener: (name, handler) => listeners.set(name, handler), clients: {claim: async () => {}}};
  vm.runInNewContext(fs.readFileSync(new URL('../frontend/sw.js', import.meta.url), 'utf8'), {self, caches, URL});
  let activation;
  listeners.get('activate')({waitUntil: promise => { activation = promise; }});
  await activation;
  assert.equal(cacheContents.get('kisansaathi-v2').get(`${origin}/store.js`), 'updated frontend');
  assert.equal(cacheContents.get('kisansaathi-v2').get(`${origin}/models/manifest.json`), 'offline model manifest');
  assert.equal(cacheContents.get('kisansaathi-v2').get(`${origin}/models/crop.onnx`), 'offline model bytes');
  assert.ok(cacheContents.has('separate-model-cache'));
  assert.ok(!cacheContents.has('kisansaathi-v1'));
});
