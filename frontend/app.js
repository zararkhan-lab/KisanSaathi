import * as db from './store.js';
import * as view from './views.js';
import {t} from './i18n.js';
import {offlineDiagnosis} from './offline-model.js';

const app=document.querySelector('#app'), dialog=document.querySelector('#dialog');
let knowledge=await fetch('/knowledge.json').then(r=>r.json());
try{knowledge=JSON.parse(localStorage.getItem('kisansaathi.knowledge'))||knowledge;}catch{}
const state={diagnosis:null,messages:[],search:db.all('profile')[0]?.district||'',photo:null};
let online=navigator.onLine,syncStatus='Saved on this device',toastTimer, syncTimer, chatBusy=false;
const page=()=>view.nav.some(([key])=>key===location.hash.slice(1))?location.hash.slice(1):'home';
const go=name=>{location.hash=name;};
function toast(message,error=false){const el=document.querySelector('#toast');el.textContent=message;el.className=error?'show error':'show';clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.className='',5000);}
function updateChrome(){view.chrome(page(),online,syncStatus);}
function render(){db.ensureReminders(knowledge);const p=page();updateChrome();const pages={home:()=>view.home(knowledge),doctor:()=>view.doctor(state),assistant:()=>view.assistant(state,knowledge),crops:()=>view.crops(knowledge),reminders:view.reminders,weather:view.weather,soil:()=>view.soil(knowledge),guide:()=>view.guide(knowledge),kvk:()=>view.kvk(knowledge,state.search),expert:()=>view.expert(knowledge),history:view.history,settings:view.settings};app.innerHTML=pages[p]();document.title=`${t(p)} · KisanSaathi`;if(p==='doctor'&&state.photo)previewPhoto(state.photo);}
function modal(html){dialog.innerHTML=`<button class="close-dialog" data-action="close" aria-label="Close dialog">×</button>${html}`;if(!dialog.open)dialog.showModal();}
function close(){if(dialog.open)dialog.close();}
function changed(){syncStatus=online?'Saved locally':'Waiting for internet';render();scheduleSync();}
function scheduleSync(){clearTimeout(syncTimer);syncTimer=setTimeout(syncRecords,650);}
async function syncRecords(){if(!db.prefs.sync){syncStatus='Saved on this device';updateChrome();return;}if(!online){syncStatus='Waiting for internet';updateChrome();return;}syncStatus='Synchronising…';updateChrome();try{await db.sync();syncStatus='Synced successfully';}catch{syncStatus='Sync failed · will retry';}updateChrome();}
async function connectivity(){online=navigator.onLine;if(online){try{await db.api('health',{signal:AbortSignal.timeout(4000)});}catch{online=false;}}updateChrome();if(online){scheduleSync();try{const fresh=await db.api('knowledge');knowledge=fresh;localStorage.setItem('kisansaathi.knowledge',JSON.stringify(fresh));}catch{}}}
function read(text){if(!('speechSynthesis' in window)){toast('Speech playback is unsupported by this browser.',true);return;}const utterance=new SpeechSynthesisUtterance(text);utterance.lang=db.prefs.language==='en'?'en-IN':'hi-IN';const voices=speechSynthesis.getVoices();const matching=voices.find(v=>db.prefs.language==='raj'&&v.lang.toLowerCase().startsWith('raj'))||voices.find(v=>v.lang===utterance.lang);if(matching)utterance.voice=matching;speechSynthesis.cancel();speechSynthesis.speak(utterance);}
function voice(){const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;if(!Recognition){toast('Voice input is unavailable on this device.',true);return;}const recognition=new Recognition();recognition.lang=db.prefs.language==='en'?'en-IN':'hi-IN';recognition.onresult=e=>{document.querySelector('#question').value=e.results[0][0].transcript;};recognition.onerror=()=>toast('Voice input unavailable. You can type instead.',true);recognition.start();toast('Listening…');}
function dataURL(blob){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob);});}
let previewUrl;
function previewPhoto(file){const image=document.querySelector('#photo-preview');if(!image)return;if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=URL.createObjectURL(file);image.src=previewUrl;image.hidden=false;document.querySelector('#crop-photo').required=false;}
function reportText(d){return `${d.crop}. ${d.possible_problem}. ${d.symptoms_detected.join('. ')}. ${d.next_steps.join('. ')}. ${d.recommended_actions?.map(r=>`${r.title}. ${r.instructions}`).join('. ')||''}. ${d.disclaimer}`;}
async function busy(form,fn){const button=form.querySelector('button[type=submit]')||form.querySelector('button:not([type=button]):not([data-action])');const old=button?.textContent;if(button){button.disabled=true;button.textContent=t('loading');}try{await fn();}catch(error){toast(error.message||'Unable to complete this action.',true);}finally{if(button){button.disabled=false;button.textContent=old;}}}
function geo(){if(!navigator.geolocation){toast('Location is unsupported. Enter your town manually.',true);return;}navigator.geolocation.getCurrentPosition(async pos=>{try{db.saveWeather(await db.api(`weather?lat=${pos.coords.latitude}&lon=${pos.coords.longitude}`));render();toast('Weather updated');}catch(e){toast(e.message,true);}},()=>toast('Location unavailable. Enter a town manually.',true),{timeout:10000,maximumAge:300000});}
function completeReminder(id){const r=db.get('reminder',id);if(!r||r.done)return;db.save('reminder',{...r,done:true},id);db.save('activity',{crop_id:r.crop_id,type:'Crop inspection completed',date:db.today(),notes:'Completed daily reminder'});changed();toast('Activity recorded');}
async function checkNotifications(){db.ensureReminders(knowledge);if(!db.prefs.notifications||!('Notification' in window)||Notification.permission!=='granted')return;for(const r of db.reminders()){if(r.notified||new Date(r.due)>new Date())continue;try{const registration=await navigator.serviceWorker?.getRegistration();if(registration)await registration.showNotification('KisanSaathi',{body:`${r.title} · ${db.get('crop',r.crop_id)?.crop||'Your crop'}`,tag:r.id});else new Notification('KisanSaathi',{body:r.title});db.save('reminder',{...r,notified:true},r.id);}catch{break;}}scheduleSync();}

