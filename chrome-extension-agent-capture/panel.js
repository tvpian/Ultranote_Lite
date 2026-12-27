'use strict';
const $=id=>document.getElementById(id);
const draftFields=['title','kind','book'];
let host, draftKey, current, dirty=false, sourceMode=false, saving=false, loading=false;
let listSeq=0, offset=0, cursor=null, linkRange=null, importing=false;
let media=[];
const rich=$('rich'),raw=$('raw');
const reqId=()=>crypto.randomUUID().replaceAll('-','');
function say(message='',error=false){
  $('feedback').textContent=message;
  $('feedback').classList.toggle('error',error);
}
async function api(path,body){
  const cfg=await chrome.storage.local.get('un_host');
  if(!host||host!==(cfg.un_host||'').replace(/\/+$/,'')) throw Error('Check the server in Settings, then reopen the panel.');
  let res;
  try{
    res=await fetch(host+path,{credentials:'include',redirect:'error',cache:'no-store',
      signal:AbortSignal.timeout(25000),
      ...(body?{method:'POST',headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},body:JSON.stringify(body)}:{})});
  }catch{throw Error('Server unreachable. Check your connection and retry.');}
  if(res.status===401){
    $('login').hidden=false;
    throw Error('Sign in, then retry here.');
  }
  $('login').hidden=true;
  if(!res.ok){
    const data=await res.json().catch(()=>null);
    throw Object.assign(Error(data?.error||'Request failed ('+res.status+').'),{status:res.status});
  }
  return res;
}
const action=async(name,input)=>(await api('/api/actions/'+name,input)).json();
function run(fn){
  return async(...args)=>{try{await fn(...args);}catch(err){say(err.message,true);}};
}
const icons={
  back:'M20 12H4m7-7-7 7 7 7',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
  more:'M5 12h.1M12 12h.1M19 12h.1',
  pen:'M15 5l4 4M4 20l5-1L21 7a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L5 15Z',
  bookmark:'M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16l-6-4Z',
  image:'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM3 17l5-5 4 4 5-6 4 4M10 8a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z',
  chat:'M5 4h14q2 0 2 2v10q0 2-2 2H9l-6 4V6q0-2 2-2ZM8 9h8m-8 4h5',
  quote:'M4 7h6v6q0 4-5 5l2-5H4Zm11 0h6v6q0 4-5 5l2-5h-3Z',
  note:'M5 3h10l4 4v14H5ZM9 11h6m-6 4h4',
  daily:'M3 6h18v15H3ZM7 3v5m10-5v5M3 11h18M8 16h2',
  idea:'M9 21h6m0-4H9c0-4-4-4-4-8a7 7 0 1 1 14 0c0 4-4 4-4 8Z',
  check:'M20 12v8H4V4h12m-8 7 4 4 9-10',
  inbox:'M3 13l4-9h10l4 9v7H3ZM3 13h6l1 3h4l1-3h6'
};
function icon(name){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS(svg.namespaceURI,'path');
  path.setAttribute('d',icons[name]||icons.note);
  if(name==='more')path.setAttribute('stroke-width','3.5');
  svg.append(path);
  return svg;
}
let screen='home',pageClip,previous='home',pendingClip,searching=false;
function view(id){
  screen=id;
  document.body.dataset.screen=id;
  $('access').hidden=true;
  $('menu').open=false;
  const home=id==='home';
  $('back').hidden=home;
  $('logo').toggleAttribute('hidden',!home);
  $('discardCheck').hidden=true;
  $('search').hidden=!home;
  $('heading').textContent=home?'UltraNote':id==='capture'?'Save page':id==='search'?'Find a note':current?.id?'Edit note':'New note';
  $('list').hidden=!home&&id!=='search';
  $('find').hidden=id!=='search';
  $('edit').hidden=id!=='edit'&&(!home||dirty);
  $('shortcuts').hidden=!home&&id!=='edit';
  $('import').lastChild.textContent=dirty||current?.id?'Add chat':'Import chat';
  $('resume').hidden=!home||!dirty;
  $('resume').querySelector('span').textContent=$('title').value||'Unfinished note';
  $('capture').hidden=id!=='capture';
  $('discard').hidden=!dirty||id==='capture';
  $('refresh').hidden=$('list').hidden;
  if($('list').hidden)listSeq++;
  say();
}
function beginWriting(){
  if(screen==='home'&&!dirty) view('edit');
}
function toggleTools(show){
  $('tools').hidden=!show;
  $('format').setAttribute('aria-expanded',String(show));
  if(!show)$('urlForm').hidden=true;
}
async function home(){
  if(saving||loading||importing)return;
  if(!dirty)display();
  searching=false;
  $('query').value=$('filter').value='';
  await list();
}
function dateLabel(value){
  if(!value)return '';
  const d=new Date(value),now=new Date();
  if(!Number.isFinite(d.getTime()))return '';
  if(d.toDateString()===now.toDateString())return d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
  return d.toLocaleDateString([],{month:'short',day:'numeric',...(d.getFullYear()!==now.getFullYear()?{year:'numeric'}:{})});
}
// Save a URL independently of the writing draft. Read the source only on click.
async function showPage(){
  if(saving||importing||loading)return;
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
  if(!tab?.id)throw Error('Open the page you want to save.');
  let page=tab;
  try{
    const [frame]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>({
      url:location.href,title:document.title,selection:String(getSelection()||''),
      seconds:Math.floor(document.querySelector('video')?.currentTime||0)
    })});
    if(frame?.result?.url)page=frame.result;
  }catch{} // PDF and other viewers can still expose a shareable address.
  let url;
  try{url=new URL(page.url);}catch{}
  if(!url||!['http:','https:'].includes(url.protocol)||url.username||url.password)
    throw Error('Open the webpage and click the UltraNote toolbar icon to give access to this tab.');
  previous=screen;
  view('capture');
  const video=/^(?:(?:www\.|m\.|music\.)?youtube\.com|youtu\.be)$/.test(url.hostname);
  const title=video?page.title?.replace(/^\((?!(?:19|20)\d{2}\))\d[\d,]*\+?\)\s+/,'').replace(/ - YouTube$/i,''):page.title;
  $('domain').textContent=url.hostname;
  $('headline').value=(title||url.hostname).slice(0,500);
  $('caption').value=page.selection||'';
  $('time').checked=false;
  $('timeRow').hidden=!video||!(page.seconds>0&&page.seconds<86400);
  if(!$('timeRow').hidden)$('timeRow').querySelector('span').textContent='Start at '+new Date(page.seconds*1000).toISOString().slice(page.seconds>=3600?11:14,19);
  pageClip={url,seconds:page.seconds};
  pendingClip=null;
}
async function filePage(button){
  if(saving||!pageClip)return;
  const dest=button.dataset.place;
  const url=new URL(pageClip.url);
  if($('time').checked){url.searchParams.delete('start');url.searchParams.set('t',pageClip.seconds+'s');}
  const clip={url:url.href,title:$('headline').value.trim(),note:$('caption').value.trim()};
  const key=JSON.stringify([dest,clip]);
  if(pendingClip?.key!==key){
    const now=new Date();
    const day=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
    pendingClip={key,body:{requestId:reqId(),day,dest,clip}};
  }
  freeze(true);
  say('Saving…');
  try{
    const result=await (await api('/api/capture',pendingClip.body)).json();
    if(!result.ok)throw Error('Save unconfirmed. Choose the same destination to retry.');
    pendingClip=null;
    if(previous==='home')await list();else view('edit');
    say(result.duplicate?'Already in Reading':result.study==='existing'?'Already in the study note':'Saved to '+button.querySelector('span').firstChild.textContent);
  }finally{freeze(false);}
}
function editable(){
  if(saving||loading||importing){say('Wait for the current operation to finish.',true);return false;}
  if(dirty){view('edit');say('Save your draft or choose ⋯ → Discard draft first.',true);return false;}
  return true;
}
async function list(next=false){
  view(searching?'search':'home');
  const serial=++listSeq;
  const filter=$('filter').value;
  if(!next){offset=0;$('results').replaceChildren();$('count').textContent='Finding notes…';}
  $('more').hidden=true;
  const res=await action('records_list',{collection:'notes',query:$('query').value,limit:25,offset,
    ...(filter.startsWith('#')?{tag:filter.slice(1)}:filter?{type:filter}:{})});
  if(serial!==listSeq) return;
  for(const item of res.items){
    const row=document.createElement('button'),name=document.createElement('strong'),meta=document.createElement('small');
    name.textContent=item.title||'Untitled';
    meta.textContent=dateLabel(item.updatedAt);
    row.title=name.textContent;
    row.append(icon(item.type));
    row.append(name,meta);
    row.onclick=run(()=>openNote(item.id));
    $('results').append(row);
  }
  offset+=res.items.length;
  $('count').textContent=searching?res.total+(res.total===1?' result':' results'):'Recent notes';
  if(!res.total)$('results').textContent=searching?'No matches. Try a different word.':'Your saved notes will appear here.';
  $('more').hidden=offset>=res.total;
}
async function openNote(id){
  if(!editable()) return;
  loading=true;
  try{
    const {record,version}=await action('record_get',{collection:'notes',id});
    if(record.deletedAt) throw Error('This note was moved to Trash.');
    display({id,version,kind:record.type||'note',title:record.title||'',content:record.content||''});
  }finally{loading=false;}
}
function release(){for(const url of media) URL.revokeObjectURL(url);media=[];}
function figure(path,alt='Image'){
  const img=document.createElement('img');
  img.alt=alt;img.dataset.path=path;
  if(NoteFormat.local.test(path)) api(path).then(async res=>{
    if(!/^image\/(png|jpeg|gif|webp|avif)(;|$)/i.test(res.headers.get('Content-Type'))) throw Error();
    const bytes=await res.blob();
    if(img.isConnected){const url=URL.createObjectURL(bytes);media.push(url);img.src=url;}
  }).catch(()=>{img.alt='Image unavailable · '+alt;});
  return img;
}
function content(){return sourceMode?raw.value:NoteFormat.read(rich);}
function mode(useRaw,value){
  release();cursor=linkRange=null;
  $('urlForm').hidden=true;
  sourceMode=useRaw;
  $('mode').textContent=useRaw?'Rich':'MD';
  $('mode').title=useRaw?'Return to rich editor':'Edit Markdown';
  rich.hidden=useRaw;raw.hidden=!useRaw;
  if(useRaw) raw.value=value;else NoteFormat.render(rich,value,figure);

}
function stats(){
  const n=content().match(/\S+/g)?.length||0;
  $('state').title=n+' word'+(n===1?'':'s');
}
function display(note={},restore=false,keepBody=false){
  current={...note,requestId:note.requestId||reqId()};
  dirty=restore;
  view('edit');
  $('includeRow').hidden=!note.chatUrl&&!note.appendUrl;
  $('include').checked=!!note.source||!!note.includeAppend;
  $('title').value=note.title||'';
  $('kind').hidden=!!note.id;
  $('kind').value=note.kind||'note';
  $('type').hidden=!note.id;
  $('type').textContent=note.kind==='daily'?'Daily note · journal unchanged':note.kind||'Note';
  $('book').hidden=true;
  $('conflict').hidden=$('comparison').hidden=true;
  const body=note.content||'';
  if(!keepBody){
    mode(note.sourceMode??NoteFormat.complex(body),body);
    toggleTools(sourceMode);
  }
  $('state').textContent=restore?'Draft restored':note.id?'Saved':'';
  $('save').textContent='Save';
  stats();
  if(!note.id&&note.kind==='page') run(books)(note.book);
  if(sourceMode&&!keepBody) say('Markdown mode · Formatting works here too.');

}
async function books(id){
  const menu=$('book');
  menu.hidden=$('kind').value!=='page';
  if(menu.hidden) return;
  menu.replaceChildren(new Option('Choose notebook',''));
  let start=0;
  do{
    const data=await action('records_list',{collection:'notebooks',offset:start,limit:100});
    for(const item of data.items) menu.add(new Option(item.title,item.id));
    start+=data.items.length;
    if(start>=data.total||!data.items.length) break;
  }while(true);
  if(id) menu.value=id;
}
function snapshot(){
  const note={...current,content:content(),sourceMode,includeAppend:$('include').checked};
  for(const key of draftFields) if(!$(key).hidden) note[key]=$(key).value;
  return note;
}
function changed(){
  beginWriting();
  dirty=true;stats();
  $('import').lastChild.textContent='Add chat';
  $('discardCheck').hidden=true;
  $('discard').hidden=false;
  $('state').textContent='Draft';
  if(!$('feedback').classList.contains('error'))say();
  const entry=snapshot();
  if(current.attempt && current.attempt!==JSON.stringify([entry.title,entry.content,entry.kind,entry.book])){
    current.requestId=entry.requestId=reqId();
    delete current.attempt;delete entry.attempt;
  }
  chrome.storage.session.set({[draftKey]:entry}).catch(()=>say('Draft storage full. Keep this panel open until saved.',true));
}
function freeze(on){
  saving=on;
  if(rich.isContentEditable===on) rich.contentEditable=String(!on);
  for(const el of document.querySelectorAll('#edit input,#edit button,#edit select,#edit textarea,header button,#shortcuts button,#capture button,#capture textarea,#capture input')) el.disabled=on;

}
async function save(asCopy=false){
  if(!current||saving||loading||importing) return;
  const entry=snapshot();
  const reference=entry.appendUrl&&$('include').checked?'\n\n[Conversation]('+entry.appendUrl.replace(/\)/g,'%29')+')':'';
  const body=entry.content+reference;
  const title=entry.title.trim().replace(/[\r\n]+/g,' ')||body.trim().split('\n')[0].replace(/^#+\s*/,'').replace(/!\[.*?\]\(.*?\)/g,'Image').replace(/[*_`]/g,'').slice(0,90)||'Untitled';

  if(!current.id&&!body.trim()) return say('Write something before saving.',true);
  if(body.length>(entry.id&&!asCopy?1000000:500000)) return say('Split this long note into smaller sections first.',true);
  if(!entry.id&&entry.kind==='page'&&!entry.book) return say('Choose a notebook.',true);
  if(!dirty&&!asCopy&&entry.id) return say('Already saved.');
  const field=sourceMode?raw:rich;
  const editing=document.activeElement===field;
  const scroll=field.scrollTop;
  const range=sourceMode?[raw.selectionStart,raw.selectionEnd]:cursor?.cloneRange();
  let resume=false;
  freeze(true);
  $('state').textContent='Saving…';
  try{
    let saved;
    if(entry.id&&!asCopy){
      try{
        saved=await action('notes_update',{id:entry.id,version:entry.version,changes:{title,content:body}});
      }catch(err){
        if(err.status!==409) throw err;
        const latest=await action('record_get',{collection:'notes',id:entry.id});
        if(latest.record.deletedAt||latest.record.title!==title||latest.record.content!==body) throw err;
        saved=latest;
      }
    }else{
      const kind=asCopy?'note':entry.kind;
      const label=asCopy?title.slice(0,490)+' (copy)':title;
      current.attempt=JSON.stringify([entry.title,entry.content,entry.kind,entry.book]);
      changed();
      const result=await action('save_chat',{requestId:entry.requestId,destination:kind,title:label,text:body,
        provider:entry.provider||'UltraNote',...(entry.source?{source:entry.source}:{}),
        ...(kind==='page'?{notebookId:entry.book}:{})});
      if(!result.ok) throw Error('Save not confirmed. Retry the same draft.');
      if(!['project','task'].includes(kind)) saved=await action('record_get',{collection:'notes',id:result.id});
    }
    await chrome.storage.session.remove(draftKey);
    dirty=false;
    if(saved){
      const r=saved.record;
      resume=r.content===entry.content;
      display({id:r.id,version:saved.version,title:r.title,kind:r.type,content:r.content,sourceMode},false,resume);
      $('state').textContent='Saved';
    }else{display();say('Saved to '+(entry.kind==='task'?'Tasks':'Projects')+' · '+title);}
  }catch(err){
    $('state').textContent='Unsaved';
    if(err.status===409||err.status===404){
      $('conflict').hidden=false;
      $('reason').textContent=err.message;
      $('reload').hidden=!current.id;
    }
    throw err;
  }finally{
    freeze(false);
    if(resume&&editing){
      if(sourceMode){raw.focus();raw.setSelectionRange(...range);}
      else{cursor=range;focusCursor();}
      field.scrollTop=scroll;
    }
  }
}

