const KEY = 'kisansaathi.records.v1';
const TOKEN = 'kisansaathi.device.v1';
const PREFS = 'kisansaathi.prefs.v1';
export const today = () => new Date(Date.now() - new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
export const plusDays = (date, days) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate()+days); return d.toISOString().slice(0,10); };
export const daysSince = date => Math.round((Date.parse(today())-Date.parse(date))/86400000);
export const uuid = () => crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
function load(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
let records = load(KEY, []);
export let prefs = load(PREFS, {sync:false, notifications:false, language:'en'});
export function setPrefs(patch) { prefs={...prefs,...patch}; localStorage.setItem(PREFS,JSON.stringify(prefs)); }
export const all = kind => records.filter(r=>!r.deleted && (!kind || r.kind===kind)).map(r=>({...r.data,id:r.id}));
export const get = (kind,id) => all(kind).find(r=>r.id===id);
export const pending = () => records.filter(r=>r.pending).length;
function persist(next) { localStorage.setItem(KEY,JSON.stringify(next)); records=next; }
export function save(kind,data,id=uuid()) {
  const previous=records.find(r=>r.id===id);
  const revision=Math.max(Date.now(),(previous?.revision||0)+1);
  persist([...records.filter(r=>r.id!==id),{id,kind,data,revision,deleted:false,pending:true}]);
  return id;
}
export function remove(id) {
  persist(records.map(r=>r.id===id?{...r,data:{},revision:Math.max(Date.now(),r.revision+1),deleted:true,pending:true}:r));
}
export function token() {
  let value=localStorage.getItem(TOKEN);
  if(!value){value=Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');localStorage.setItem(TOKEN,value);}
  return value;
}
export function setToken(value){if(!/^[a-f0-9]{64}$/.test(value))throw new Error('Invalid recovery key');localStorage.setItem(TOKEN,value);}
const AI_TIMEOUT_MS = 120000;
const DEFAULT_TIMEOUT_MS = 65000;
export async function api(path, options={}) {
  const isAIRequest = ['diagnose','chat','crop-intent'].includes(path);
  const {timeoutMs = isAIRequest ? AI_TIMEOUT_MS : DEFAULT_TIMEOUT_MS, signal: suppliedSignal, ...requestOptions} = options;
  const signal = suppliedSignal || AbortSignal.timeout(timeoutMs);
  try {
    const response = await fetch(`/api/${path}`, {
      ...requestOptions,
      headers: {'Content-Type':'application/json', ...requestOptions.headers},
      signal,
    });
    let data;
    try {
      data = await response.json();
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      throw new Error(response.ok ? 'The backend returned an invalid response. Please try again.' : `The backend returned HTTP ${response.status}. Check the backend terminal and try again.`);
    }
    if (!response.ok) {
      const detail = data && typeof data.detail === 'string' ? data.detail : '';
      throw new Error(detail || `The backend returned HTTP ${response.status}. Check your inputs and try again.`);
    }
    return data;
  } catch (error) {
    if (error.name === 'TimeoutError' || signal.reason?.name === 'TimeoutError') {
      throw new Error(path === 'diagnose' ? 'Crop analysis timed out waiting for the backend. Please check the backend terminal and try again.' : 'The backend took too long to respond. Please try again.');
    }
    if (error.name === 'AbortError') throw new Error('The request was cancelled.');
    if (error instanceof TypeError) throw new Error('Cannot connect to the backend. Check that KisanSaathi is running and try again.');
    throw error;
  }
}
let syncing=false;
export async function sync() {
  if(!prefs.sync || !navigator.onLine || syncing)return;
  syncing=true;
  try {
    do {
      const batch=records.filter(r=>r.pending).slice(0,100);
      const result=await api('sync',{method:'POST',headers:{Authorization:`Bearer ${token()}`},body:JSON.stringify({records:batch.map(({pending,...r})=>r)})});
      const map=new Map(records.map(r=>[r.id,r]));
      for(const remote of result.records){const local=map.get(remote.id);if(!local || remote.revision>=local.revision)map.set(remote.id,{...remote,pending:false});}
      persist([...map.values()]);
      if(!batch.length)break;
    }while(pending());
  }finally{syncing=false;}
}
export async function eraseAll() {
  if(localStorage.getItem(TOKEN))await api('records',{method:'DELETE',headers:{Authorization:`Bearer ${token()}`}});
  persist([]);localStorage.removeItem(TOKEN);localStorage.removeItem(PREFS);localStorage.removeItem('kisansaathi.weather');
  await new Promise((resolve,reject)=>{const request=indexedDB.deleteDatabase('kisansaathi.photos');request.onsuccess=resolve;request.onerror=reject;request.onblocked=reject;});
  prefs={sync:false,notifications:false,language:'en'};
}
export async function photoStore(id, blob) {
  return new Promise((resolve,reject)=>{const open=indexedDB.open('kisansaathi.photos',1);open.onupgradeneeded=()=>open.result.createObjectStore('photos');open.onerror=reject;open.onsuccess=()=>{const db=open.result;const tx=db.transaction('photos',blob===undefined?'readonly':'readwrite');const store=tx.objectStore('photos');const request=blob===undefined?store.get(id):blob===null?store.delete(id):store.put(blob,id);tx.oncomplete=()=>{db.close();resolve(request.result);};tx.onerror=()=>{db.close();reject(tx.error);};};});
}
export function stage(crop,knowledge) {
  const age=daysSince(crop.sowing_date), calendar=knowledge.calendars[crop.crop.toLowerCase()];
  if(age<0)return 'Planned';
  if(!calendar)return crop.stage||'Field observation';
  return crop.stage||[...calendar].reverse().find(s=>age>=s.day)?.stage||'Sowing';
}
export function ensureReminders(knowledge) {
  for(const crop of all('crop')) {
    if(crop.archived||daysSince(crop.sowing_date)<0)continue;
    const date=today(), id=`daily-${crop.id}-${date}`;
    if(records.some(r=>r.id===id))continue;
    save('reminder',{crop_id:crop.id,title:'Check soil moisture & inspect crop',body:`${stage(crop,knowledge)}. Check recent rain, soil and visible stress before any irrigation or treatment.`,due:`${date}T08:00`,done:false,disabled:false,notified:false},id);
  }
}
export function reminders(){return all('reminder').filter(r=>!r.disabled&&!r.done).sort((a,b)=>a.due.localeCompare(b.due));}
export function currentWeather(){return load('kisansaathi.weather',null);}
export function saveWeather(data){localStorage.setItem('kisansaathi.weather',JSON.stringify(data));}
