'use strict';
// This document is the entire session. The worker never reads the clipboard.
// Closing the window destroys the timer, the baseline and any unsent text.
const $=id=>document.getElementById(id);
const picker=studyPicker($('target'),$('studyTitle'));
const permissions={permissions:['clipboardRead','tabs']};
let host='', running=false, until=0, timer, baseline='', saved=0, busy=false, pending=null;
let fixedNote;
const duration=15*60*1000;
function status(text,error=false){
  $('status').textContent=text;
  $('status').classList.toggle('err',error);
}
function render(){
  const active=until>0;
  document.body.classList.toggle('live',running);
  $('state').textContent=running?'● Live':active?'Paused':'Off';
  $('intro').hidden=active;
  $('controls').hidden=$('progress').hidden=!active;
  $('actions').hidden=active||!!pending;
  $('pin').disabled=$('target').disabled=$('studyTitle').disabled=active||busy||!!pending;
  $('reload').disabled=active||busy||!!pending;
  $('pause').textContent=running?'Pause':'Resume';
  $('pause').disabled=!!pending;
  $('retry').hidden=!pending;
  $('discard').hidden=active||!pending||busy;
  $('count').textContent=saved+' saved';
  $('settings').hidden=active;
  $('start').disabled=$('once').disabled=busy||!host;
}
function tick(){
  if(!until) return;
  const remaining=Math.ceil((until-Date.now())/1000);
  if(remaining<=0) return stop('Session ended');
  $('clock').textContent=Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0');
  $('progress').value=900-remaining;
}
function stop(reason='Stopped'){
  clearInterval(timer);
  fixedNote=null;
  until=0;
  running=false;
  baseline='';
  pending=null;
  status(reason+' · '+saved+' saved'+(busy?' · Finishing last save…':''));
  render();
}
function pause(message){
  running=false;
  baseline='';
  status(message||'Paused. Copies made now are ignored.');
  render();
}
async function request(path,payload){
  const response=await fetch(host+path,{
    credentials:'include',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000),
    ...(payload?{method:'POST',headers:{'X-Requested-With':'XMLHttpRequest','Content-Type':'application/json'},
      body:JSON.stringify(payload)}:{})
  });
  if(response.status===401){
    $('signin').hidden=false;
    throw Error('Sign in, then '+(payload?'retry the save.':'refresh notes.'));
  }
  const data=await response.json();
  if(!response.ok) throw Error(data.error||'Could not reach UltraNote.');
  return data;
}
async function load(){
  if(until||busy) return;
  busy=true;
  $('signin').hidden=true;
  status('Connecting…');
  render();
  try{
    const cfg=await chrome.storage.local.get('un_host');
    const url=new URL(cfg.un_host);
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password) throw Error();
    host=cfg.un_host.replace(/\/+$/,'');
    $('host').textContent=host;
    $('signin').href=host+'/login';
    const {notes}=await request('/api/study-notes');
    if(!Array.isArray(notes)) throw Error();
    picker.load(notes);
    status('Ready · Auto-save starts with the next copy.');
  }catch(error){
    status(!host?'Enter your UltraNote address in Settings.':!$('signin').hidden?error.message:
      'Check your server address, connection and UltraNote version.',true);
    host='';
  }finally{busy=false;render();}
}

