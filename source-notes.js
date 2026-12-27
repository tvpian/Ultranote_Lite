const SourceNotes=(()=>{
  const labels=typeof document==='undefined'?require('./link-labels'):LinkLabels;
  // A playback offset is useful for opening a video, not for identifying
  // the notebook page. Leave Reading's own duplicate rules untouched.
  function key(raw){
    if(typeof raw!=='string'||raw.length>16000||!/^https?:\/\//i.test(raw)) return '';
    try{
      const u=new URL(raw);
      if(!/^#(?:!|\/)/.test(u.hash)&&(!/[=?]/.test(u.hash)||u.hash.startsWith('#:~:text='))) u.hash='';
      if(u.hostname==='arxiv.org') u.pathname=u.pathname.replace(/^\/html\//,'/abs/');
      raw=u.href;
    }catch{return '';}
    const item=labels.readingItem(raw);
    if(!item) return '';
    if(item.key.startsWith('arxiv:')||item.key.startsWith('doi:')) return item.key;
    const url=new URL(item.href);
    if(['youtube.com','m.youtube.com','music.youtube.com','youtu.be'].includes(item.host)){
      const parts=url.pathname.split('/').filter(Boolean);
      const id=item.host==='youtu.be'?parts[0]:parts[0]==='watch'?url.searchParams.get('v'):
        ['embed','shorts','live'].includes(parts[0])?parts[1]:null;
      if(id&&/^[\w-]{11}$/.test(id)) return 'youtube:'+id;
    }
    for(const name of [...url.searchParams.keys()]){
      if(/^(utm_.*|fbclid|gclid)$/i.test(name)) url.searchParams.delete(name);
    }
    if(/^#page=\d+/i.test(url.hash)&&item.kind==='PDF') url.hash='';
    return url.href;
  }
  // One identity across notebook pages, Library PDFs and standalone studies.
  // Only declared source fields participate. Citations in free text are not aliases.
  function eligible(n){
    return !!n&&!n.deletedAt&&['note','page'].includes(n.type)&&!!(n.studyUrl||n.sourceUrl||
      n.doi||n.tags?.some(t=>/^(paper|study)$/i.test(t))||n.attachments?.some(a=>a.type==='application/pdf'));
  }
  function addresses(n){
    const urls=[...(n.reader?.links||[]),...(n.reader?.imported||[]),n.sourceUrl,n.studyUrl];
    if(!n.id?.startsWith('conflict-')&&!n.title?.endsWith(' (Copy)')){
      if(n.tags?.includes('paper')){
        const link=/^- \*\*Link:\*\*\s*(?:\[[^\]\n]*\]\()?(https?:\/\/[^\s)]+)/im.exec(n.content||'');
        if(link) urls.push(link[1]);
      }
      if(n.doi&&/^10\.\d+\//.test(n.doi)) urls.push('https://doi.org/'+n.doi);
      if(!n.studyUrl&&!n.studyDay&&n.type==='note'&&n.tags?.includes('study')){
        const ref=/^\[[^\]\r\n]*\]\((https?:\/\/[^\s]+)\)(?:\r?\n|$)/i.exec(n.content||'');
        if(ref) urls.push(ref[1]);
      }
    }
    return [...new Set(urls.filter(u=>key(u)))];
  }
  function primary(notes,n){
    if(!n?.reader?.parent) return n;
    return notes.find(p=>p.id===n.reader.parent&&eligible(p)&&p.reader?.joined?.includes(n.id))||n;
  }
  function allAddresses(notes,n){
    return [...new Set([n,...(n.reader?.joined||[]).map(id=>notes.find(m=>m.id===id&&eligible(m))).filter(Boolean)].flatMap(addresses))];
  }
  function index(notes,{capture=false}={}){
    const out=new Map(),rank=new Map();
    for(const n of notes){
      if(!eligible(n)) continue;
      const page=primary(notes,n);
      for(const url of addresses(n)){
        const id=key(url);
        // Preserve both existing destinations on installations that have a
        // Study note AND a Today notebook page until the owner combines them.
        const explicit=page!==n||n.reader?.links?.includes(url)||n.reader?.imported?.includes(url);
        const study=n.studyUrl||(n.type==='note'&&n.tags?.includes('study'));
        const score=explicit?6:n.sourceUrl?(capture?3:5):study?(capture?5:4):2;
        const old=out.get(id);
        if(!old||score>rank.get(id)||(score===rank.get(id)&&(page.updatedAt||'')>(old.updatedAt||''))){
          out.set(id,page);rank.set(id,score);
        }
      }
    }
    return out;
  }
  if(typeof document==='undefined') return {key,eligible,index,addresses,allAddresses,primary};

  const icon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h10l4 4v14H5zm9 0v5h5M9 12h6m-6 4h4"/></svg>';
  function pageIndex(){
    return index(db.notes);
  }
  function paint(button,page){
    button.classList.toggle('has-notes',!!page);
    button.title=page?'Continue notes · '+page.title:'Take notes on this link';
  }
  function attach(list){
    const refs=list.querySelectorAll('.web-ref .save-ref');
    if(!refs.length) return;
    const pages=pageIndex();
    for(const save of refs){
      const ref=save.closest('.web-ref');
      if(ref.querySelector('.source-open')) continue;
      const anchor=ref.querySelector('a');
      const button=document.createElement('button');
      button.type='button';
      button.className='source-open';
      button.innerHTML=icon+'<span>Notes</span>';
      button.setAttribute('aria-label','Notes for '+anchor.querySelector('bdi').textContent);
      paint(button,pages.get(key(anchor.href)));
      button.onclick=event=>{
        event.preventDefault();
        const row=ref.closest('label,.row');
        const taskId=row?.querySelector('input[data-id]')?.dataset.id ||
          ref.closest('[data-task]')?.dataset.task || ref.closest('[data-deadline]')?.dataset.deadline;
        const task=db.tasks.find(t=>t.id===taskId);
        open(anchor.getAttribute('href'),save.dataset.readingTitle||anchor.querySelector('bdi').textContent,button,task);
      };
      ref.append(button);
    }
  }
  async function request(payload){
    const response=await fetch('/api/source-notes',{method:'POST',signal:AbortSignal.timeout(15000),
      headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},body:JSON.stringify(payload)});
    if(response.status===401) throw Error('Sign in again in another tab, then retry.');
    const data=await response.json();
    return {...data,status:response.status};
  }
  function receive(collection,value){
    if(!value) return;
    const rows=db[collection]??=[];
    const existing=rows.find(r=>r.id===value.id);
    if(existing) Object.assign(existing,value);
    else rows.push(value);
  }
  window.addEventListener('keydown',event=>{
    const panel=document.getElementById('sourceNotes');
    if(!panel?.open || document.querySelector('#insightCapture[open],.app-question[open]')) return;
    if(event.target.closest?.('.ub-doc')&&event.key!=='Escape'&&!((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'))return;
    formatEditorKey(event,panel.querySelector('#sourceText'));
    if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'){
      event.preventDefault();
      if(!event.repeat) panel.querySelector('[data-save]').click();
    }
    if(event.key==='Escape'&&panel.classList.contains('sn-focused')){
      event.preventDefault();
      panel.querySelector('[data-read-focus]').click();
    }else if(event.key==='Escape'&&panel.querySelector('[data-extra]:not([hidden])')){
      event.preventDefault();
      panel.querySelector('[data-toggle][aria-expanded=true]').click();
    }
    event.stopImmediatePropagation();
  },true);

  // Notes remain reachable from Reading even without a bookmark. Keep the
  // user's queue, progress counts and export strictly bookmark-based.
  function outsideList(section,pages,query,tags,shelf,refresh){
    section.hidden=true;
    if(!pages.size||shelf!=='ALL') return [];
    const remaining=new Set(pages.values());
    for(const link of db.links) if(!link.deletedAt) remaining.delete(pages.get(key(link.url)));
    const rows=[...remaining.values()].filter(p=>
      tags.every(t=>p.tags?.some(tag=>tag.toLowerCase()===t)) &&
      (!query||[p.title,p.content,...allAddresses(db.notes,p)].some(v=>v?.toLowerCase().includes(query)))
    ).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
    if(!rows.length) return rows;
    section.hidden=false;
    section.querySelector('summary').textContent='Notes outside your list · '+rows.length;
    if(query||tags.length) section.open=true;
    const list=section.querySelector('div');
    list.replaceChildren();
    for(const p of rows){
      const button=document.createElement('button');
      button.className='btn';
      button.textContent=p.title;
      button.onclick=()=>open(allAddresses(db.notes,p).find(u=>pages.get(key(u))===p),p.title,button,null,refresh);
      list.append(button);
    }
    return rows;
  }

  function open(url,title,origin,task,refresh){
    const identity=key(url);
    if(!identity || document.getElementById('sourceNotes')) return;
    const item=labels.readingItem(url);
    const reading=db.links.find(l=>!l.deletedAt&&key(l.url)===identity);
    const caption=title||reading?.title||item.label;
    const panel=document.createElement('dialog');
    panel.id='sourceNotes';
    panel.setAttribute('aria-label','Source notes');
    panel.innerHTML=`
      <div class="sn-heading"><div><a target="_blank" rel="noopener noreferrer" data-url></a>
        <h2></h2></div><button class="btn" data-close>Done</button></div>
      <div class="sn-location"><label><span>Notebook</span> <select data-no-fancy="1" aria-label="Notebook"></select></label>
        <button class="btn" data-deep disabled>Deep read</button>
        <button class="btn" data-notebook hidden>Open page</button></div>
      <div data-start hidden>
        <select data-target aria-label="Choose paper" data-no-fancy="1"></select>
        <button class="btn acc" data-begin>Open reader</button>
      </div>
      <details data-context hidden><summary>Saved with this link</summary><p></p></details>
      <div class="sn-bar">
        <button class="btn" data-toggle="format">Format</button>
        <button class="btn" data-read-focus aria-pressed="false" hidden>Focus</button>
        <button class="btn" data-toggle="time" hidden>Timestamp</button>
        <button class="btn" data-preview>Preview</button>
        <button class="btn" data-toggle="more">More</button>
      </div>
      <div data-extra="format" hidden>${markdownToolbarHtml('sourceText')}</div>
      <form data-extra="time" hidden><input name="stamp" aria-label="Video timestamp" placeholder="mm:ss or h:mm:ss" required>
        <button class="btn">Insert time</button></form>
      <div data-extra="more" hidden>
        <button class="btn" data-reading-save>Save to Reading</button>
        <button class="btn" data-research>Research inbox</button>
        <button class="btn" data-ask>Ask UltraNote</button>
      </div>
      <div class="sn-editor">
        <textarea id="sourceText" aria-label="Source notes" placeholder="Write what you learned, questions to revisit, or next steps…" disabled></textarea>
        <div class="md-preview" data-rendered tabindex="0" role="region" aria-label="Reading preview" hidden></div>
      </div>
      <div class="sn-actions">
        <button class="btn" data-kind="Insight">+ Insight</button>
        <button class="btn" data-kind="Quote">+ Quote</button>
        <button class="btn" data-toggle="task">+ Task</button>
      </div>
      <form data-extra="task" hidden>
        <input name="followup" aria-label="Follow-up task" placeholder="Next action" required maxlength="500">
        <select name="project" data-no-fancy="1" aria-label="Task destination"></select>
        <button class="btn acc">Add task</button>
      </form>
      <div data-conflict hidden>
        <strong>Latest version on your server</strong>
        <pre></pre>
        <button class="btn" data-use>Use latest</button>
        <button class="btn" data-combine>Append my draft</button>
      </div>
      <div class="sn-footer"><span role="status"></span><button class="btn" data-discard hidden>Discard</button><button class="btn acc" data-save>Save</button></div>`;
    const get=s=>panel.querySelector(s);
    const editor=get('textarea'),book=get('select'),status=get('[role=status]'),commit=get('[data-save]');
    const discard=get('[data-discard]');
    const preview=get('[data-rendered]'),follow=get('[data-extra=task]'),time=get('[data-extra=time]');
    const bookmark=get('[data-reading-save]'),showBook=get('[data-notebook]');
    const tell=(text,error=false)=>{status.textContent=text; status.classList.toggle('sn-error',error);};
    const selected=()=>(editor._visual?.active?editor._visual.selected():editor.value.slice(editor.selectionStart,editor.selectionEnd)).trim();
    const where=Notebooks.hierarchy(db.notebooks||[]);
    const home=where.list.find(b=>b.title.trim().toLowerCase()==='source notes');
    book.add(new Option('Source notes',home?.id||''));
    where.list.filter(b=>b!==home).forEach(b=>book.add(new Option(where.names.get(b.id),b.id)));
    follow.elements.project.add(new Option('Today',''));
    db.projects.filter(p=>!p.deletedAt&&!p.archivedAt).forEach(p=>follow.elements.project.add(new Option(p.name,p.id)));
    if(task?.projectId) follow.elements.project.value=task.projectId;
    const context=[...new Set([task?.description,reading?.description].filter(Boolean))].join('\n\n');
    get('[data-context]').hidden=!context;
    get('[data-context] p').textContent=context;
    get('h2').textContent=caption;
    get('[data-url]').href=url;
    get('[data-url]').textContent=item.host;
    const video=identity.startsWith('youtube:');
    get('[data-toggle=time]').hidden=!video;
    if(reading){bookmark.disabled=true;bookmark.textContent='In Reading ✓';}
    document.body.append(panel);
    panel.showModal();
    bindMarkdownToolbar(editor.id,false);
    let page=null,base='',last='',timer,saving,conflict,loaded=false,leaving=false;
    const dirty=()=>loaded&&editor.value!==last;
    function accept(result,replace){
      receive('notebooks',result.book);
      receive('notes',result.page);
      page=result.page;
      if(!page) return;
      base=page.updatedAt;
      last=(page.content||'').replace(/\r\n?/g,'\n');
      if(replace) editor.value=last;
      get('h2').textContent=page.title;
      if(![...book.options].some(o=>o.value===page.notebookId)) book.add(new Option(result.book?.title||'Study note',page.notebookId||''));
      book.value=page.notebookId||'';
      book.closest('label').hidden=!page.notebookId;
      get('[data-start]').hidden=true;
      book.disabled=true;
      showBook.hidden=false;
      paint(origin,page);
    }
    function changed(){
      clearTimeout(timer);
      if(conflict) return;
      tell(dirty()?'Unsaved changes':page?'Saved':'Start writing to create a page');
      if(!dirty()) discard.hidden=true;
      else timer=setTimeout(()=>flush(true),850);
    }
    async function load(){
      tell('Opening notes…');
      for(const b of panel.querySelectorAll('.sn-bar button,.sn-actions button,select')) b.disabled=true;
      commit.disabled=true;
      try{
        const local=pageIndex().get(identity);
        let data=await request({url,action:'open'});
        // A notebook edit may still be waiting for the usual debounced save.
        if(local && data.page?.id===local.id && local.updatedAt>data.page.updatedAt){
          if(!await persistDB()) throw Error('Could not sync your notebook. Retry here.');
          data=await request({url,action:'open'});
        }
        if(!data.ok) throw Error(data.error);
        if(!panel.open) return;
        accept(data,true);
        loaded=true;
        for(const b of panel.querySelectorAll('.sn-bar button,.sn-actions button,select')) b.disabled=false;
        book.disabled=!!page;
        get('[data-deep]').disabled=false;
        editor.disabled=false;
        commit.textContent='Save';
        changed();
        editor.focus();
        editor.setSelectionRange(last.length,last.length);
        editor.scrollTop=editor.scrollHeight;
      }catch(err){
        tell(err.message||'Could not open notes.',true);
        commit.textContent='Retry';
      }finally{commit.disabled=false;}
    }
    async function write(automatic,confirmShrink=false){
      tell('Saving…');
      book.disabled=true;
      const payload={action:'save',url,title:caption.slice(0,500),bookId:book.value,
        pageId:page?.id||'',base,content:editor.value,confirmShrink};
      const data=await request(payload);
      if(data.status===422){
        if(automatic) throw Error('Large deletion. Press Save to confirm.');
        if(!await showConfirm(data.error,'Save shorter version')) throw Error('Not saved. Edit your draft or retry.');
        if(editor.value!==payload.content) throw Error('Draft changed. Save again.');
        return write(false,true);
      }
      if(!data.ok){
        if(data.status===409&&data.page){
          if(panel.classList.contains('sn-focused')) readingFocus(false);
          conflict=data;
          get('[data-conflict]').hidden=false;
          get('[data-conflict] pre').textContent=data.page.content;
        }
        throw Error(data.error||'Could not save.');
      }
      accept(data,false);
      return true;
    }
    async function flush(automatic=false){
      clearTimeout(timer);
      if(!loaded||conflict) return false;
      if(saving) return (await saving)&&flush(automatic);
      if(!dirty()) return true;
      if(!page&&!editor.value.trim()){editor.value='';changed();return true;}
      commit.disabled=true;
      discard.hidden=true;
      saving=write(automatic).catch(err=>{
        discard.hidden=!!conflict;
        tell(err.name==='Error'?err.message:'Save unconfirmed. Check your connection and retry.',true);
        return false;
      }).finally(()=>{
        saving=null;
        commit.disabled=false;
        book.disabled=!!page;
      });
      if(!await saving) return false;
      if(dirty()) return flush(automatic);
      tell('Saved');
      return true;
    }
    function resolve(append){
      const draft=editor.value;
      accept(conflict,true);
      conflict=null;
      get('[data-conflict]').hidden=true;
      if(append) editor.value=last+'\n\n'+draft;
      changed();
      editor.focus();
    }
    get('[data-combine]').onclick=()=>resolve(true);
    get('[data-use]').onclick=async()=>{
      if(await showConfirm('Discard your draft and use the latest saved text?','Use latest')) resolve(false);
    };
    editor.oninput=changed;
    commit.onclick=()=>loaded?flush():load();
    const warn=e=>{if(dirty()){e.preventDefault();e.returnValue='';}};
    window.addEventListener('beforeunload',warn);
    const background=()=>{if(document.hidden&&dirty()) flush(true);};
    document.addEventListener('visibilitychange',background);
    panel.onclose=()=>{
      clearTimeout(timer);
      window.removeEventListener('beforeunload',warn);
      document.removeEventListener('visibilitychange',background);
      panel.remove();
      if(refresh && route==='links') refresh();
    };
    async function leave(next){
      if(leaving) return;
      leaving=true;
      try{
        if(loaded && !await flush()){
          if(conflict) get('[data-conflict]').scrollIntoView({block:'nearest'});
          return;
        }
        panel.close();
        next?.();
      }finally{leaving=false;}
    }
    discard.onclick=async()=>{
      clearTimeout(timer);
      if(!saving && await showConfirm('Close and discard your unsaved changes?','Discard changes','Keep editing')) panel.close();
    };
    panel.oncancel=e=>{e.preventDefault();leave();};
    get('[data-close]').onclick=()=>leave();
    showBook.onclick=()=>leave(()=>page.type==='page'&&db.notebooks.some(b=>b.id===page.notebookId&&!b.system)?Notebooks.visit(page):openNote(page.id));
    const start=get('[data-start]'),target=get('[data-target]');
    get('[data-deep]').onclick=async()=>{
      if(!await flush()) return;
      if(page) return leave(()=>DeepReader.open(page.id,{refresh}));
      target.replaceChildren(new Option('Start a note for this link',''));
      for(const n of db.notes.filter(n=>eligible(n)&&primary(db.notes,n)===n).sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt)))){
        target.add(new Option(n.title,n.id));
      }
      start.hidden=!start.hidden;
    };
    get('[data-begin]').onclick=async()=>{
      if(target.value&&!page&&!dirty()){
        if(await DeepReader.open(target.value,{url,refresh})) panel.close();
        else tell('Could not link the paper. Refresh your notes and retry.',true);
        return;
      }
      if(!page&&!dirty()) editor.value='# '+caption;
      if(await flush()&&page) leave(()=>DeepReader.open(page.id,{refresh}));
    };
    get('[data-ask]').onclick=async()=>{
      if(!await flush()) return;
      if(!page) return tell('Write some notes first.');
      leave(()=>Ask.start(['notes:'+page.id], 'Summarize my notes, list open questions and suggest next steps.'));
    };
    get('[data-research]').onclick=()=>leave(()=>window.researchCapture(caption+' — '+url));
    bookmark.onclick=async()=>{
      if(!duplicateReadingItem(item)) createLink({title:caption,url:item.href});
      bookmark.disabled=true;
      const ok=await persistDB();
      bookmark.disabled=ok;
      bookmark.textContent=ok?'In Reading ✓':'Retry Reading save';
      tell(ok?'Saved to Reading':'Could not confirm the bookmark.',!ok);
    };
    for(const b of panel.querySelectorAll('[data-kind]')) b.onclick=async()=>{
      const text=selected();
      if(!await flush()) return;
      Insights.open({kind:b.dataset.kind,text,sourceUrl:url.length<=500?url:item.host,onSaved:updated=>{
        if(page&&updated.id===page.id){
          accept({page:updated},true);
          changed();
        }
        tell('Saved to '+updated.title);
      }});
    };
    function toggle(name){
      for(const b of panel.querySelectorAll('[data-toggle]')){
        const area=get('[data-extra='+b.dataset.toggle+']');
        area.hidden=b.dataset.toggle!==name||!area.hidden;
        b.setAttribute('aria-expanded',String(!area.hidden));
        if(!area.hidden) area.querySelector('input')?.focus();
      }
    }
    for(const button of panel.querySelectorAll('[data-toggle]')){
      button.setAttribute('aria-expanded','false');
      button.onclick=()=>{
        if(!preview.hidden && ['format','time'].includes(button.dataset.toggle)) get('[data-preview]').click();
        if(button.dataset.toggle==='task' && !follow.elements.followup.value) follow.elements.followup.value=selected().slice(0,500);
        toggle(button.dataset.toggle);
      };
    }
    const focus=get('[data-read-focus]');
    function readingFocus(on){
      if(on&&conflict) return get('[data-conflict]').scrollIntoView({block:'nearest'});
      toggle('');
      panel.classList.toggle('sn-focused',on);
      focus.setAttribute('aria-pressed',String(on));
      focus.textContent=on?'Exit focus':'Focus';
      if(on) preview.focus({preventScroll:true});
      else focus.focus({preventScroll:true});
    }
    focus.onclick=()=>readingFocus(!panel.classList.contains('sn-focused'));
    get('[data-preview]').onclick=e=>{
      if(panel.classList.contains('sn-focused')) readingFocus(false);
      preview.hidden=!preview.hidden;
      editor.hidden=!preview.hidden;
      focus.hidden=preview.hidden;
      get('[data-toggle=format]').hidden=!preview.hidden;
      e.currentTarget.textContent=preview.hidden?'Preview':'Write';
      toggle('');
      if(preview.hidden) editor._visual.focus();
      else {
        if(typeof DOMPurify!=='undefined' && typeof marked!=='undefined'){
          preview.innerHTML=markdownToHtml(editor.value);
        }else{
          // Keep timestamps usable when the optional Markdown CDN is offline.
          preview.replaceChildren();
          let start=0;
          for(const match of editor.value.matchAll(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/gi)){
            if(!key(match[2])) continue;
            const a=document.createElement('a');
            a.textContent=match[1];
            a.href=match[2];
            preview.append(editor.value.slice(start,match.index),a);
            start=match.index+match[0].length;
          }
          preview.append(editor.value.slice(start));
          preview.style.whiteSpace='pre-wrap';
        }
        for(const a of preview.querySelectorAll('a[href]')){
          a.target='_blank';
          a.rel='noopener noreferrer';
        }
      }
    };
    time.onsubmit=e=>{
      e.preventDefault();
      const stamp=time.elements.stamp.value.trim();
      if(!/^(?:\d+:)?\d+:[0-5]\d$/.test(stamp)) return tell('Enter a time like 08:45.',true);
      const seconds=stamp.split(':').reduce((sum,n)=>sum*60+Number(n),0);
      if(!Number.isSafeInteger(seconds)) return;
      const address=new URL(url);
      address.searchParams.delete('start');
      address.searchParams.set('t',seconds+'s');
      toggle('');
      if(editor._visual.active)return editor._visual.insert('['+stamp+']('+address.href+') ');
      const prefix=/\S$/.test(editor.value.slice(0,editor.selectionStart))?'\n':'';
      _undoableReplaceRange(editor,editor.selectionStart,editor.selectionStart,prefix+'['+stamp+']('+address.href+') ');
      changed();
    };
    const submitTask=follow.querySelector('button');
    follow.onsubmit=async e=>{
      e.preventDefault();
      const title=follow.elements.followup.value.trim();
      if(!title || submitTask.disabled) return;
      submitTask.disabled=true;
      if(!await flush()){submitTask.disabled=false;return;}
      const projectId=follow.elements.project.value||null;
      const name=title.replace(/[[\]\\\r\n]/g,' ');
      const added=createTask({title:'['+name+']('+url+')',projectId,
        noteId:projectId?page?.id||null:createDailyNoteFor(todayKey()).id});
      follow.elements.followup.value='';
      toggle('');
      if(document.querySelector('.today-grid')){
        if(!projectId) window.drawTasks(added.id);
        else window.drawProjectTasks();
      }
      tell(await persistDB()?'Follow-up added':'Check sync before adding another task.');
      submitTask.disabled=false;
    };
    load();
  }
  return {open,key,pageIndex,eligible,addresses,allAddresses,primary,index,attach,paint,outsideList};
})();
if(typeof module!=='undefined') module.exports=SourceNotes;
