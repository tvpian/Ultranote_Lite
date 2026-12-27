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
    return {...(frame.result||page),tabId:tab.id};
  }catch{
    // PDF viewers may expose a URL but restrict page scripts.
    return {...page,tabId:tab.id};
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
  $('annotation').oninput=()=>{
    $('annotation').dataset.edited='1';
    delete $('annotation').dataset.markdown;
  };
  seconds=Number(page.seconds);
  if(youtube && Number.isSafeInteger(seconds) && seconds>0 && seconds<86400 &&
     (url.searchParams.has('v') || url.hostname==='youtu.be' || /^\/(shorts|live|embed)\//.test(url.pathname))){
    const time=new Date(seconds*1000).toISOString().slice(seconds>=3600?11:14,19);
    $('moment').hidden=false;
    $('moment').querySelector('span').textContent='Start at '+time;
  }
  if(!extension) $('quick').hidden=false;
  $('toggle').hidden=!extension;
  $('close').hidden=extension;
}

// Keep drafts inside the Chrome session, scoped to the originating tab,
// server and URL. Never put passages in a URL or persist them to disk.
let host, tabId, draftKey, pinned=false, picture, savedCount=0, readingImage=false;
const input=$('annotation'), route=$('route'), noteButton=buttons.find(b=>b.dataset.place==='note');
const store=()=>chrome.storage.session;
const scratch=()=>({title:$('headline').value,text:input.value,markdown:input.dataset.markdown,
  resume:$('resume').checked,seconds,picture,include:$('includeLink').checked,route:route.value,label:route.selectedOptions[0]?.text,
  name:$('newNote').value,pending});
function renderEntry(){
  $('figure').hidden=!picture;
  if(picture){
    const img=$('figure').querySelector('img');
    if(img.src!==picture) img.src=picture;
  }
  else $('figure').querySelector('img').removeAttribute('src');
  $('newNote').hidden=route.value!=='@new';
  $('linkSource').hidden=!source||route.value==='@page';
  if(route.value!=='@page'&&source) $('linkSource').lastChild.textContent='Include link to '+source.hostname;
  if(source) $('quick').querySelector('.source').hidden=route.value!=='@page'&&!$('includeLink').checked;
  $('clearEntry').hidden=!input.value&&!picture&&!pending;
  noteButton.querySelector('strong').textContent=route.value==='@new'?'Create study note':
    route.value==='@page'?'Save to page’s study note':'Add to study note';
  for(const b of buttons) if(b!==noteButton) b.hidden=!source||!!picture||(route.value!=='@page'&&!$('includeLink').checked);
}
async function remember(){
  renderEntry();
  if(!draftKey) return;
  try {
    await store().set({[draftKey]:scratch()});
    $('draftInfo').textContent='Draft in this browser session';
    return true;
  } catch { $('draftInfo').textContent='Draft too large or storage full. Keep open.'; }
}
function restore(d){
  if(!d) return;
  input.dataset.edited='1';
  $('headline').value=d.title;
  input.value=d.text;
  delete input.dataset.markdown;
  if(d.markdown) input.dataset.markdown=d.markdown;
  if(d.resume){seconds=d.seconds;$('resume').checked=true;showMoment();}
  picture=d.picture;
  $('includeLink').checked=d.include!==false;
  if(![...route.options].some(o=>o.value===d.route)) route.add(new Option(d.label,d.route));
  route.value=d.route;
  $('newNote').value=d.name;
  $('draftInfo').textContent='Draft restored';
  if(d.pending){
    pending=d.pending;
    status('Save unconfirmed. Retry the same save or edit your draft.',true);
    $('retry').hidden=$('editAgain').hidden=false;
    lock(true);
  }
}
function showMoment(){
  $('moment').hidden=false;
  const time=new Date(seconds*1000).toISOString().slice(seconds>=3600?11:14,19);
  $('moment').querySelector('span').textContent='Start at '+time;
}
async function readOriginal(){
  const [frame]=await chrome.scripting.executeScript({target:{tabId},func:studyClipboard,args:[true]});
  const page=frame.result;
  if(page.url.split('#')[0]!==source.href.split('#')[0]) throw Error();
  return page;
}
function appendText(text){
  input.value+=[input.value?'\n\n':'',text].join('');
  input.dispatchEvent(new Event('input'));
  input.focus();
  input.setSelectionRange(input.value.length,input.value.length);
  input.scrollTop=input.scrollHeight;
}
async function editor(page,cfg){
  host=(cfg.un_host||'').replace(/\/+$/,'');
  tabId=page.tabId;
  document.body.classList.toggle('writer',pinned);
  document.querySelector('h1').textContent=pinned?'Study note':'UltraNote';
  $('writing').hidden=$('draftLine').hidden=false;
  $('toggle').hidden=pinned;
  $('toggle').textContent='Advanced';
  $('close').hidden=!pinned;
  $('close').textContent='Close';
  $('detach').hidden=pinned||!store();
  $('blank').hidden=false;
  $('blank').onclick=()=>{
    // A preselected passage is not part of a blank note. Keep typed work.
    if(input.value===String(page.selection||'').trim()&&!input.dataset.edited){
      input.value='';
      delete input.dataset.markdown;
    }
    route.value='@new';
    $('includeLink').checked=false;
    $('resume').checked=false;
    $('newNote').value='';
    remember();
    $('newNote').focus();
  };
  $('quick').querySelector('.source').hidden=!source;
  input.placeholder='Write a thought, paste text or a screenshot…';
  input.setAttribute('aria-label','Study note or selection');
  if(source) route.add(new Option('This page · group highlights by source','@page'));
  route.add(new Option('Today’s study highlights',''));
  route.add(new Option('＋ New study note…','@new'));
  if(!source) status('No shareable page here. Write or paste directly into a study note.');
  $('draftInfo').textContent=source?'Source link included':'No source link';
  if(store()){
    draftKey='entry:'+JSON.stringify([host,tabId,source?.href]);
    const data=await store().get(draftKey);
    if(data[draftKey]) restore(data[draftKey]);
  }
  renderEntry();
  // Loading recent destinations must never hold up a quick capture.
  if(host) fetch(host+'/api/study-notes',{credentials:'include',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(6000)})
    .then(r=>r.ok?r.json():Promise.reject()).then(({notes})=>{
      const group=document.createElement('optgroup');
      group.label='Recent study notes';
      for(const n of notes) if(n.id!==route.value) group.append(new Option(n.title||'Untitled',n.id));
      if(group.children.length) route.append(group);
    }).catch(()=>{if(!pending&&!input.value) $('draftInfo').textContent='Recent notes unavailable';});
  $('detach').onclick=async()=>{
    try{
      if(readingImage||!await remember()) return;
      const key='write-'+crypto.randomUUID();
      // Pass only source metadata. The active draft already holds the selection.
      await store().set({[key]:{page:{url:source?.href,title:$('headline').value,tabId,seconds},host}});
      const url=chrome.runtime.getURL('popup.html')+'#'+key;
      await chrome.windows.create({url,type:'popup',width:448,height:668});
      window.close();
    }catch{status('Could not open the writing window. Your text is still here.',true);}
  };
  $('insert').hidden=!pinned||!source;
  $('insert').onclick=async()=>{
    try{
      const p=await readOriginal();
      if(!p.selection) return status('Highlight text on the original page first.');
      appendText(p.markdown||p.selection);
    }catch{status('Original page unavailable. Paste the passage here instead.',true);}
  };
  $('stamp').hidden=!source||!/^(?:[\w-]+\.)?(?:youtube\.com|youtu\.be)$/.test(source.hostname);
  $('stamp').onclick=async()=>{
    try{
      const p=await readOriginal();
      if(!Number.isInteger(p.seconds)||p.seconds<0||p.seconds>=86400) throw Error();
      $('includeLink').checked=true;
      seconds=p.seconds;
      showMoment();
      $('resume').checked=true;
      remember();
      input.focus();
    }catch{status('Could not read the video time. Check the original tab.',true);}
  };
  $('removeImage').onclick=()=>{picture=undefined;remember();};
  $('clearEntry').onclick=()=>{
    input.value='';delete input.dataset.markdown;picture=undefined;
    remember();input.focus();
  };
  input.onpaste=async e=>{
    const data=e.clipboardData;
    if(!data.files.length){
      // Preserve formatted tables, code and links as editable Markdown.
      const html=data.getData('text/html');
      const raw=data.getData('text/plain');
      if(html&&raw){
        try{
          const md=StudyClipboard.rich(html,raw,source?.href);
          if(md&&md!==raw.trim()){
            e.preventDefault();
            input.setRangeText(md,input.selectionStart,input.selectionEnd,'end');
            input.dispatchEvent(new Event('input'));
          }
        }catch{} // Browser plain-text paste remains available.
      }
      return;
    }
    e.preventDefault();
    if(picture||readingImage) return status('Save or remove the current image first.',true);
    readingImage=true;
    try{
      const copy=await StudyClipboard.fromPaste(data);
      if(copy.image) picture=copy.image;
      else if(copy.text) appendText(copy.text);
      else throw Error('Paste a screenshot or text.');
      remember();
    }catch(err){status(err.message,true);}
    finally{readingImage=false;}
  };
  $('quick').addEventListener('input',()=>{
    if(!busy&&!pending){status('');$('login').hidden=true;remember();}
  });
  route.onchange=()=>{remember();if(route.value==='@new') $('newNote').focus();};
  $('editAgain').onclick=()=>{
    pending=null;
    $('retry').hidden=$('editAgain').hidden=true;
    lock(false);remember();input.focus();
    status('Check UltraNote before sending an edited copy.',true);
  };
  if(!cfg.un_token) $('manualInfo').textContent='Separate records require an Agent API token. For regular notes, go back to Study note.';
  $('quick').hidden=false;
  if(!pending) input.focus();
}
function studyRequest(){
  const text=input.value.trim();
  if(route.value==='@page') return {...request('note'),image:picture||undefined};
  if(!text&&!picture) return status('Write something or paste a screenshot first.',true);
  const payload={...captureRequest('study'),text:input.dataset.markdown||text,image:picture||undefined};
  if(route.value==='@new'){
    payload.studyTitle=$('newNote').value.trim();
    if(!payload.studyTitle){$('newNote').focus();return status('Name your new study note.',true);}
  }else if(route.value) payload.studyId=route.value;
  if(source&&$('includeLink').checked){
    const clip=request('note').clip;
    const label=clip.title.replace(/[\[\]\\]/g,' ')||source.hostname;
    payload.text=[clip.note,'['+label+']('+clip.url.replace(/\)/g,'%29')+')'].filter(Boolean).join('\n\n');
  }
  return payload;
}
async function finishEntry(result,message){
  if(pinned){
    const item=document.createElement('p'), title=document.createElement('small');
    title.textContent=new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})+' · '+
      (route.value==='@page'?$('headline').value:route.value==='@new'?$('newNote').value:route.selectedOptions[0].text);
    item.append(title, input.value || (picture?'Screenshot':'Source link'));
    $('entries').prepend(item);
    $('entries').scrollTop=0;
    $('trail').hidden=false;
  }
  input.value='';
  delete input.dataset.markdown;
  picture=undefined;
  $('resume').checked=false;
  if(pinned) $('moment').hidden=true;
  if(result.studyId&&route.value==='@new'){
    route.add(new Option($('newNote').value.trim(),result.studyId));
    route.value=result.studyId;
    $('newNote').value='';
  }
  if(draftKey) await store().remove(draftKey).catch(()=>{});
  renderEntry();
  if(!pinned) return;
  $('draftInfo').textContent=++savedCount+' saved in this window';
  status('✓ '+message+StudyClipboard.result(result.ocr));
}