// Only access the active tab on an explicit import. Never crawl history,
// follow embedded links, or read cookies, hidden form values or page storage.
function pageText(all,expectedSite){
  if(expectedSite && location.origin!==expectedSite) return {wrongSite:true};
  const provider={'chatgpt.com':'ChatGPT','chat.openai.com':'ChatGPT','claude.ai':'Claude','gemini.google.com':'Gemini'}[location.hostname];
  const selection=String(window.getSelection()||'').trim();
  const rows=[];
  if(all&&provider){
    const selectors={
      ChatGPT:'[data-message-author-role="user"],[data-message-author-role="assistant"]',
      Claude:'[data-testid="user-message"],.font-claude-response,[data-testid="assistant-message"]',
      Gemini:'user-query,model-response'
    };
    const selector=selectors[provider];
    for(const el of document.querySelectorAll(selector)){
      if(el.parentElement?.closest(selector)||el.closest('[hidden],[aria-hidden=true]')||!el.getClientRects().length) continue;
      const user=el.matches('[data-message-author-role="user"],[data-testid="user-message"],user-query');
      const body=el.innerText.trim();
      if(body) rows.push('## '+(user?'You':provider)+'\n\n'+body);
    }
  }
  return {provider:provider||'Other',source:provider?location.origin+location.pathname:'',
    title:document.title.slice(0,500),text:all?rows.join('\n\n'):selection,count:rows.length};
}
const sites=[
  ['ChatGPT','https://chatgpt.com'],
  ['Claude','https://claude.ai'],
  ['Gemini','https://gemini.google.com']
];
function offerAccess(tab,all,editor){
  // Without tabs permission, Chrome deliberately hides a tab's URL. Let the
  // reader choose one optional host rather than requesting browsing history.
  const choices=sites.filter(([,site])=>!tab.url||tab.url.startsWith(site+'/'));
  if(!choices.length) return false;
  $('sites').replaceChildren();
  for(const [label,site] of choices){
    const button=document.createElement('button');
    button.className='accent';
    button.textContent='Allow '+label;
    button.title=site;
    button.onclick=run(async()=>{
      // Request directly inside the click so Chrome retains user activation.
      let allowed;
      try{allowed=await chrome.permissions.request({origins:[site+'/*']});}
      catch{throw Error('Chrome blocked the request. Check extension site access or paste the text.');}
      if(!allowed) return say('Access declined. Paste the text or choose a site to retry.',true);
      if($('access').hidden||!button.isConnected) return;
      $('access').hidden=true;
      const expected={id:tab.id,site};
      if(editor) await insertSelection(expected);
      else await importText(all,expected);
    });
    $('sites').append(button);
  }
  $('access').hidden=false;
  return true;
}
async function readPage(all,expected){
  $('access').hidden=true;
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
  if(!tab?.id) throw Error('Open a chat or webpage in this browser window.');
  if(expected&&(tab.id!==expected.id||!tab.url?.startsWith(expected.site+'/')))
    throw Error('The active tab does not match the approved site. Return to the chat and retry.');
  if(tab.url&&!/^https?:/.test(tab.url))
    throw Error('Chrome restricts access to this tab. Open the chat in a regular browser tab or paste text.');
  let frame;
  try{
    [frame]=await chrome.scripting.executeScript({
      target:{tabId:tab.id},func:pageText,args:[all,expected?.site||null]
    });
  }catch(err){
    if(/no tab|frame .*removed|tab .*closed/i.test(err.message)) throw Error('The page changed. Wait for it to load and retry.');
    if(!expected&&/cannot access|permission|not allowed|access denied/i.test(err.message)){
      if(offerAccess(tab,all,!all)) throw Error('Choose the active chat site below to retry.');
      throw Error('Click UltraNote in the toolbar on this webpage, then retry or paste the text.');
    }
    throw Error('Chrome could not read this page. Check site access, refresh the tab or paste text.');
  }
  const result=frame?.result;
  if(!result||result.wrongSite) throw Error('Page changed or unavailable. Return to your chat and retry.');
  if(!result.text) throw Error(all?'No messages found. Select the passage or paste it here.':'Select some text on the page first.');
  if(result.text.length>500000) throw Error('Choose a shorter excerpt, up to 500,000 characters.');
  return result;
}
async function insertSelection(expected){
  const note=current;
  const result=await readPage(false,expected);
  if(note===current&&!$('edit').hidden&&!saving){
    beginWriting();
    insert(result.text);
    say('Selection added. Save when ready.');
  }
}
async function importText(all,expected){
  if(importing||saving||loading)return;
  importing=true;
  const original=current;
  const append=dirty||current?.id;
  try{
    const chat=await readPage(all,expected);
    if(current!==original||saving)return;
    if(append||dirty){
      if(content().includes(chat.text))return say('This conversation is already in the note.');
      const combined=[content(),chat.text].filter(Boolean).join('\n\n---\n\n');
      view('edit');
      mode(sourceMode,combined);
      const field=sourceMode?raw:rich;
      field.scrollTop=field.scrollHeight;
      current.appendUrl=chat.source;
      $('includeRow').hidden=!chat.source;
      $('include').checked=false;
    }else{
      display({title:chat.title,provider:chat.provider,content:chat.text,chatUrl:chat.source});
    }
    changed();
    say(chat.count+' loaded messages · Review before saving.');
  }finally{importing=false;}
}
function rememberCursor(){
  const sel=window.getSelection();
  if(sel.rangeCount&&rich.contains(sel.anchorNode)&&rich.contains(sel.focusNode)) cursor=sel.getRangeAt(0).cloneRange();
}
function focusCursor(){
  rich.focus();
  if(!cursor||!rich.contains(cursor.startContainer)||!rich.contains(cursor.endContainer)){
    cursor=document.createRange();cursor.selectNodeContents(rich);cursor.collapse(false);
  }
  const sel=window.getSelection();sel.removeAllRanges();sel.addRange(cursor);
}
function insert(text){
  if(sourceMode){
    raw.focus();
    if(!document.execCommand('insertText',false,text))raw.setRangeText(text,raw.selectionStart,raw.selectionEnd,'end');
  }
  else{focusCursor();document.execCommand('insertText',false,text);}
  changed();
}
async function imageFile(file){
  if(!file||saving) return;
  if(!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size>10*1024*1024) throw Error('Choose a PNG, JPEG or WebP up to 10 MB.');
  freeze(true);
  say('Uploading image…');
  try{
    const data=await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('Cannot read this image.'));
      reader.readAsDataURL(file);
    });
    const uploaded=await (await api('/api/attachments',{name:file.name||'Image',type:file.type,data})).json();
    const path='/api/attachments/'+uploaded.id;
    if(!uploaded.ok||!NoteFormat.local.test(path)) throw Error('Image upload not confirmed.');
    freeze(false);
    if(sourceMode) insert('![Image]('+path+')');
    else{
      focusCursor();
      const img=figure(path);
      cursor.deleteContents();cursor.insertNode(img);cursor.setStartAfter(img);cursor.collapse(true);
      focusCursor();changed();
    }
    say('Image inserted. Save the note to keep the link.');
  }finally{freeze(false);}
}
let plainPaste=false;
function paste(event){
  const data=event.clipboardData;
  if(!data) return;
  event.preventDefault();
  if(data.files.length>1) return say('Insert one image at a time.',true);
  if(data.files.length) return run(imageFile)(data.files[0]);
  const text=data.getData('text/plain');
  if(!text)return;
  if(!plainPaste&&/^https?:\/\/[^\s]+$/i.test(text)){
    if(sourceMode&&raw.selectionStart!==raw.selectionEnd){
      const label=raw.value.slice(raw.selectionStart,raw.selectionEnd);
      return insert('['+label+']('+text+')');
    }
    if(!sourceMode&&cursor&&!cursor.collapsed){
      focusCursor();
      document.execCommand('createLink',false,text);
      return changed();
    }
  }
  insert(text);
}
function formatSource(index){
  const {before,after,ph}=MD_TOOLBAR_ACTIONS[index];
  insertMd(raw,before,after,ph);
}
function wire(){
  raw.addEventListener('keydown',e=>formatEditorKey(e,raw));
  rich.addEventListener('keydown',e=>{
    const index=markdownShortcut(e);
    if(index==null||index===16)return;
    e.preventDefault();
    const command={0:'bold',1:'italic',9:'insertUnorderedList',10:'insertOrderedList'}[index];
    if(command)document.execCommand(command);
    else document.execCommand('formatBlock',false,'h'+(index-2));
  });
  $('save').onmousedown=e=>e.preventDefault();
  document.querySelectorAll('[data-icon]').forEach(el=>el.prepend(icon(el.dataset.icon)));
  document.addEventListener('click',e=>{
    if(!e.target.closest('#menu summary'))$('menu').open=false;
  });
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape') $('menu').open=false;
  });
  $('back').onclick=run(async()=>{
    if(screen==='capture'&&previous==='edit')view('edit');
    else await home();
  });
  $('search').onclick=run(async()=>{
    searching=true;
    const request=list();
    $('query').focus();
    await request;
  });
  $('resume').onclick=()=>view('edit');
  $('quick').onclick=run(showPage);
  for(const button of document.querySelectorAll('[data-place]'))button.onclick=run(()=>filePage(button));
  $('settings').onclick=()=>chrome.runtime.openOptionsPage();
  $('import').onclick=run(()=>importText(true));
  $('include').onchange=()=>{
    if(!current.appendUrl)current.source=$('include').checked?current.chatUrl:'';
    changed();
  };
  $('format').onclick=()=>{beginWriting();toggleTools($('tools').hidden);};
  rich.onfocus=beginWriting;
  $('refresh').onclick=$('filter').onchange=run(()=>list());
  $('more').onclick=run(()=>list(true));
  let timer;
  $('query').oninput=()=>{
    clearTimeout(timer);
    timer=setTimeout(()=>{if(!$('list').hidden) run(()=>list())();},250);
  };
  $('save').onclick=run(()=>save());
  $('copy').onclick=run(()=>save(true));
  $('reload').onclick=run(async()=>{
    const {record}=await action('record_get',{collection:'notes',id:current.id});
    $('comparison').textContent=record.title+'\n\n'+record.content;
    $('comparison').hidden=false;
    say('Latest version shown below. Your draft is unchanged.');
  });
  $('discard').onclick=()=>{$('discardCheck').hidden=false;$('keep').focus();};
  $('keep').onclick=()=>$('discardCheck').hidden=true;
  $('removeDraft').onclick=run(async()=>{
    await chrome.storage.session.remove(draftKey);
    dirty=false;current=null;release();await home();
  });
  for(const el of [rich,raw,$('title'),$('kind'),$('book')]) el.oninput=changed;
  $('title').onkeydown=e=>{
    if(e.key==='Enter'&&!e.isComposing){e.preventDefault();(sourceMode?raw:rich).focus();}
  };
  $('kind').onchange=run(()=>books());
  $('mode').onclick=()=>mode(!sourceMode,content());
  $('selection').onclick=run(()=>insertSelection());
  document.addEventListener('selectionchange',rememberCursor);
  for(const button of document.querySelectorAll('[data-cmd]')){
    button.onmousedown=e=>e.preventDefault();
    button.onclick=()=>{
      if(sourceMode)return formatSource({bold:0,italic:1,formatBlock:4,insertUnorderedList:9,insertOrderedList:10}[button.dataset.cmd]);
      focusCursor();
      document.execCommand(button.dataset.cmd,false,button.dataset.cmd==='formatBlock'?'h2':null);
      changed();
    };
  }
  $('link').onclick=()=>{if(sourceMode)return formatSource(11);linkRange=cursor?.cloneRange();$('urlForm').hidden=false;$('url').focus();};
  $('cancelLink').onclick=()=>$('urlForm').hidden=true;
  $('urlForm').onsubmit=e=>{
    e.preventDefault();
    const url=new URL($('url').value);
    if(!['https:','http:'].includes(url.protocol)||url.username||url.password) return say('Use an HTTP or HTTPS link without credentials.',true);
    cursor=linkRange;focusCursor();
    if(cursor.collapsed){
      const anchor=document.createElement('a');
      anchor.href=url.href;
      anchor.textContent=url.hostname;
      cursor.insertNode(anchor);cursor.setStartAfter(anchor);cursor.collapse(true);
      focusCursor();
    }else document.execCommand('createLink',false,url.href);
    $('urlForm').hidden=true;$('url').value='';changed();
  };
  rich.onclick=e=>{if(e.target.closest('a')) e.preventDefault();};
  rich.onpaste=raw.onpaste=paste;
  rich.ondrop=raw.ondrop=e=>{
    e.preventDefault();if(e.dataTransfer.files.length===1)run(imageFile)(e.dataTransfer.files[0]);
    else say('Drop one image, or paste text.',true);
  };
  $('image').onclick=()=>{beginWriting();$('file').click();};
  $('file').onchange=()=>{const file=$('file').files[0];$('file').value='';run(imageFile)(file);};
  document.addEventListener('keydown',e=>{
    if((e.ctrlKey||e.metaKey)&&e.shiftKey&&e.key.toLowerCase()==='v'){
      plainPaste=true;
      setTimeout(()=>{plainPaste=false;},0);
    }
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'&&!$('edit').hidden){
      e.preventDefault();run(()=>save())();
    }
  });
}
run(async()=>{
  const cfg=await chrome.storage.local.get('un_host');
  host=(cfg.un_host||'').replace(/\/+$/,'');
  const win=await chrome.windows.getCurrent();
  draftKey='panel:'+win.id+':'+host;
  $('login').href=host+'/login';
  wire();
  if(!host) return say('Open ⋯ → Settings to connect UltraNote, then reopen this sidebar.',true);
  const draft=(await chrome.storage.session.get(draftKey))[draftKey];
  if(draft) display(draft,true);else await home();
})();
