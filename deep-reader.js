// One dialog over the current route. The editor works against a specific
// server note and checks its base text before saving, even during capture.
const DeepReader=(()=>{
  async function post(body,path='/api/reader'){
    const res=await fetch(path,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},
      body:JSON.stringify(body),signal:AbortSignal.timeout(path.endsWith('/ask')?125000:30000)});
    const data=await res.json();
    if(!res.ok) throw Object.assign(Error(data.error||'Reconnect and try again.'),{status:res.status,note:data.note});
    return data;
  }
  function receive(n){
    const existing=db.notes.find(v=>v.id===n.id);
    if(existing) Object.assign(existing,n);
    else db.notes.push(n);
  }
  const pdfs=n=>(n.attachments||[]).filter(a=>a.type==='application/pdf');
  const ref=({file,page})=>'[p. '+page+'](/api/attachments/'+encodeURIComponent(file)+'#page='+page+')';
  const shell=`
    <header class="dr-head">
      <div class="dr-title"><small>Deep reading</small><h2></h2></div>
      <button data-sources>Sources</button><button data-done class="dr-primary">Done</button>
    </header>
    <div class="dr-switch"><button data-side="paper">Paper</button><button data-side="notes">Notes</button></div>
    <div class="dr-layout">
      <section class="dr-document" aria-label="Paper">
        <div class="dr-bar" data-controls>
          <button data-prev aria-label="Previous page">‹</button>
          <input type="number" min="1" data-number aria-label="PDF page"><span data-total></span>
          <button data-next aria-label="Next page">›</button>
          <select data-zoom aria-label="Zoom" data-no-fancy="1"><option value="1">Fit width</option><option value="1.25">125%</option><option value="1.5">150%</option><option value="2">200%</option></select>
          <a data-original target="_blank" rel="noopener noreferrer" aria-label="Open original PDF" title="Open original PDF"><svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true"><path d="M15 3h6v6M11 13L21 3M10 5H4v15h15v-6"/></svg></a>
        </div>
        <div data-scroll tabindex="0">
          <div data-pdf-message role="status"></div>
          <div data-sheet></div>
          <div data-empty>
            <div class="dr-cover"><svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"><path d="M9 14Q23 10 32 18Q41 10 55 14V50Q41 46 32 54Q23 46 9 50Z M32 18V54 M16 24L24 25 M16 31L24 32 M40 25L48 24 M40 32L48 31"/></svg></div>
            <h3>Read beside your notes</h3><p>Attach the paper to highlight passages, save figures and pick up where you left off.</p>
            <button class="dr-primary" data-attach>Attach PDF</button><div data-web></div>
          </div>
        </div>
        <div class="dr-bar dr-tools" data-tools>
          <button data-highlight disabled>Highlight</button>
          <button data-crop aria-pressed="false" title="Drag a region to save a figure">Figure</button>
          <button data-explain disabled>Ask selection</button>
        </div>
      </section>
      <section class="dr-notes" aria-label="Study notebook">
        <div class="dr-tabs"><button data-tab="write">Notes</button><button data-tab="marks">Highlights</button><button data-tab="ask">Ask locally</button></div>
        <section data-panel="write">
          <div class="dr-bar">
            <select data-outline aria-label="Jump to section" data-no-fancy="1"></select>
            <button data-formatting aria-expanded="false">Aa</button><button data-cite title="Insert a link to this page">+ Page</button><button data-preview>Preview</button>
          </div>
          <div data-formatbar hidden>${markdownToolbarHtml('deepText')}</div>
          <textarea id="deepText" aria-label="Paper notes" placeholder="Write your interpretation, questions or next step…"></textarea>
          <div class="markdown-preview" data-rendered hidden></div>
          <div class="dr-bar dr-actions"><button data-action="task">+ Task</button><button data-action="question">+ Question</button><button data-action="experiment">+ Experiment</button></div>
        </section>
        <section data-panel="marks" hidden><div data-annotations></div></section>
        <section data-panel="ask" hidden>
          <h3>Ask about a passage</h3><p data-model></p>
          <label>Selected text<textarea data-passage rows="6" maxlength="6000" placeholder="Select PDF text or paste a passage here."></textarea></label>
          <label>Question<textarea data-question rows="3" maxlength="1000">Explain this passage in simple terms. What assumptions does it make?</textarea></label>
          <button class="dr-primary" data-send>Ask locally</button>
          <p data-answer role="status"></p><button data-insert hidden>Add answer to notes</button>
        </section>
        <section data-panel="sources" hidden>
          <h3>Paper & sources</h3>
          <div data-files></div><button data-attach>Attach PDF</button><input data-upload type="file" accept="application/pdf" hidden>
          <div data-links></div>
          <form data-link><label>Website, paper or repository<input type="url" name="url" placeholder="https://…" required></label><button>Add link</button></form>
          <p>Notes and Study captures from these links go to this paper.</p>
          <button data-promote>Mark as research paper</button>
          <button data-template>Add paper outline</button>
          <hr><h3>Combine existing notes</h3>
          <p>Bring in an existing note and route its future captures here. Its original text stays available in the original editor.</p>
          <select data-others aria-label="Study note to combine" data-no-fancy="1"></select>
          <button data-combine>Combine with this paper</button>
        </section>
        <section data-panel="action" hidden>
          <h3 data-heading></h3>
          <form data-follow>
            <label>Title<input required maxlength="400" name="title"></label>
            <label data-destination>Destination<select name="project" data-no-fancy="1"></select></label>
            <label>Context<textarea name="context" rows="5" maxlength="8000"></textarea></label>
            <button class="dr-primary">Create</button><button type="button" data-cancel>Cancel</button>
          </form>
        </section>
        <div data-conflict hidden>
          <p>Another edit arrived. Your draft is still in Notes.</p><pre></pre>
          <button data-latest>Use saved version</button><button data-both>Keep both</button>
        </div>
        <footer><span data-status role="status"></span><button data-save>Save</button></footer>
      </section>
    </div>`;
  let opening=false;
  async function open(id,{url='',refresh}={}){
    if(opening||document.getElementById('deepReader')) return false;
    opening=true;
    let initial;
    try{
      initial=await post(url?{id,action:'link',url}:{id,action:'open'});
    }catch(err){showQuickToast(err.message);return false;}
    finally{opening=false;}
    let note=initial.note;
    receive(note);
    const dialog=document.createElement('dialog');
    dialog.id='deepReader';dialog.setAttribute('aria-label','Deep reading');
    dialog.innerHTML=shell;
    document.body.append(dialog);
    const $=key=>dialog.querySelector('[data-'+key+']');
    const all=key=>[...dialog.querySelectorAll('[data-'+key+']')];
    const editor=dialog.querySelector('#deepText'),preview=$('rendered');
    const clean=s=>(s||'').replace(/\r\n?/g,'\n');
    editor.value=clean(note.content);
    const dirty=()=>clean(note.content)!==editor.value;
    const request=(action,fields={})=>post({...fields,id:note.id,action});
    let timer,conflict,positionTimer,position,lastPosition='',busy=0,closed=false,queue=Promise.resolve(),view;
    let showing='write',closing=false;
    const status=(message,bad=false)=>{
      $('status').textContent=message;
      $('status').classList.toggle('dr-error',bad);
      $('mobile-status').textContent=message;
    };
    const banner=document.createElement('div');
    banner.dataset.mobileStatus='';dialog.querySelector('.dr-switch').after(banner);
    function serial(fn){
      busy++;
      const job=queue.then(async()=>{if(!closed) return fn();}).catch(err=>{
        status(err.message||'Check your connection and retry.',true);
        return false;
      }).finally(()=>busy--);
      queue=job;
      return job;
    }
    function side(name){
      dialog.dataset.side=name;
      for(const b of all('side')) b.setAttribute('aria-pressed',String(b.dataset.side===name));
    }
    function tab(name){
      showing=name;side('notes');
      for(const b of all('tab')) b.setAttribute('aria-pressed',String(b.dataset.tab===name));
      for(const section of all('panel')) section.hidden=section.dataset.panel!==name;
      $('sources').setAttribute('aria-pressed',String(name==='sources'));
      if(name==='sources') sources();
      if(name==='ask'&&selectedText()) useSelection();
      if(name==='marks') annotations();
    }
    for(const b of all('side')) b.onclick=()=>side(b.dataset.side);
    for(const b of all('tab')) b.onclick=()=>tab(b.dataset.tab);
    $('sources').onclick=()=>tab(showing==='sources'?'write':'sources');
    const title=dialog.querySelector('h2');
    title.textContent=title.title=note.title;
    function outline(){
      const select=$('outline');
      select.replaceChildren(new Option('Jump to section',''));
      for(const m of editor.value.matchAll(/^#{1,5}\s+(.+)$/gm)) select.add(new Option(m[1].slice(0,80),m.index));
      select.disabled=select.length===1;
    }
    bindMarkdownToolbar('deepText',false);
    $('formatting').setAttribute('aria-label','Formatting');
    $('formatting').onclick=()=>{
      $('formatbar').hidden=!$('formatbar').hidden;
      $('formatting').setAttribute('aria-expanded',String(!$('formatbar').hidden));
    };
    function editMode(edit){
      $('formatting').hidden=!edit;
      if(!edit){
        $('formatbar').hidden=true;
        $('formatting').setAttribute('aria-expanded','false');
      }
      editor.hidden=!edit;preview.hidden=edit;
      $('preview').textContent=edit?'Preview':'Edit';
      if(!edit) preview.innerHTML=markdownToHtml(editor.value);
    }
    $('preview').onclick=()=>editMode(editor.hidden);
    $('outline').onchange=e=>{
      if(e.target.value==='') return;
      editMode(true);
      const start=Number(e.target.value);
      if(editor._visual.active)return editor._visual.goto(start);
      editor.focus();editor.setSelectionRange(start,start);
      const copy=editor.cloneNode(false);
      copy.removeAttribute('id');copy.style.cssText='position:absolute;visibility:hidden;min-height:0;height:0;width:'+editor.offsetWidth+'px';
      editor.after(copy);copy.value=editor.value.slice(0,start);editor.scrollTop=Math.max(0,copy.scrollHeight-40);copy.remove();
      e.target.value='';
    };
    function accept(data,base=clean(note.content)){
      const next=data.note;
      if(next.id!==note.id) throw Error('Note combined elsewhere. Reopen this paper.');
      const body=clean(next.content),draft=editor.value;
      const end=editor.selectionEnd,at=editor.selectionStart,top=editor.scrollTop;
      if(draft===base) editor.value=body;
      else if(body.startsWith(base)) editor.value=draft+body.slice(base.length);
      else return compare(next);
      note=next;receive(note);
      if(data.other) receive(data.other);
      title.textContent=title.title=note.title;
      editor.setSelectionRange(at,end);editor.scrollTop=top;
      if(editor.hidden) editMode(false);
      outline();view.marks();annotations();
      if(showing==='sources') sources();
      return true;
    }
    function compare(next){
      conflict=next;$('conflict').hidden=false;
      $('conflict').querySelector('pre').textContent=next.content;
      tab('write');status('Review both versions before saving.',true);
      return false;
    }
    function reconcile(both){
      const draft=editor.value;
      accept({note:conflict},draft);
      $('conflict').hidden=true;conflict=null;
      if(both) append('## My draft\n\n'+draft);
      else status('Loaded saved version');
    }
    $('both').onclick=()=>reconcile(true);
    $('latest').onclick=async()=>{if(await showConfirm('Discard your local draft?','Use saved version')) reconcile(false);};
    async function flush(manual=false){
      clearTimeout(timer);
      if(conflict) return false;
      while(dirty()){
        const content=editor.value,before=note.content||'';
        status('Saving…');
        try{
          let result;
          try{result=await request('save',{content,before});}
          catch(err){
            if(err.status===409&&err.note) return compare(err.note);
            if(err.status!==422) throw err;
            if(!manual||!await showConfirm('This removes most of your note. Save it?','Save shorter note')){
              status('Press Save to confirm this deletion.',true);return false;
            }
            if(editor.value!==content) return false;
            result=await request('save',{content,before,confirmShrink:true});
          }
          if(!accept(result,content)) return false;
        }catch(err){status('Draft unsaved. '+err.message,true);return false;}
      }
      status('Saved');return true;
    }
    function changed(){
      clearTimeout(timer);
      status('Editing…');
      timer=setTimeout(()=>serial(()=>flush()),800);
    }
    editor.oninput=changed;
    function append(text){
      tab('write');editMode(true);
      editor.value=[editor.value,text].filter(Boolean).join('\n\n');
      editor.scrollTop=editor.scrollHeight;
      changed();
    }
    async function mutate(action,fields){
      if(!await flush(true)) return false;
      const data=await request(action,fields);
      if(!accept(data)) return false;
      status('Saved');
      return true;
    }
    function sync(){
      if(closed||busy||dirty()||conflict||document.hidden) return;
      serial(async()=>{
        const data=await request('open');
        if(data.note.updatedAt!==note.updatedAt&&accept(data)) status('Updated from server');
      });
    }
    const poll=setInterval(sync,6000);
    window.addEventListener('focus',sync);
    document.addEventListener('visibilitychange',sync);
    async function keepPosition(){
      clearTimeout(positionTimer);
      if(!position||JSON.stringify(position)===lastPosition) return;
      const latest=position;
      await request('position',latest);
      lastPosition=JSON.stringify(latest);
      (note.reader??={}).position=latest;
      receive(note);
    }
    function remember(value){
      if(!value) return;
      position=value;
      clearTimeout(positionTimer);
      positionTimer=setTimeout(()=>serial(keepPosition),1700);
    }
    let pendingFigure;
    function figure(image,where){
      if(pendingFigure) return status('Finish the previous figure first.',true);
      const requestId=Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
      pendingFigure={image,requestId,day:todayKey(),dest:'study',studyId:note.id,text:where?ref(where):''};
      serial(saveFigure);
    }
    async function saveFigure(){
      if(!pendingFigure||!await flush(true)) return false;
      status('Saving figure and reading text…');
      try{
        const result=await post(pendingFigure,'/api/capture');
        const data=await request('open');
        pendingFigure=null;
        if(!accept(data)) return false;
        status(result.ocr==='read'?'Figure and OCR saved':'Figure saved');
        return true;
      }catch(err){status(err.message+' · Save to retry',true);return false;}
    }
    $('save').onclick=()=>serial(()=>pendingFigure?saveFigure():flush(true));
    editor.onpaste=e=>{
      const image=[...e.clipboardData.files].find(f=>/^image\/(png|jpeg|webp)$/.test(f.type));
      if(!image) return;
      e.preventDefault();
      readFileAsDataURL(image).then(data=>figure(data,null)).catch(()=>status('Image unavailable.',true));
    };
    view=PaperView.mount(dialog,{
      note:()=>note,status,remember,figure,
      selection:passage=>{
        $('highlight').disabled=$('explain').disabled=!passage;
        if(passage&&showing==='ask') useSelection();
      }
    });
    function display(file,page=1,top=0){
      $('controls').hidden=$('tools').hidden=$('cite').hidden=!file;
      $('empty').hidden=!!file;
      if(file) side('paper');
      view.open(file,page,top);
    }
    function annotations(){
      const list=$('annotations');
      list.replaceChildren();
      const items=note.annotations||[];
      if(!items.length) list.textContent='Select text in the paper and choose Highlight. Your saved Library annotations appear here too.';
      for(const a of items){
        const b=document.createElement('button');
        b.className='dr-item';
        const file=pdfs(note).find(f=>f.id===a.file);
        b.textContent='p. '+a.page+' · '+a.text;
        b.title=file?.name||'Original unavailable';b.disabled=!file;
        b.onclick=()=>display(file,a.page,Math.min(1,a.rects?.[0]?.[1]||0));
        list.append(b);
      }
      $('tab="marks"').textContent='Highlights'+(items.length?' · '+items.length:'');
    }
    $('highlight').onclick=()=>{
      const mark=view.selected();
      if(!mark) return;
      mark.token??=uid()+uid();
      serial(async()=>{
        if(await mutate('mark',mark)){
          view.clear();status('Highlight saved · p. '+mark.page);
          editor.scrollTop=editor.scrollHeight;
        }
      });
    };
    $('cite').onclick=()=>{
      const pos=view.position()||position;
      if(!pos) return;
      editMode(true);
      if(editor._visual.active)return editor._visual.insert(ref(pos)+' ');
      editor.focus();
      editor.setRangeText(ref(pos)+' ',editor.selectionEnd,editor.selectionEnd,'end');changed();
    };
    preview.onclick=e=>{
      const link=e.target.closest('a');
      if(!link) return;
      const file=pdfs(note).find(a=>link.getAttribute('href')?.startsWith(attachmentSrc(a)+'#page='));
      if(file){e.preventDefault();display(file,Number(link.hash.slice(6)));}
    };
    const links=()=>SourceNotes.allAddresses(db.notes,note);
    function sources(){
      $('files').replaceChildren();
      for(const f of pdfs(note)){
        const b=document.createElement('button');b.className='dr-item';
        b.textContent=(view.file===f.id?'✓ ':'')+f.name;
        b.onclick=()=>{tab('write');display(f);};
        $('files').append(b);
      }
      $('links').replaceChildren();$('web').replaceChildren();
      for(const url of links()){
        const row=document.createElement('div');row.className='dr-link';
        const a=document.createElement('a');a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.textContent=url;
        const shortcut=a.cloneNode(true);shortcut.textContent=new URL(url).hostname+' ↗';shortcut.title=url;
        $('web').append(shortcut);
        row.append(a);
        if(note.reader?.links?.includes(url)&&url!==note.sourceUrl&&url!==note.studyUrl){
          const b=document.createElement('button');b.textContent='Unlink';
          b.onclick=()=>serial(()=>mutate('unlink',{url}));row.append(b);
        }
        $('links').append(row);
      }
      $('promote').hidden=note.tags?.includes('paper');
      $('template').hidden=/^## TL;DR /m.test(editor.value);
      const select=$('others'),old=select.value;
      const candidates=db.notes.filter(n=>n.id!==note.id&&SourceNotes.eligible(n)&&!n.studyDay&&!n.reader?.joined?.length&&SourceNotes.primary(db.notes,n)===n);
      const current=new Set(links().map(SourceNotes.key));
      const matches=new Set(candidates.filter(n=>SourceNotes.addresses(n).some(u=>current.has(SourceNotes.key(u)))));
      candidates.sort((a,b)=>Number(matches.has(b))-Number(matches.has(a))||String(b.updatedAt).localeCompare(String(a.updatedAt)));
      select.replaceChildren(new Option('Select a paper or Study note',''));
      for(const n of candidates) select.add(new Option((matches.has(n)?'Same source · ':'')+n.title+' · '+(n.tags?.includes('paper')?'Paper':'Study'),n.id));
      select.value=old;
      $('combine').disabled=!select.value;
      select.onchange=()=>{$('combine').disabled=!select.value;};
    }
    $('link').onsubmit=e=>{
      e.preventDefault();
      const field=e.target.elements.url;
      serial(async()=>{if(await mutate('link',{url:field.value})) field.value='';});
    };
    $('promote').onclick=()=>serial(()=>mutate('paper'));
    $('template').onclick=()=>serial(async()=>{
      if(!note.tags?.includes('paper')&&!await mutate('paper')) return;
      if(!/^## TL;DR /m.test(editor.value)){
        append(window.paperOutline());
        outline();
        $('outline').value=String(editor.value.indexOf('## TL;DR '));
        $('outline').dispatchEvent(new Event('change'));
      }
    });
    $('combine').onclick=async()=>{
      const other=db.notes.find(n=>n.id===$('others').value);
      if(!other||!await showConfirm('Copy “'+other.title+'” into “'+note.title+'” and send future highlights here? The original stays in place.','Combine')) return;
      serial(async()=>{
        if(await mutate('combine',{other:other.id,version:other.updatedAt})){
          if(!view.file&&pdfs(note).length) display(pdfs(note)[0]);
          status('Combined · original kept');
        }
      });
    };
    for(const b of all('attach')) b.onclick=()=>$('upload').click();
    $('upload').onchange=e=>{
      const file=e.target.files[0];e.target.value='';
      if(!file) return;
      serial(async()=>{
        if(await file.slice(0,5).text()!=='%PDF-'||file.size>70*1024*1024) return status('Select a PDF up to 70 MB.',true);
        status('Uploading PDF…');
        const a=await uploadAttachmentFile(new File([file],file.name,{type:'application/pdf'}));
        if(await mutate('attach',{name:a.name,file:a.id})){
          tab('write');display(a);
        }
      });
    };
    function selectedText(){
      const text=editor.value.slice(editor.selectionStart,editor.selectionEnd).trim();
      return view.selected()?.text||text;
    }
    let askedWhere,answer;
    function useSelection(){
      $('passage').value=selectedText().slice(0,6000);
      askedWhere=view.selected();
    }
    $('explain').onclick=()=>tab('ask');
    $('model').textContent=initial.model?'Only the text and question below go to '+initial.model+' on your server.':'Set a local model on the server to ask about this paper.';
    $('send').disabled=!initial.model;
    $('send').onclick=async()=>{
      const question=$('question').value.trim(),passage=$('passage').value.trim(),where=askedWhere;
      if(!passage||!question) return status('Choose a passage and ask a question.',true);
      $('send').disabled=true;$('insert').hidden=true;$('answer').textContent='Reading passage…';
      try{
        const data=await post({passage,question},'/api/reader/ask');
        $('answer').textContent=data.answer;
        answer='**Local AI · '+question+'**'+(where?' · '+ref(where):'')+'\n\n'+data.answer;
        $('insert').hidden=false;
      }catch(err){$('answer').textContent=err.message;}
      finally{$('send').disabled=false;}
    };
    $('insert').onclick=()=>{append(answer);$('insert').hidden=true;};
    const form=$('follow'),fields=form.elements;
    fields.project.add(new Option('Today',''));
    for(const p of db.projects.filter(n=>!n.deletedAt&&!n.archivedAt)) fields.project.add(new Option(p.name,p.id));
    let kind;
    for(const b of all('action')) b.onclick=()=>{
      kind=b.dataset.action;
      $('heading').textContent={task:'Follow-up task',question:'Research question',experiment:'New experiment'}[kind];
      $('destination').hidden=kind!=='task';
      fields.context.value=[note.title,view.selected()&&ref(view.selected()),selectedText()].filter(Boolean).join('\n\n').slice(0,8000);
      tab('action');fields.title.focus();
    };
    $('cancel').onclick=()=>tab('write');
    form.onsubmit=e=>{
      e.preventDefault();
      const title=fields.title.value.trim(),context=fields.context.value;
      if(!title||form.querySelector('button').disabled) return;
      form.querySelector('button').disabled=true;
      serial(async()=>{
        if(kind==='task'){
          if(!await flush(true)) return;
          const projectId=fields.project.value||null;
          const task=createTask({title,description:context,projectId,noteId:projectId?note.id:createDailyNoteFor(todayKey()).id,tags:['research','paper-followup']});
          if(document.querySelector('.today-grid')){
            if(projectId) window.drawProjectTasks?.();else window.drawTasks?.(task.id);
          }
          if(!await persistDB()) return status('Check task sync before retrying.',true);
        }else if(!await mutate('lab',{kind,title,evidence:context})) return;
        tab('write');fields.title.value='';
        status(kind==='task'?'Task added':'Saved to Research Lab');
      }).finally(()=>form.querySelector('button').disabled=false);
    };
    const warn=e=>{if(dirty()||pendingFigure||busy){e.preventDefault();e.returnValue='';}};
    window.addEventListener('beforeunload',warn);
    async function close(){
      if(closing) return;
      closing=true;
      serial(async()=>{
        if(!await flush(true)){
          if(conflict||!await showConfirm('The draft is unsaved. Download a Markdown copy and close without saving to UltraNote?','Download and close','Keep editing')) return;
          const a=document.createElement('a');
          a.href=URL.createObjectURL(new Blob([editor.value],{type:'text/markdown'}));
          a.download=(note.title||'Study')+' - draft.md';
          a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
        }
        if(pendingFigure&&!await showConfirm('The last figure is unconfirmed. Close without retrying?','Close')) return;
        position=view.position()||position;
        try{await keepPosition();}catch{
          if(!await showConfirm('Could not sync the page position. Close anyway?','Close')) return;
        }
        closed=true;dialog.close();
      }).finally(()=>closing=false);
    }
    $('done').onclick=close;
    dialog.oncancel=e=>{e.preventDefault();close();};
    function keys(e){
      if(!dialog.open||document.querySelector('.app-question[open]')) return;
      if(e.target.closest?.('.ub-doc')&&e.key!=='Escape'&&!((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'))return;
      formatEditorKey(e,editor);
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){
        e.preventDefault();$('save').click();
      }
      if(!['INPUT','TEXTAREA','SELECT'].includes(e.target.tagName)&&!$('controls').hidden){
        if(e.key==='ArrowRight') $('next').click();
        if(e.key==='ArrowLeft') $('prev').click();
      }
      e.stopImmediatePropagation();
    }
    window.addEventListener('keydown',keys,true);
    dialog.onclose=()=>{
      closed=true;clearTimeout(timer);clearInterval(poll);clearTimeout(positionTimer);
      window.removeEventListener('beforeunload',warn);window.removeEventListener('focus',sync);
      window.removeEventListener('keydown',keys,true);document.removeEventListener('visibilitychange',sync);
      view.destroy();dialog.remove();
      const origin=document.querySelector('#pgContent,#contentBox');
      if(origin?.capturePageId===note.id){
        origin.applyCapture(note);
        const tags=document.getElementById(origin.id==='pgContent'?'pgTags':'tags');
        if(tags) tags.value=(note.tags||[]).map(t=>'#'+t).join(' ');
        if(origin.id==='contentBox') window._renderAttachments?.();
      }
      refresh?.();
    };
    dialog.showModal();outline();sources();annotations();tab('write');
    const pos=note.reader?.position;
    const file=pdfs(note).find(a=>a.id===pos?.file)||pdfs(note)[0];
    display(file,pos?.page,pos?.top);
    status('Saved');
    return true;
  }
  return {open};
})();