document.addEventListener('click',async event=>{
 const b=event.target.closest('[data-action]');if(!b)return;event.preventDefault();const action=b.dataset.action,id=b.dataset.id;try{
 if(action.startsWith('go:')){close();go(action.slice(3));return;}
 switch(action){
  case 'close':close();break;
  case 'more':modal(`<h2>Explore KisanSaathi</h2><div class="resource-links">${view.nav.slice(4).map(([key,glyph])=>view.btn(`${glyph} &nbsp; ${t(key)}`,`go:${key}`)).join('')}</div>`);break;
  case 'crop-form':modal(view.cropForm());break;
  case 'crop-detail':modal(view.cropDetail(db.get('crop',id),knowledge));break;
  case 'crop-edit':modal(view.cropForm(db.get('crop',id)));break;
  case 'archive':{const c=db.get('crop',id);db.save('crop',{...c,archived:!c.archived},id);if(!c.archived)for(const r of db.all('reminder').filter(r=>r.crop_id===id&&!r.done))db.save('reminder',{...r,disabled:true},r.id);close();changed();break;}
  case 'delete-crop':if(confirm('Delete this crop and its reminders? Activity history will remain.')){db.remove(id);for(const r of db.all('reminder').filter(r=>r.crop_id===id))db.remove(r.id);close();changed();}break;
  case 'diagnosis-detail':state.diagnosis=db.get('diagnosis',id);modal(view.diagnosisReport(state.diagnosis)+view.btn('Delete diagnosis','delete-record','danger',`data-id="${id}"`));break;
  case 'read-diagnosis':if(state.diagnosis)read(reportText(state.diagnosis));break;
  case 'read-message':read(state.messages[Number(b.dataset.index)].text);break;
  case 'read-tip':read(knowledge.offlineTips[db.prefs.language]);break;
  case 'prompt':document.querySelector('#question').value=b.dataset.value;document.querySelector('#question').focus();break;
  case 'voice':voice();break;
  case 'complete':completeReminder(id);break;
  case 'snooze':{const r=db.get('reminder',id);const date=new Date(Math.max(Date.now(),new Date(r.due).getTime())+3600000);const local=new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);db.save('reminder',{...r,due:local,notified:false},id);changed();toast('Reminder snoozed');break;}
  case 'reminder-edit':{const r=db.get('reminder',id);modal(`<h2>Edit reminder</h2><form id="reminder-form"><input type="hidden" name="id" value="${id}"><label>Reminder time<input type="datetime-local" required name="due" value="${view.esc(r.due)}"></label><button class="button primary">Save time</button></form>`);break;}
  case 'toggle-reminder':{const r=db.get('reminder',id);db.save('reminder',{...r,disabled:!r.disabled},id);changed();break;}
  case 'geolocate':geo();break;
  case 'sync':if(!db.prefs.sync){toast('Enable record sync in Settings first.',true);}else{await syncRecords();render();toast(syncStatus);}break;
  case 'show-key':modal(`<h2>Private recovery key</h2><p>Keep this key private. Anyone with it can access your synchronized farm records.</p><textarea readonly>${db.token()}</textarea>`);break;
  case 'restore-key':modal(`<h2>Restore device key</h2><p>Use the key from your previous installation. Existing local records will merge with the recovered farm.</p><form id="restore-form"><label>Recovery key<input name="key" required pattern="[a-f0-9]{64}" maxlength="64"></label><button class="button primary">Restore and sync</button></form>`);break;
  case 'erase':if(confirm('Permanently delete all local and synchronized records?')){await db.eraseAll();state.diagnosis=null;state.messages=[];state.photo=null;changed();toast('Records deleted');}break;
  case 'delete-record':if(confirm('Delete this record?')){const record=db.get('consultation',id);if(record?.photo)await db.photoStore(id,null);db.remove(id);if(state.diagnosis?.id===id)state.diagnosis=null;close();changed();}break;
  case 'send-request':{const r=db.get('consultation',id),c=knowledge.centres.find(v=>v.name===r.centre);if(!c)throw new Error('Contact unavailable.');const body=`Crop: ${r.crop}\nLocation: ${r.location}\nQuestion: ${r.question}\n${r.photo?'A crop photo is stored on my device; I will attach it manually.':''}`;db.save('consultation',{...r,status:'Email draft opened · delivery unconfirmed'},id);changed();location.href=`mailto:${c.email}?subject=${encodeURIComponent('KisanSaathi agricultural consultation')}&body=${encodeURIComponent(body)}`;break;}
  case 'view-photo':{const blob=await db.photoStore(id);if(!blob)throw new Error('Photo is stored on the original device or unavailable.');const url=URL.createObjectURL(blob);modal(`<h2>Consultation photo</h2><img class="dialog-photo" src="${url}" alt="Attached crop photograph"><a class="button secondary" href="${url}" download="crop-photo">Save photo</a>`);break;}
 }
 }catch(error){toast(error.message||'Unable to complete action.',true);}
});
document.addEventListener('change',async event=>{const el=event.target;try{
 if(el.id==='language'){db.setPrefs({language:el.value});document.documentElement.lang=el.value;render();}
 if(el.id==='crop-photo'||el.id==='camera-photo'){state.photo=el.files[0]||state.photo;if(state.photo)previewPhoto(state.photo);}
 if(el.id==='sync-enabled'){db.setPrefs({sync:el.checked});changed();}
 if(el.id==='notifications-enabled'){if(el.checked){if(!('Notification' in window))throw new Error('This browser does not support notifications.');if(await Notification.requestPermission()!=='granted')throw new Error('Notification permission was not granted.');}db.setPrefs({notifications:el.checked});render();checkNotifications();}
 }catch(e){toast(e.message,true);render();}});