// Unfocused extension windows may only receive paste events. Never save the
// original clipboard HTML, either in extension storage or on the server.
async function readCopy(){
  if(navigator.clipboard){
    try{return await StudyClipboard.read();}catch(error){
      if(!(error instanceof DOMException)) throw error;
    }
  }
  const field=$('paste'), previous=document.activeElement;
  let copy;
  field.onpaste=event=>{
    event.preventDefault();
    copy=StudyClipboard.fromPaste(event.clipboardData);
  };
  try{
    field.focus({preventScroll:true});
    if(document.execCommand('paste')&&!copy) copy={text:'',raw:''};
  }finally{
    field.onpaste=null;
    field.value='';
    field.blur();
    if(previous!==document.body) previous?.focus({preventScroll:true});
  }
  if(!copy) throw Error('Clipboard access unavailable. Check Chrome permissions.');
  return copy;
}
async function sampleCopy(){
  try{return await readCopy();}
  catch(error){
    if(error instanceof RangeError) return {text:'',raw:'',skipped:error.message};
    throw error;
  }
}
async function fingerprint({text,image,skipped}){
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([text,image,skipped])));
  return String.fromCharCode(...new Uint8Array(digest));
}
function likelyPrivate(text){
  return /^\d{4,8}$/.test(text)||/^(?:sk-|gh[pousr]_|github_pat_|AKIA|eyJ[\w-]+\.)/.test(text)||
    /-----BEGIN .*PRIVATE KEY-----|\b(?:password|api[_ -]?key|access[_ -]?token)\s*[:=]|\bBearer\s+\S+/i.test(text)||
    (/^\S{10,}$/.test(text)&&!/^https?:\/\//i.test(text)&&/[A-Z]/.test(text)&&/[a-z]/.test(text)&&/\d/.test(text));
}
async function destination({text,image},automatic=true){
  const win=automatic?await chrome.windows.getLastFocused():null;
  const payload={requestId:crypto.randomUUID().replaceAll('-',''),dest:'study',text,image};
  const now=new Date();
  payload.day=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
  if(win?.focused){
    if(win.incognito) return null;
    const [tab]=await chrome.tabs.query({active:true,windowId:win.id});
    if(!tab?.url||tab.incognito) return null;
    const url=new URL(tab.url);
    if(['http:','https:'].includes(url.protocol)&&!url.username&&!url.password){
      if($('pin').checked){
        const ref='['+url.hostname+']('+url.href.replace(/\(/g,'%28').replace(/\)/g,'%29')+')';
        payload.text=[text,ref].filter(Boolean).join('\n\n');
        return {...payload,...(fixedNote||picker.fields())};
      }
      return {dest:'note',image,requestId:payload.requestId,
        clip:{url:url.href,title:(tab.title||url.hostname).slice(0,500),note:text}};
    }
    if(url.protocol!=='file:') return null;
  }
  return {...payload,...(fixedNote||picker.fields())};
}
async function send(payload){
  $('signin').hidden=true;
  if(payload.image) status('Saving image and checking for text…');
  const data=await request('/api/capture',payload);
  if(!data.ok) throw Error('Save unconfirmed.');
  picker.created(data.studyId,payload.studyTitle);
  if(until&&data.studyId) fixedNote={studyId:data.studyId};
  saved++;
  pending=null;
  const target=payload.clip?new URL(payload.clip.url).hostname:$('target').selectedOptions[0].textContent;
  status('✓ Saved · '+target+StudyClipboard.result(data.ocr)+(until&&!running?' · Paused':''));
}
async function sample(){
  if(!running||busy||document.hidden||Date.now()>=until) return;
  busy=true;
  const session=until;
  let payload;
  try{
    const copy=await sampleCopy();
    const digest=await fingerprint(copy);
    if(!running||document.hidden||session!==until||digest===baseline) return;
    baseline=digest;
    if(copy.skipped) return status('Skipped. '+copy.skipped,true);
    if(!copy.text&&!copy.image) return;
    if(likelyPrivate(copy.raw)||likelyPrivate(copy.text)){
      status('Skipped a long or potentially private copy.',true);
      return;
    }
    payload=await destination(copy);
    if(!running||document.hidden||session!==until||Date.now()>=until) return;
    if(!payload) return status('Skipped a private or restricted page.');
    await send(payload);
  }catch(error){
    if(session!==until) return status('Check Vault to confirm the last save.',true);
    pending=payload||null;
    pause();
    status(payload&&$('signin').hidden?'Save unconfirmed. Retry or check Vault.':error.message,true);
  }finally{busy=false;render();}
}
async function start(){
  if(running||busy||pending||!host) return;
  try{picker.fields();}catch(error){return status(error.message,true);}
  const session=until;
  busy=true;
  render();
  try{
    if(!await chrome.permissions.request(permissions)) throw Error('Allow clipboard and tab access to start.');
    if(document.hidden) throw Error('Keep the Copy session window visible.');
    const initial=await fingerprint(await sampleCopy());
    if(!host||until!==session||document.hidden) return;
    baseline=initial;
    if(!until){
      saved=0;
      until=Date.now()+duration;
      timer=setInterval(()=>{tick();sample();},450);
    }
    running=true;
    tick();
    status('Listening for text and images');
  }catch(error){status(error.message,true);}
  finally{busy=false;render();}
}
$('pin').onchange=()=>{
  $('routing').textContent=$('pin').checked?'Auto-save adds the source link to this note.':'Otherwise, web copies go to each page’s own Study note.';
};
$('start').onclick=start;
$('once').onclick=async()=>{
  if(until||busy||pending||!host) return;
  try{picker.fields();}catch(error){return status(error.message,true);}
  busy=true;
  render();
  try{
    if(!await chrome.permissions.request({permissions:['clipboardRead']})) throw Error('Allow clipboard access to save.');
    const copy=await readCopy();
    if(!copy.text&&!copy.image) throw Error('Copy text or an image first.');
    pending=await destination(copy,false);
    await send(pending);
  }catch(error){status(error.message,true);}
  finally{busy=false;render();}
};
$('pause').onclick=()=>running?pause():start();
$('stop').onclick=()=>stop();
$('settings').onclick=()=>chrome.runtime.openOptionsPage();
$('reload').onclick=load;
$('discard').onclick=()=>stop('Pending copy discarded');
$('retry').onclick=async()=>{
  if(!pending||busy) return;
  busy=true;
  $('retry').disabled=true;
  try{await send(pending);}catch(error){status('Check sign-in and connection, then retry.',true);}
  finally{busy=false;$('retry').disabled=false;render();}
};
document.addEventListener('visibilitychange',()=>{
  if(running&&document.hidden) pause('Paused while hidden. Resume to save new copies.');
});
window.addEventListener('pagehide',()=>stop());
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area==='local'&&changes.un_host){
    host='';
    stop('Server changed. Refresh notes');
  }
});
navigator.locks.request('ultranote-study-session',{ifAvailable:true},async lock=>{
  if(!lock) return status('A Copy session window is already open.',true);
  await load();
  await new Promise(resolve=>window.addEventListener('pagehide',resolve,{once:true}));
});
