// The server and Today use the same defaults, including after monthly rollover.
const Insights=(()=>{
  const routeKey=(task,kind)=>JSON.stringify([String(task||'').trim().replace(/\s+/g,' ').toLowerCase(),kind]);
  function suggestion(task,kind){
    if(kind==='Quote') return 'Quotes worth remembering';
    if(!task) return kind==='Reflection'?'Reflections':'Random Insights';
    if(/\bted\s*x\b/i.test(task)) return 'TEDx Lessons';
    if(/think\s*school/i.test(task)) return 'Business & Think School';
    if(/meditation|mindfulness/i.test(task)) return 'Personal Growth';
    if(/robot learning/i.test(task)) return 'Robot Learning';
    if(/\bpaper[s]?\b/i.test(task)) return 'Research papers';
    if(/\b(reading|books?)\b/i.test(task)) return 'Books & Reading';
    return task.slice(0,160);
  }
  if(typeof document==='undefined') return {routeKey,suggestion};

  const kinds=['Insight','Quote','Reflection'];
  const shortcuts=kinds.map(kind=>'<button class="btn" type="button" data-insight="'+kind+'">'+kind+'</button>').join('');
  function button(task){
    const label=htmlesc('Add insight for '+task.title);
    return `<button class="insight-add" type="button" data-insight-task="${htmlesc(task.id)}" title="${label}" aria-label="${label}">
      <svg width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7M17 4l3 3M10 11l9-9 3 3-9 9-4 1z"/></svg><span>Insight</span></button>`;
  }
  window.addEventListener('keydown',e=>{
    const panel=document.getElementById('insightCapture');
    if(!panel?.open) return;
    if((e.ctrlKey||e.metaKey)&&['s','Enter'].includes(e.key)){
      e.preventDefault();
      if(!e.repeat) panel.querySelector('form').requestSubmit();
    }
    e.stopImmediatePropagation();
  },true);

  // The full note editor and the notebook editor can both display a page.
  // Sync may update the underlying object before the textarea changes.
  function trackEditor(editor,page,renderPreview){
    let revision=page.insightRev||0;
    editor.capturePageId=page.id;
    editor.applyCapture=next=>{
      const {selectionStart,selectionEnd,scrollTop}=editor;
      revision=next.insightRev;
      editor.value=next.content;
      editor.setSelectionRange(selectionStart,selectionEnd);
      editor.scrollTop=scrollTop;
      renderPreview();
    };
    return ()=>revision||page.insightRev?{insightRev:revision}:{};
  }
  function activeEditor(){
    return document.getElementById('pgContent')||document.getElementById('contentBox');
  }
  function beforeSync(){
    const editor=activeEditor();
    if(!editor?.capturePageId) return;
    const before=editor.value;
    return next=>{
      if(editor.isConnected&&editor.capturePageId===next.id&&editor.value===before&&next.content.startsWith(before))
        editor.applyCapture(next);
    };
  }

  function open({task,day=todayKey(),kind='Insight',text='',sourceUrl='',onSaved,onCancel}={}){
    if(document.getElementById('insightCapture')) return;
    const panel=document.createElement('dialog');
    panel.id='insightCapture';
    panel.setAttribute('aria-labelledby','insightTitle');
    panel.innerHTML=`
      <form>
        <div class="insight-date"></div>
        <h2 id="insightTitle"></h2>
        <fieldset>
          <div class="insight-kinds" role="group" aria-label="Entry type">${shortcuts}</div>
          <textarea name="entry" rows="4" maxlength="12000" required autofocus></textarea>
          <input name="source" type="text" maxlength="500" aria-label="Source or author" placeholder="Source or author (optional)">
          <details class="insight-target">
            <summary><span>Save to</span><strong></strong></summary>
            <label>Notebook<select name="book" data-no-fancy="1"></select></label>
            <label>Page<select name="page" data-no-fancy="1"></select></label>
            <input name="pageTitle" aria-label="New page title" placeholder="New page title" maxlength="160">
            <small>Remembered for this entry type and task.</small>
          </details>
          <details class="insight-recent"><summary>Recent writing on this page</summary><div></div></details>
        </fieldset>
        <div role="alert"></div>
        <div class="insight-actions"><button type="button" class="btn">Cancel</button>
          <button class="btn acc" type="submit">Save</button></div>
      </form>`;
    const find=s=>panel.querySelector(s);
    const form=find('form');
    const {entry,source,book,page,pageTitle}=form.elements;
    const target=find('.insight-target'),recent=find('.insight-recent');
    const submit=find('[type=submit]'),cancel=find('.insight-actions button'),error=find('[role=alert]');
    const name=task?.title?.trim().replace(/\s+/g,' ')||'';
    if(!task) find('small').textContent='Remembered for this entry type in Quick Capture.';
    find('h2').textContent=name||'Quick capture';
    find('.insight-date').textContent=new Date(day+'T12:00:00').toLocaleDateString(undefined,{weekday:'long',day:'numeric',month:'long',year:'numeric'});
    entry.value=text;
    source.value=sourceUrl;
    if(sourceUrl) find("h2").textContent="Save to notebook";
    const {names,list,map}=Notebooks.hierarchy(db.notebooks||[]);
    const home=list.find(b=>b.title.trim().toLowerCase()==='commonplace book');
    if(!home) book.add(new Option('Commonplace Book',''));
    list.forEach(b=>book.add(new Option(names.get(b.id),b.id)));
    const pages=(db.notes||[]).filter(p=>p.type==='page'&&!p.deletedAt&&map.has(p.notebookId));
    const selected=()=>pages.find(p=>p.id===page.value);
    function describe(){
      pageTitle.hidden=!!page.value;
      pageTitle.disabled=!!page.value;
      const label=selected()?.title||pageTitle.value.trim()||'New page';
      find('summary strong').textContent=(names.get(book.value)||'Commonplace Book')+'  →  '+label;
      const content=selected()?.content?.trim()||'';
      recent.hidden=!content;
      recent.querySelector('div').textContent=(content.length>600?'…':'')+content.slice(-600);
    }
    function populate(preferred){
      const title=suggestion(name,kind);
      const choices=pages.filter(p=>p.notebookId===book.value).sort((a,b)=>(a.title||'').localeCompare(b.title||''));
      page.replaceChildren(new Option('+ New page',''));
      choices.forEach(p=>page.add(new Option(p.title,p.id)));
      page.value=preferred?.id||choices.find(p=>(p.title||'').trim().toLowerCase()===title.toLowerCase())?.id||'';
      pageTitle.value=title;
      describe();
    }
    function choose(next){
      kind=next;
      panel.querySelectorAll('[data-insight]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.insight===kind)));
      entry.setAttribute('aria-label',kind);
      entry.placeholder={Insight:'What did you learn?',Quote:'What words do you want to keep?',Reflection:'What does this mean for you?'}[kind];
      submit.textContent='Save '+kind.toLowerCase();
      const route=db.insightRoutes?.find(r=>r.key===routeKey(name,kind));
      const preferred=pages.find(p=>p.id===route?.pageId);
      book.value=preferred?.notebookId||home?.id||'';
      populate(preferred);
    }
    choose(kind);
    book.onchange=()=>populate();
    page.onchange=describe;
    pageTitle.oninput=describe;
    panel.querySelectorAll('[data-insight]').forEach(b=>b.onclick=()=>{
      if(kind!==b.dataset.insight) choose(b.dataset.insight);
      entry.focus();
    });
    let busy=false,saved=false,lastBody,requestId;
    cancel.onclick=()=>panel.close();
    panel.oncancel=e=>{if(busy)e.preventDefault();};
    panel.onclose=()=>{panel.remove(); if(!saved) onCancel?.();};
    form.onsubmit=async e=>{
      e.preventDefault();
      if(busy) return;
      error.textContent='';
      if(!entry.value.trim()){entry.focus();return;}
      if(!page.value&&!pageTitle.value.trim()){target.open=true;pageTitle.focus();return;}
      const payload={kind,day,taskId:task?.id||'',text:entry.value.trim(),source:source.value.trim(),
        ...(page.value?{pageId:page.value}:{bookId:book.value,title:pageTitle.value.trim()})};
      const body=JSON.stringify(payload);
      if(body!==lastBody){
        requestId=Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
        lastBody=body;
      }
      busy=submit.disabled=cancel.disabled=find('fieldset').disabled=true;
      submit.textContent='Saving…';
      const controller=new AbortController();
      const timeout=setTimeout(()=>controller.abort(),15000);
      try{
        const editor=activeEditor();
        if(editor?.capturePageId===page.value){
          if(editor.id==='pgContent') window._pgFlush?.();
          else if(window._editorDirty) window._doSaveNote();
          if(!await persistDB()) throw Error('Save the open notebook page first.');
        }
        const res=await fetch('/api/insights',{method:'POST',signal:controller.signal,
          headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},
          body:JSON.stringify({...payload,requestId})});
        if(res.status===401) throw Error('Sign in again in another tab, then retry here.');
        const result=await res.json();
        if(!res.ok||!result.ok) throw Error(result.error||'Could not save. Please retry.');
        for(const [collection,item] of [['notebooks',result.book],['notes',result.page]]){
          const rows=db[collection]??=[];
          const existing=rows.find(r=>r.id===item.id);
          if(!existing) rows.push(item);
          else Object.assign(existing,item);
        }
        db.insightRoutes=result.routes;
        if(editor?.capturePageId===result.page.id) editor.applyCapture(result.page);
        saved=true;
        panel.close();
        onSaved?.(result.page);
        showQuickToast('Saved to '+result.page.title);
      }catch(err){
        error.textContent=['TypeError','SyntaxError','AbortError'].includes(err.name)?
          'Save unconfirmed. Check your connection and retry here.':err.message;
        busy=submit.disabled=cancel.disabled=find('fieldset').disabled=false;
        submit.textContent='Retry save';
      }finally{clearTimeout(timeout);}
    };
    document.body.append(panel);
    panel.showModal();
    entry.setSelectionRange(text.length,text.length);
  }
  return {open,button,shortcuts,trackEditor,beforeSync};
})();
if(typeof module!=='undefined') module.exports=Insights;
