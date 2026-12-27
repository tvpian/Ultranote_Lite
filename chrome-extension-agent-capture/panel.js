'use strict';
const $=id=>document.getElementById(id);
const draftFields=['title','kind','book'];
let host, draftKey, current, dirty=false, sourceMode=false, saving=false, loading=false;
let listSeq=0, offset=0, cursor=null, linkRange=null, importing=false;
let media=[], chat=null;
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
function view(id){
  $('access').hidden=true;
  for(const [tab,section] of Object.entries({library:'list',writing:'edit',import:'chats',quick:'capture'})){
    $(section).hidden=id!==section;
    $(tab).setAttribute('aria-pressed',String(id===section));
  }
  say();
  if(id!=='list') listSeq++;
}
function editable(){
  if(saving||loading){say('Wait for the current operation to finish.',true);return false;}
  if(dirty){view('edit');say('Save or discard your draft before opening another note.',true);return false;}
  return true;
}
async function list(next=false){
  view('list');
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
    meta.textContent=[item.type||'note',item.updatedAt?new Date(item.updatedAt).toLocaleDateString():''].filter(Boolean).join(' · ');
    row.append(name,meta);
    row.onclick=run(()=>openNote(item.id));
    $('results').append(row);
  }
  offset+=res.items.length;
  $('count').textContent=res.total?res.total+' notes':'No matching notes';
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
  for(const button of document.querySelectorAll('[data-cmd],#link')) button.disabled=useRaw;
}
function stats(){
  const n=content().match(/\S+/g)?.length||0;
  $('words').textContent=n+' word'+(n===1?'':'s');
}
function display(note={},restore=false){
  view('edit');
  current={...note,requestId:note.requestId||reqId()};
  $('title').value=note.title||'';
  $('kind').hidden=!!note.id;
  $('kind').value=note.kind||'note';
  $('type').hidden=!note.id;
  $('type').textContent=note.kind==='daily'?'Daily note · journal unchanged':note.kind||'Note';
  $('book').hidden=true;
  $('conflict').hidden=$('comparison').hidden=true;
  const body=note.content||'';
  mode(note.sourceMode??NoteFormat.complex(body),body);
  dirty=restore;
  $('state').textContent=restore?'Draft restored':note.id?'Saved':'New';
  $('save').textContent=note.id?'Save changes':'Save';
  stats();
  if(!note.id&&note.kind==='page') run(books)(note.book);
  if(sourceMode) say('Complex Markdown opened in source mode. Choose Rich to format.');
  if(!note.title) $('title').focus();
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
  const note={...current,content:content(),sourceMode};
  for(const key of draftFields) if(!$(key).hidden) note[key]=$(key).value;
  return note;
}
function changed(){
  dirty=true;stats();
  $('state').textContent='Unsaved · session draft';
  const entry=snapshot();
  if(current.attempt && current.attempt!==JSON.stringify([entry.title,entry.content,entry.kind,entry.book])){
    current.requestId=entry.requestId=reqId();
    delete current.attempt;delete entry.attempt;
  }
  chrome.storage.session.set({[draftKey]:entry}).catch(()=>say('Draft storage full. Keep this panel open until saved.',true));
}
function freeze(on){
  saving=on;
  rich.contentEditable=String(!on);
  for(const el of document.querySelectorAll('#edit input,#edit button,#edit select,#edit textarea,header button,nav button')) el.disabled=on;
  if(!on&&sourceMode) for(const el of document.querySelectorAll('[data-cmd],#link')) el.disabled=true;
}
async function save(asCopy=false){
  if(!current||saving||loading) return;
  const entry=snapshot(),title=entry.title.trim(),body=entry.content;
  if(!title) return say('Add a title before saving.',true);
  if(!current.id&&!body.trim()) return say('Write something before saving.',true);
  if(body.length>(entry.id&&!asCopy?1000000:500000)) return say('Split this long note into smaller sections first.',true);
  if(!entry.id&&entry.kind==='page'&&!entry.book) return say('Choose a notebook.',true);
  if(!dirty&&!asCopy&&entry.id) return say('Already saved.');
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
      current.attempt=JSON.stringify([entry.title,body,entry.kind,entry.book]);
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
      display({id:r.id,version:saved.version,title:r.title,kind:r.type,content:r.content,sourceMode});
      say('Saved · '+r.title);
    }else{display();say('Saved to '+(entry.kind==='task'?'Tasks':'Projects')+' · '+title);}
  }catch(err){
    $('state').textContent='Unsaved';
    if(err.status===409||err.status===404){
      $('conflict').hidden=false;
      $('reason').textContent=err.message;
      $('reload').hidden=!current.id;
    }
    throw err;
  }finally{freeze(false);}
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
      if(offerAccess(tab,all,!$('edit').hidden)) throw Error('Choose the active chat site below to retry.');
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
  if(note===current&&!$('edit').hidden&&!saving) insert(result.text);
}
async function importText(all,expected){
  if(importing) return;
  if($('transcript').value.trim()&&!confirm('Replace the current preview?')) return;
  importing=true;
  $('transcript').readOnly=true;
  try{
    chat=await readPage(all,expected);
    $('transcript').value=chat.text;
    $('include').checked=false;
    $('include').disabled=!chat.source;
    say((all?chat.count+' message blocks':'Selection')+' · '+chat.provider+' · Review before saving.');
  }finally{importing=false;$('transcript').readOnly=false;}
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
  if(sourceMode){raw.setRangeText(text,raw.selectionStart,raw.selectionEnd,'end');raw.focus();}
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
function paste(event){
  const data=event.clipboardData;
  if(!data) return;
  event.preventDefault();
  if(data.files.length>1) return say('Insert one image at a time.',true);
  if(data.files.length) return run(imageFile)(data.files[0]);
  insert(data.getData('text/plain'));
}
function wire(){
  $('library').onclick=run(()=>list());
  $('writing').onclick=()=>{if(!loading) current?view('edit'):display();};
  $('new').onclick=()=>{if(editable())display();};
  $('import').onclick=()=>{
    $('appendChat').hidden=!current;
    $('appendChat').textContent='Append to '+($('title').value||'open draft');
    view('chats');
  };
  $('appendChat').onclick=()=>{
    if(importing) return;
    const text=$('transcript').value.trim();
    if(!current||!text||saving||loading) return say('Open a note and select a passage first.',true);
    const ref=$('include').checked&&chat?.source?'\n\n[Conversation]('+chat.source.replace(/\)/g,'%29')+')':'';
    const body=[content(),text+ref].filter(Boolean).join('\n\n---\n\n');
    view('edit');
    mode(sourceMode,body);
    changed();
    $('transcript').value='';$('include').checked=false;chat=null;
    (sourceMode?raw:rich).scrollTop=(sourceMode?raw:rich).scrollHeight;
    say('Added to draft. Review the note and save.');
  };
  $('quick').onclick=()=>{
    view('capture');
    if(!$('picker').getAttribute('src')) $('picker').src='popup.html';
  };
  $('again').onclick=()=>$('picker').src='popup.html';
  $('settings').onclick=()=>chrome.runtime.openOptionsPage();
  $('excerpt').onclick=run(()=>importText(false));
  $('conversation').onclick=run(()=>importText(true));
  $('compose').onclick=()=>{
    if(importing) return;
    const content=$('transcript').value.trim();
    if(!content) return say('Add a passage to review.',true);
    if(!editable()) return;
    display({title:chat?.title||'',content,provider:chat?.provider||'Other',source:$('include').checked?chat?.source:''});
    changed();
    $('transcript').value='';$('include').checked=false;chat=null;
  };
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
  $('discard').onclick=run(async()=>{
    if(dirty&&!confirm('Discard the unsaved draft?')) return;
    await chrome.storage.session.remove(draftKey);
    dirty=false;current=null;release();await list();
  });
  for(const el of [rich,raw,$('title'),$('kind'),$('book')]) el.oninput=changed;
  $('kind').onchange=run(()=>books());
  $('mode').onclick=()=>mode(!sourceMode,content());
  $('selection').onclick=run(()=>insertSelection());
  document.addEventListener('selectionchange',rememberCursor);
  for(const button of document.querySelectorAll('[data-cmd]')){
    button.onmousedown=e=>e.preventDefault();
    button.onclick=()=>{
      focusCursor();
      document.execCommand(button.dataset.cmd,false,button.dataset.cmd==='formatBlock'?'h2':null);
      changed();
    };
  }
  $('link').onclick=()=>{linkRange=cursor?.cloneRange();$('urlForm').hidden=false;$('url').focus();};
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
  $('image').onclick=()=>$('file').click();
  $('file').onchange=()=>{const file=$('file').files[0];$('file').value='';run(imageFile)(file);};
  document.addEventListener('keydown',e=>{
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
  if(!host) return say('Connect UltraNote in Settings, then reopen the sidebar.',true);
  const draft=(await chrome.storage.session.get(draftKey))[draftKey];
  if(draft) display(draft,true);else await list();
})();
