'use strict';
const $=id=>document.getElementById(id);
const extension=location.protocol==='chrome-extension:';
const buttons=[...document.querySelectorAll('[data-place]')];
let source, seconds, busy=false, pending, pasteSession;

function status(text,error=false){
  $('status').textContent=text;
  $('status').classList.toggle('err',error);
}

async function activePage(){
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
  if(!tab) return {};
  const page={title:tab.title,url:tab.url};
  try{
    const [frame]=await chrome.scripting.executeScript({
      target:{tabId:tab.id},
      func:studyClipboard,args:[true]
    });
    return frame.result||page;
  }catch{
    // PDF viewers may expose a URL but restrict page scripts.
    return page;
  }
}

function bookmark(){
  const hash=location.hash;
  history.replaceState(null,'','/clip');
  if(!hash.startsWith('#clip=')) return {};
  try{return JSON.parse(decodeURIComponent(hash.slice(6)))||{};}catch{return {};}
}

function displayPage(page){
  const url=new URL(page.url);
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password) throw Error();
  source=url;
  const youtube=/^(?:(?:www\.|m\.|music\.)?youtube\.com|youtu\.be)$/.test(url.hostname);
  const title=String(page.title||'').replace(/\s+/g,' ').trim();
  // Keep the standalone extension preview in sync with LinkLabels.cleanTitle.
  const counter=/^\((?!(?:19|20)\d{2}\))\d+(?:,\d{3})*\+?\)\s+(?=\S)/;
  const headline=youtube?title.replace(counter,'').replace(/ - YouTube$/i,''):title;
  $('headline').value=headline.slice(0,500)||url.hostname;
  $('annotation').value=String(page.selection||'').trim();
  $('domain').textContent=url.host.replace(/^www\./,'');
  $('domain').title=url.href;
  const selected=$('annotation').value;
  if(selected){
    try{
      if(extension&&page.markdown) $('annotation').dataset.markdown=page.markdown;
      else if(typeof page.html==='string') $('annotation').dataset.markdown=StudyClipboard.rich(page.html,selected,url.href);
    }catch{} // Leave a large selection editable as plain text.
  }
  $('annotation').oninput=()=>delete $('annotation').dataset.markdown;
  seconds=Number(page.seconds);
  if(youtube && Number.isSafeInteger(seconds) && seconds>0 && seconds<86400 &&
     (url.searchParams.has('v') || url.hostname==='youtu.be' || /^\/(shorts|live|embed)\//.test(url.pathname))){
    const time=new Date(seconds*1000).toISOString().slice(seconds>=3600?11:14,19);
    $('moment').hidden=false;
    $('moment').querySelector('span').textContent='Start at '+time;
  }
  $('quick').hidden=false;
  $('toggle').hidden=!extension;
  $('close').hidden=extension;
}

async function init(){
  document.body.classList.toggle('extension',extension);
  $('openOptions').hidden=!extension;
  $('openOptions').onclick=()=>chrome.runtime.openOptionsPage();
  try{
    displayPage(extension?await activePage():bookmark());
  }catch{
    if(extension){
      $('manual').hidden=false;
      $('close').hidden=true;
      status('This tab has no shareable address. Paste text or a link instead.');
    }
  }
  if(!extension){
    pasteSession=setupPasteSession();
    if(!source) pasteSession.open();
  }
  if(extension){
    // Keep normal capture independent of remote access, including at startup.
    $('gateway').hidden=false;
    $('gateway').onclick=async()=>{
      try{
        const key='gateway-'+crypto.randomUUID();
        await chrome.storage.session.set({[key]:{url:source?.href||'',title:$('headline').value,text:$('annotation').value}});
        await chrome.tabs.create({url:chrome.runtime.getURL('gateway.html')+'#'+key});
        window.close();
      }catch{status('Could not open Remote MCP. Reload UltraNote Capture.',true);}
    };
    $('studySession').hidden=false;
    $('studySession').onclick=async()=>{
      const url=chrome.runtime.getURL('session.html');
      try{
        const [open]=chrome.runtime.getContexts?await chrome.runtime.getContexts({documentUrls:[url]}):[];
        if(open?.windowId>=0){
          await chrome.windows.update(open.windowId,{focused:true,state:'normal'});
        }else{
          await chrome.windows.create({url,type:'popup',width:405,height:610,focused:true});
        }
        window.close();
      }catch{status('Could not open Copy session. Reload UltraNote Capture.',true);}
    };
    const {un_host}=await chrome.storage.local.get(['un_host']);
    if(!un_host) status('Connect your UltraNote server in Settings first.',true);
  }
}

function captureRequest(dest){
  const now=new Date();
  const day=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
  const requestId=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
  return {kind:'web-clip',requestId,day,dest};
}

function request(dest){
  const url=new URL(source);
  if(!$('moment').hidden && $('resume').checked){
    url.searchParams.delete('start');
    url.searchParams.set('t',seconds+'s');
  }
  const clip={url:url.href,title:$('headline').value.trim(),note:$('annotation').value.trim()};
  if(dest==='note'){
    try{
      const md=$('annotation').dataset.markdown||StudyClipboard.plain(clip.note);
      if(md.length<=100000) clip.note=md;
    }catch{} // Keep plain text when an unusually large table cannot fit.
  }
  return {...captureRequest(dest),clip};
}