async function init(){
  document.body.classList.toggle('extension',extension);
  document.body.classList.toggle('embedded',extension&&window.top!==window);
  if(extension && chrome.sidePanel?.open && window.top===window){
    chrome.windows.getCurrent().then(w=>{
      $('openPanel').hidden=false;
      $('openPanel').onclick=()=>chrome.sidePanel.open({windowId:w.id}).then(()=>window.close(),
        ()=>status('Choose UltraNote Capture in Chrome’s side panel menu.',true));
    });
  }
  $('openOptions').hidden=!extension;
  $('openOptions').onclick=()=>chrome.runtime.openOptionsPage();
  let page={}, cfg;
  if(extension){
    cfg=await chrome.storage.local.get(['un_host','un_token']);
    const key=location.hash.slice(1);
    pinned=key.startsWith('write-');
    if(pinned){
      const launch=(await store().get(key))[key];
      if(!launch||launch.host!==(cfg.un_host||'').replace(/\/+$/,'')){
        return status('Reopen the writer from UltraNote Capture.',true);
      }
      page=launch.page;
    }else page=await activePage().catch(()=>({}));
  }else page=bookmark();
  try{displayPage(page);}catch{source=null;}
  if(extension){
    await editor(page,cfg);
    if(store()){
      const key='manual:'+JSON.stringify([host,tabId,source?.href]);
      const fields=['kind','title','content','url','tags','notebook','project'];
      const draft=(await store().get(key))[key];
      if(draft){
        for(const id of fields) $(id).value=draft[id];
        $('kind').onchange();
      }
      $('manual').oninput=()=>store().set({[key]:Object.fromEntries(fields.map(id=>[id,$(id).value]))})
        .catch(()=>status('Could not keep this draft. Leave the window open.',true));
      $('manual').dataset.key=key;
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
    if(!host) status('Connect your UltraNote server in Settings first.',true);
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
  if(extension) return chrome.runtime.sendMessage({type:'un-capture',payload,expectedHost:host});
  const response=await fetch('/api/capture',{method:'POST',redirect:'error',
    headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},
    body:JSON.stringify(payload),signal:AbortSignal.timeout(12000)});
  if(response.status===401) return {login:true,error:'Sign in, then retry here.'};
  const body=await response.json();
  if(!response.ok||!body.ok) return {error:body.error||'Save failed. Try again.'};
  return body;
}

function lock(value){
  for(const el of document.querySelectorAll('main input,main select,main textarea,main button:not(#openOptions,#retry,#close,#editAgain)')){
    el.disabled=value;
  }
  $('close').disabled=$('editAgain').disabled=$('retry').disabled=busy;
  $('url').disabled=value||$('kind').value!=='link';
}

async function save(payload){
  if(busy||!payload) return;
  if(readingImage) return status('Wait for the screenshot preview, then save.',true);
  if(extension&&!host) return status('Connect your UltraNote server in Settings first.',true);
  const quickSave=extension&&payload.kind==='web-clip';
  if(payload.clip?.note.length>100000) return status('Shorten the selection to 100,000 characters or less.',true);
  busy=true;
  pending=null;
  $('editAgain').hidden=$('retry').hidden=$('login').hidden=true;
  lock(true);
  if(quickSave&&draftKey){
    pending=payload;
    await remember();
    pending=null;
  }
  status(payload.image?'Saving image and checking for text…':'Saving…');
  try{
    const result=await submit(payload);
    if(!result?.ok){
      if(result?.unconfirmed) throw Error();
      if(quickSave) await remember();
      if(result?.login){
        $('login').hidden=false;
        if(extension&&(store()||pinned||!payload.clip||payload.image)){
          $('login').textContent='Sign in, then retry here';
          $('login').href=result.host+'/login';
          result.error='Sign in, then return to save this draft.';
        }else if(extension){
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
      if(quickSave) await remember();
      status('Already in Reading. Choose Study note to collect highlights from this source.');
      return;
    }
    if(payload.kind!=='web-clip'){
      status('Saved · '+(result.record.title||result.record.name||'Untitled'));
      $('content').value=$('title').value='';
      if(store()) await store().remove($('manual').dataset.key);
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
    const label=payload.dest==='study'?'Study note':buttons.find(b=>b.dataset.place===payload.dest).querySelector('strong').textContent;
    if(quickSave){
      const message=({created:'Study note created',appended:'Added to Study note',existing:'Already in Study note'})[result.study]||'Saved to '+label;
      await finishEntry(result,message);
      if(pinned) return;
      $('blank').hidden=$('detach').hidden=$('gateway').hidden=true;
    }
    $('quick').hidden=$('toggle').hidden=$('openOptions').hidden=$('studySession').hidden=true;
    $('close').hidden=false;
    $('close').textContent='Close';
    document.body.classList.add('saved');
    const study={created:'Study note created',appended:'Added to Study note',existing:'Already in Study note'};
    status('✓ '+(study[result.study]||'Saved to '+label));
    if(extension&&window.top!==window) $('close').onclick=()=>location.reload();
    else setTimeout(()=>window.close(),950);
  }catch{
    if(payload.kind==='web-clip'){
      pending=payload;
      if(extension){$('editAgain').hidden=false;await remember();}
      $('retry').hidden=false;
      status('Save unconfirmed. Check your connection and retry.',true);
    }else status('Save unconfirmed. Check UltraNote before sending again.',true);
  }finally{
    busy=false;
    lock(!!pending);
    if(pinned&&!pending) input.focus();
    if(pasteSession?.active&&!pending) $('passage').focus();
  }
}

$('close').onclick=()=>window.close();
$('retry').onclick=()=>save(pending);
for(const b of buttons) b.onclick=()=>save(extension&&b===noteButton?studyRequest():request(b.dataset.place));
document.addEventListener('keydown',e=>{
  if(extension&&!e.isComposing&&(!$('quick').hidden||!$('manual').hidden)&&e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!busy&&!pending){
    e.preventDefault();
    if($('manual').hidden) noteButton.click();else $('manual').requestSubmit();
  }
  if(e.key==='Escape'&&!busy) window.close();
});

// Manual sends stay separate so a pasted draft never includes the active
// tab's URL or selected text unless the user explicitly asks for it.
$('toggle').onclick=()=>{
  $('quick').hidden=!$('quick').hidden;
  $('manual').hidden=!$('quick').hidden;
  $('blank').hidden=$('detach').hidden=!$('manual').hidden;
  if(!store()) $('detach').hidden=true;
  $('login').hidden=true;
  $('toggle').textContent=$('manual').hidden?'Advanced':'← Study note';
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
  $('manual').oninput?.();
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