document.addEventListener('submit',event=>{
 const form=event.target;if(!form.id)return;event.preventDefault();const values=Object.fromEntries(new FormData(form));busy(form,async()=>{
 switch(form.id){
  case 'profile-form':db.save('profile',values,'profile');state.search=values.district;changed();toast('Profile saved');break;
  case 'crop-form':{const {id,...crop}=values;crop.crop=crop.crop.trim();crop.field=crop.field.trim();if(!crop.crop||!crop.field)throw new Error('Enter a crop and field name.');const current=id?db.get('crop',id):{};db.save('crop',{...current,...crop},id||undefined);close();changed();toast('Crop saved and monitoring reminders created');break;}
  case 'intent-form':{if(!online)throw new Error('Description parsing needs Gemini online; use Add crop manually.');const result=await db.api('crop-intent',{method:'POST',body:JSON.stringify({description:values.description,today:db.today(),language:db.prefs.language})});modal(view.cropForm(result));break;}
  case 'activity-form':db.save('activity',{...values,date:db.today()});close();changed();toast('Activity recorded');break;
  case 'reminder-form':{const r=db.get('reminder',values.id);db.save('reminder',{...r,due:values.due,notified:false},r.id);close();changed();break;}
  case 'diagnose-form': {
    const file = state.photo;
    if (!file) throw new Error('Choose a crop photo first.');
    if (file.size > 8_000_000) throw new Error('Use a photo smaller than 8 MB.');
    let result;
    if (online) {
      const image = await dataURL(file);
      result = await db.api('diagnose', {
        method: 'POST',
        body: JSON.stringify({image, language: db.prefs.language, context: values.context}),
      });
    } else {
      result = await offlineDiagnosis(file);
    }
    result.created = new Date().toISOString();
    const id = db.save('diagnosis', result);
    state.diagnosis = {...result, id};
    changed();
    toast('Diagnosis saved on this device');
    break;
  }
  case 'chat-form':{const text=values.question.trim();if(!text||chatBusy)return;const history=[...state.messages,{role:'user',text}];state.messages=history;render();if(!online){state.messages.push({role:'assistant',text:knowledge.offlineTips[db.prefs.language],ai:false});render();return;}chatBusy=true;toast('KisanSaathi is preparing a response…');try{const response=await db.api('chat',{method:'POST',body:JSON.stringify({messages:history.slice(-16).map(m=>({role:m.role,text:m.text})),language:db.prefs.language,context:db.all('crop').map(c=>`${c.crop} ${db.stage(c,knowledge)}`).join('; ').slice(0,1200)})});state.messages.push({role:'assistant',text:response.answer,actions:response.recommended_actions,ai:true});}catch(error){state.messages.pop();render();const question=document.querySelector('#question');if(question)question.value=text;throw error;}finally{chatBusy=false;}render();const messages=document.querySelector('#chat-messages');if(messages)messages.scrollTop=messages.scrollHeight;break;}
  case 'weather-form':db.saveWeather(await db.api(`weather?place=${encodeURIComponent(values.place)}`));render();toast('Forecast updated');break;
  case 'soil-form':db.save('soil',values);changed();toast('Soil profile saved');break;
  case 'kvk-form':state.search=values.search;render();break;
  case 'expert-form':{const {photo,...data}=values;const id=db.uuid();if(photo.size>8_000_000)throw new Error('Choose a photo smaller than 8 MB.');if(photo.size)await db.photoStore(id,photo);db.save('consultation',{...data,photo:!!photo.size,status:'Saved locally · awaiting contact'},id);changed();toast('Request saved; use email or call the centre.');break;}
  case 'restore-form':db.setToken(values.key);db.setPrefs({sync:true});close();await syncRecords();render();toast(syncStatus);break;
 }
 });
});
window.addEventListener('hashchange',()=>{close();render();window.scrollTo(0,0);});
window.addEventListener('online',connectivity);window.addEventListener('offline',connectivity);
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
render();connectivity();checkNotifications();setInterval(()=>{connectivity();checkNotifications();},60000);