async function submit(payload){
  if(extension) return chrome.runtime.sendMessage({type:'un-capture',payload});
  const response=await fetch('/api/capture',{method:'POST',redirect:'error',
    headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},
    body:JSON.stringify(payload),signal:AbortSignal.timeout(12000)});
  if(response.status===401) return {login:true,error:'Sign in, then retry here.'};
  const body=await response.json();
  if(!response.ok||!body.ok) return {error:body.error||'Save failed. Try again.'};
  return body;
}

function lock(value){
  for(const el of document.querySelectorAll('main input,main select,main textarea,main button:not(#openOptions,#retry,#close)')){
    el.disabled=value;
  }
  $('close').disabled=busy;
  $('url').disabled=value||$('kind').value!=='link';
}

async function save(payload){
  if(busy) return;
  if(payload.clip?.note.length>100000) return status('Shorten the selection to 100,000 characters or less.',true);
  busy=true;
  pending=null;
  $('retry').hidden=$('login').hidden=true;
  lock(true);
  status(payload.image?'Saving image and checking for text…':'Saving…');
  try{
    const result=await submit(payload);
    if(!result?.ok){
      if(result?.unconfirmed) throw Error();
      if(result?.login){
        $('login').hidden=false;
        if(extension){
          // Opening another tab dismisses the popup. Carry the edited draft
          // through sign-in the same way as the bookmarklet.
          const draft=()=>{
            const {url,title,note}=request(payload.dest).clip;
            return result.host+'/clip#clip='+encodeURIComponent(JSON.stringify({url,title,selection:note}));
          };
          $('login').textContent='Continue in UltraNote';
          $('login').href=draft();
          $('login').onclick=()=>{
            chrome.tabs.create({url:draft()});
            return false;
          };
        }else{
          $('retry').hidden=false;
          pending=payload;
        }
      }
      return status(result?.error||'Could not save. Check Settings.',true);
    }
    pending=null;
    if(result.duplicate){
      status('Already in Reading. Choose Study note to collect highlights from this source.');
      return;
    }
    if(payload.kind!=='web-clip'){
      status('Saved · '+(result.record.title||result.record.name||'Untitled'));
      $('content').value=$('title').value='';
      return;
    }
    if(!extension){
      try{
        const channel=new BroadcastChannel('ultranote-capture');
        channel.postMessage({type:'captured',dest:payload.dest});
        channel.close();
      }catch{}
    }
    if(pasteSession?.active) return pasteSession.saved(result);
    const label=buttons.find(b=>b.dataset.place===payload.dest).querySelector('strong').textContent;
    $('quick').hidden=$('toggle').hidden=$('openOptions').hidden=$('studySession').hidden=true;
    $('close').hidden=false;
    $('close').textContent='Close';
    document.body.classList.add('saved');
    const study={created:'Study note created',appended:'Added to Study note',existing:'Already in Study note'};
    status('✓ '+(study[result.study]||'Saved to '+label));
    setTimeout(()=>window.close(),950);
  }catch{
    if(payload.kind==='web-clip'){
      pending=payload;
      $('retry').hidden=false;
      status('Save unconfirmed. Check your connection and retry.',true);
    }else status('Save unconfirmed. Check UltraNote before sending again.',true);
  }finally{
    busy=false;
    lock(!!pending);
    if(pasteSession?.active&&!pending) $('passage').focus();
  }
}

$('close').onclick=()=>window.close();
$('retry').onclick=()=>save(pending);
for(const b of buttons) b.onclick=()=>save(request(b.dataset.place));
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!busy) window.close();
});

// Manual sends stay separate so a pasted draft never includes the active
// tab's URL or selected text unless the user explicitly asks for it.
$('toggle').onclick=()=>{
  $('quick').hidden=!$('quick').hidden;
  $('manual').hidden=!$('quick').hidden;
  $('login').hidden=true;
  $('toggle').textContent=$('manual').hidden?'More options →':'← Save this page';
  status('');
};
$('kind').onchange=()=>{
  const kind=$('kind').value;
  $('urlLabel').hidden=kind!=='link';
  $('url').disabled=kind!=='link';
  $('url').required=kind==='link';
  $('title').required=['link','task','project'].includes(kind);
  $('title').placeholder=$('title').required?'Required':'Optional';
  $('notebook').required=kind==='page';
  if(kind==='link'&&source&&!$('url').value){
    $('url').value=source.href;
    if(!$('title').value) $('title').value=$('headline').value;
  }
};
$('useSelection').onclick=async()=>{
  const page=await activePage();
  if(!page.selection) return status('Select text on a web page or paste it here.',true);
  $('content').value=page.selection;
  status('');
};
$('manual').onsubmit=e=>{
  e.preventDefault();
  const kind=$('kind').value, title=$('title').value.trim(), content=$('content').value;
  if(!title&&!content.trim()) return status('Add a title or content.',true);
  const tags=$('tags').value.split(',').map(t=>t.trim()).filter(Boolean);
  const payload={kind,title,content,tags,notebook:$('notebook').value.trim(),project:$('project').value.trim()};
  if(kind==='link') payload.url=$('url').value.trim();
  if(['link','task','project'].includes(kind)) payload.description=content;
  save(payload);
};
init();
