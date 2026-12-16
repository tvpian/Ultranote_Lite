// Research sources stay on their original note records.
const Library = (() => {
  const e = htmlesc;
  let studyOnly=false;
  let query = '', tag = '', papersOnly = true;
  const picked = new Set();
  const pdfs = n => (n.attachments||[]).filter(a=>a.type==='application/pdf');
  const citation = n => [n.author, n.year && '('+n.year+')', n.title, n.doi].filter(Boolean).join('. ');
  const tags = n => (n.tags||[]).map(t=>String(t).toLowerCase());
  const paper = n => tags(n).includes('paper') || n.doi || pdfs(n).length;
  function bibtex(n) {
    const clean = x=>String(x).replace(/[{}\\]/g,'').replace(/([%&#_$])/g,'\\$1');
    const fields = ['title','author','year','doi'].filter(k=>n[k]).map(k=>`  ${k} = {${clean(n[k])}}`);
    return '@misc{ultra'+String(n.id).replace(/[^a-z0-9]/gi,'')+',\n'+fields.join(',\n')+'\n}';
  }
  function modal(title, html) {
    const dialog = document.createElement('dialog');
    dialog.className='studio reader';
    dialog.innerHTML = `<div class="work-row"><h2>${e(title)}</h2><button class="btn" data-close>Close</button></div>${html}`;
    document.body.append(dialog);
    dialog.querySelector('[data-close]').onclick=()=>dialog.close();
    dialog.onclose=()=>dialog.remove();
    dialog.showModal();
    return dialog;
  }
  function metadata(n) {
    const d = modal(n.title,`<form class="work-row">
      ${['author','year','doi'].map(k=>`<label>${k==='doi'?'DOI':k}<input name="${k}" value="${e(n[k])}"></label>`).join('')}
      <button class="btn acc">Save citation</button></form>`);
    d.querySelector('form').onsubmit = ev=>{
      ev.preventDefault();
      const data = Object.fromEntries(new FormData(ev.target));
      updateNote(n.id,{...data,tags:[...new Set([...(n.tags||[]),'paper'])]});
      d.close();draw();
    };
  }
  function annotate(n,a,page=1) {
    const src = attachmentSrc(a);
    if (!/^\/api\/attachments\/|^data:application\/pdf;base64,/i.test(src)) return;
    // Refresh the text index after page annotations change.
    const d = modal(a.name,`<div class="paper-reader"><iframe title="PDF reader"></iframe>
      <section><form><label>Page <input name="page" type="number" min="1" required value="1"></label>
      <textarea name="comment" required placeholder="Quote or annotation" aria-label="Page annotation"></textarea>
      <button class="btn acc">Save annotation</button></form><div data-comments></div></section></div>`);
    d.onclose=()=>{ d.remove(); if(route==='library') draw(); };
    const frame = d.querySelector('iframe');
    frame.src=src+'#page='+page;
    const form=d.querySelector('form');
    form.elements.page.value=page;
    function list() {
      const comments=(n.annotations||[]).filter(c=>c.file===a.id);
      d.querySelector('[data-comments]').innerHTML=comments.map(c=>
        `<button class="work-task" data-page="${e(c.page)}">p. ${e(c.page)} · ${e(c.text)}</button>`).join('');
      d.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>{
        form.elements.page.value=b.dataset.page;
        frame.src=src+'#page='+Number(b.dataset.page);
      });
    }
    form.onsubmit=ev=>{
      ev.preventDefault();
      const text=form.elements.comment.value.trim();
      if (!text) return;
      const page=Number(form.elements.page.value);
      updateNote(n.id,{annotations:[...(n.annotations||[]),{file:a.id,page,text,createdAt:nowISO()}]});
      form.elements.comment.value='';list();
    };
    list();
  }

  function draw() {
    const notes=db.notes.filter(n=>!n.deletedAt).sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')));
    const byId=new Map(notes.map(n=>[n.id,n]));
    for (const id of picked) if (!byId.has(id)) picked.delete(id);
    const allTags=[...new Set(notes.flatMap(tags))].sort();
    const index=notes.map(n=>({n,isPaper:paper(n),tags:tags(n),text:
      [citation(n),n.content,...tags(n),...(n.annotations||[]).map(c=>c.text)].join(' ').toLowerCase()}));
    content.innerHTML=`<section class="studio">
      <div class="work-row"><h2>Library</h2><label class="btn">Import PDF<input hidden type="file" id="importPaper" accept="application/pdf"></label></div>
      <div class="work-row"><input type="search" id="libraryQuery" placeholder="Search text, authors or annotations" aria-label="Search library" value="${e(query)}">
      <select id="libraryKind" aria-label="Source type"><option value="papers">Papers</option><option value="study" ${studyOnly?'selected':''}>Study notes</option><option value="all" ${papersOnly||studyOnly?'':'selected'}>All notes</option></select>
      <select id="libraryTag" aria-label="Tag"><option value="">All tags</option>${allTags.map(t=>`<option ${t===tag?'selected':''} value="${e(t)}">#${e(t)}</option>`).join('')}</select></div>
      <div class="work-row"><strong id="picked"></strong><button class="btn" id="clearPicked">Clear</button>
      <button class="btn" id="bib">Export BibTeX</button><button class="btn" id="comparePapers">Compare papers</button><button class="btn" id="synthesis">Create synthesis</button>
      <button class="btn" id="askLocal">Ask UltraNote</button></div>
      <p id="libraryStatus" role="status"></p><div id="sources"></div></section>`;
    const get=id=>document.getElementById(id);
    CompactLists.actions(get('picked').parentElement,'Source actions');
    const chosen=()=>notes.filter(n=>picked.has(n.id));
    const status=msg=>{if(get('libraryStatus')) get('libraryStatus').textContent=msg;};
    const count=()=>get('picked').textContent=picked.size+' selected';
    let matches=[];
    function show() {
      count();
      const terms=query.toLowerCase().trim().split(/\s+/).filter(Boolean);
      matches=index.filter(x=>(studyOnly?SourceNotes.eligible(x.n):!papersOnly||x.isPaper)&&(!tag||x.tags.includes(tag))&&terms.every(t=>x.text.includes(t))).map(x=>x.n);
      status(matches.length ? matches.length+' sources' : 'No matches. Try All notes or import a PDF.');
      CompactLists.attach(get('sources'),'library sources',{key:[query,papersOnly,studyOnly,tag],data:matches,render:n=>`<article class="work-task" data-source="${e(n.id)}">
        <div class="work-row"><input type="checkbox" aria-label="Select ${e(n.title)}" ${picked.has(n.id)?'checked':''}>
        <button data-read>${e(n.title || 'Untitled')}</button>${SourceNotes.eligible(n)?'<button class="btn" data-deep>Deep read</button>':''}<button class="btn" data-cite>Citation</button>
        ${pdfs(n).map((a,i)=>`<button class="btn" data-pdf="${i}">Annotate · ${e(a.name)}</button>`).join('')}</div>
        <small>${e(citation(n))} · ${e(tags(n).map(t=>'#'+t).join(' '))}</small></article>`});
    }
    get('sources').onclick=async ev=>{
      const row=ev.target.closest('[data-source]');
      if (!row) return;
      const n=byId.get(row.dataset.source), el=ev.target;
      if (el.type==='checkbox') {if(el.checked) picked.add(n.id);else picked.delete(n.id);count();}
      if (el.hasAttribute('data-read')) openNote(n.id);
      if (el.hasAttribute('data-deep')&&await persistDB()) DeepReader.open(n.id,{refresh:draw});
      if (el.hasAttribute('data-cite')) metadata(n);
      if (el.hasAttribute('data-pdf')) annotate(n,pdfs(n)[Number(el.dataset.pdf)]);
    };
    get('libraryQuery').oninput=ev=>{query=ev.target.value;show();};
    get('libraryKind').onchange=ev=>{papersOnly=ev.target.value==='papers';studyOnly=ev.target.value==='study';show();};
    get('libraryTag').onchange=ev=>{tag=ev.target.value;show();};
    get('clearPicked').onclick=()=>{picked.clear();show();};
    get('importPaper').onchange=async ev=>{
      const file=ev.target.files[0];
      if (!file) return;
      try {
        if (!(await file.slice(0,5).text()).startsWith('%PDF-')) throw Error('Choose a PDF file.');
        const a=await uploadAttachmentFile(file);
        const n=createNote({title:file.name.replace(/\.pdf$/i,''),tags:['paper'],content:'# Reading notes\n'});
        updateNote(n.id,{attachments:[a]});
        if (route==='library') {query=tag='';studyOnly=false;papersOnly=true;draw();metadata(n);}
      } catch(err) {status(err.message);}
    };
    get('bib').onclick=()=>{
      const list=picked.size?chosen():matches;
      if (!list.length) return status('Select at least one source.');
      const a=document.createElement('a');
      a.href=URL.createObjectURL(new Blob([list.map(bibtex).join('\n\n')],{type:'text/plain'}));
      a.download='references.bib';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    };
    get('comparePapers').onclick=async()=>{
      const keys=chosen().filter(paper).map(n=>'note:'+n.id);
      if(!keys.length) return status('Select papers to compare.');
      if(await persistDB()) ResearchLab.open(keys);
      else status('Save failed. Reconnect and try again.');
    };
    get('synthesis').onclick=()=>{
      if (!picked.size) return status('Select sources for your synthesis.');
      const list=chosen();
      const body=list.map(n=>`## [[${n.title}]]\n${citation(n)}\n\n${(n.annotations||[]).map(c=>'> p. '+c.page+' — '+c.text).join('\n')}`).join('\n\n');
      const draft=createNote({title:'Synthesis · '+todayKey(),tags:['synthesis'],content:'# Shared findings\n\n# Differences and open questions\n\n'+body});
      updateNote(draft.id,{links:list.map(n=>n.id)});openNote(draft.id);
    };
    get('askLocal').onclick=()=>{
      const list=picked.size?chosen():matches.slice(0,6);
      if (!list.length || list.length>6) return status('Select 1–6 sources first.');
      window.askSources=list.map(n=>'notes:'+n.id);
      _navPush();route='ask';render();
    };
    show();
  }
  function openPage(note,file,page){
    const n=db.notes.find(n=>!n.deletedAt&&n.id===note);
    const a=n&&pdfs(n).find(a=>a.id===file);
    if(a) annotate(n,a,page);
    else showQuickToast('PDF unavailable. Reload the workspace.');
  }
  return {draw,openPage};
})();
