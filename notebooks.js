// Notebook views use the same notes, tasks and archive as Vault and Review.
const Notebooks=(()=>{
  const e=value=>htmlesc(value);
  const colors={Iris:'#7265de',Ocean:'#297ec8',Jade:'#138977',Amber:'#ca7d19',Rose:'#cf5377',Slate:'#697b96'};
  const label=p=>p.title||'Untitled';
  const match=(row,q)=>[row.title,row.content,...(row.tags||[]).map(t=>'#'+t)].join(' ').toLowerCase().includes(q.trim().toLowerCase());
  const updated=row=>row.updatedAt||row.createdAt||'';
  const recent=(a,b)=>updated(b).localeCompare(updated(a));
  const count=(n,word)=>n+' '+word+(n===1?'':'s');
  function date(row){
    const d=new Date(updated(row));
    return Number.isFinite(+d)?d.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}):'';
  }
  const regular=b=>b && !b.deletedAt && !b.system && b.name!=='People' && b.title;
  function hierarchy(books){
    const map=new Map(books.filter(regular).map(b=>[b.id,b]));
    function path(book){
      const chain=[],seen=new Set();
      while(book && !seen.has(book.id)){
        seen.add(book.id);
        chain.unshift(book);
        book=map.get(book.parentId);
      }
      return chain;
    }
    const names=new Map([...map].map(([id,b])=>[id,path(b).map(label).join(' / ')]));
    const list=[...map.values()].sort((a,b)=>names.get(a.id).localeCompare(names.get(b.id)));
    return {map,names,list,path};
  }
  // Child rows follow their parents even when a subpage was created later.
  // Orphans from older clients remain visible and can be moved back into place.
  function ordered(pages){
    const groups=new Map(),rows=[],seen=new Set();
    for(const p of pages){
      if(!groups.has(p.parentPageId)) groups.set(p.parentPageId,[]);
      groups.get(p.parentPageId).push(p);
    }
    for(const p of pages.filter(p=>!p.parentPageId)){
      rows.push(p,...(groups.get(p.id)||[]));
    }
    rows.forEach(p=>seen.add(p.id));
    return rows.concat(pages.filter(p=>!seen.has(p.id)));
  }
  const templates={
    question:['Research question','question','## Question\n\n## Hypothesis\n\n## What would change my mind?\n\n## Next test\n- [ ] '],
    paper:['Paper review','paper-review','## Source and citation\n\n## Main claim\n\n## Method and baselines\n\n## Evidence and page numbers\n\n## Limitations\n\n## Connections\n\n## Follow-up\n- [ ] '],
    experiment:['Experiment log','experiment','## Goal\n\n## Setup, version and seed\n\n## Baseline and success criteria\n\n## Observations and failures\n\n## Interpretation\n\n## Next run\n- [ ] '],
    meeting:['Meeting notes','meeting','## Participants\n\n## Discussion\n\n## Decisions\n\n## Next actions\n- [ ] '],
  };
  function fromTemplate(book,key){
    const [title,tag,content]=templates[key];
    return createPage({title:title+' · '+todayKey(),notebookId:book.id,content,tags:[tag]});
  }
  function cover(book){
    const tone=Object.hasOwn(colors,book.color)?colors[book.color]:null;
    return `<span class="book-cover" aria-hidden="true"${tone?` data-custom style="--tone:${tone}"`:''}><i></i></span>`;
  }
  const recentKey='un.recentPages';
  function historyIds(){
    try{
      const ids=JSON.parse(localStorage.getItem(recentKey));
      return Array.isArray(ids)?ids:[];
    }catch{return [];}
  }
  function remember(id){
    try{localStorage.setItem(recentKey,JSON.stringify([id,...historyIds().filter(i=>i!==id)].slice(0,30)));}catch{}
  }
  function dialog(title,fields,ok,onSave){
    const d=document.createElement('dialog');
    d.className='studio reader book-dialog';
    d.setAttribute('aria-label',title);
    d.innerHTML=`<form><h2>${e(title)}</h2>${fields}<p role="status"></p>
      <div class="book-flex"><button type="button" class="btn" data-close>Cancel</button>
        <button class="btn acc" value="move">${e(ok)}</button></div></form>`;
    d.querySelector('[data-close]').onclick=()=>d.close();
    d.onclose=()=>d.remove();
    const form=d.querySelector('form');
    form.onsubmit=ev=>{
      ev.preventDefault();
      const error=onSave(Object.fromEntries(new FormData(form)));
      if(error) d.querySelector('[role=status]').textContent=error;
      else d.close();
    };
    document.body.append(d);
    d.showModal();
    return form;
  }
  function options(list,names,selected){
    return list.map(b=>`<option value="${e(b.id)}" ${b.id===selected?'selected':''}>${e(names.get(b.id))}</option>`).join('');
  }
  function edit(book,parentId){
    const color=book?.color||'';
    const choices=Object.keys(colors).map(name=>`<option ${color===name?'selected':''}>${name}</option>`).join('');
    dialog(book?'Edit notebook':'New notebook',`
      <label>Title<input name="title" required maxlength="200" autofocus value="${e(book?.title)}" placeholder="e.g. Robot learning"></label>
      <label>Description<textarea rows="2" name="description" placeholder="What are you studying?">${e(book?.description)}</textarea></label>
      <label>Cover color<select name="color" data-no-fancy><option value="">Theme accent</option>${choices}</select></label>
      ${book?'':`<label>Start with<select name="starter" data-no-fancy><option value="">Empty notebook</option>
        <option value="research">Research project · 3 pages</option></select></label>
        <small>The research starter includes a question, paper review and experiment log.</small>`}`,
      book?'Save changes':'Create notebook',({title,description,color,starter})=>{
        title=title.trim();
        if(!title) return 'Enter a notebook title.';
        if(book){
          updateNotebook(book.id,{title,description:description.trim(),color});
          render();
        }else{
          const created=createNotebook({title,description:description.trim()});
          updateNotebook(created.id,{color,parentId:parentId||null});
          if(starter) for(const key of ['question','paper','experiment']) fromTemplate(created,key);
          openNotebookContext(created.id);
        }
      });
  }
  function moveBook(book){
    const {list,path,names}=hierarchy(db.notebooks);
    const available=list.filter(b=>!path(b).some(parent=>parent.id===book.id));
    dialog('Move notebook',`<label>Move inside<select name="parent" data-no-fancy><option value="">Top level</option>
      ${options(available,names,book.parentId)}</select></label>`,'Move',({parent})=>{
      updateNotebook(book.id,{parentId:parent||null});
      renderNotebooks();
    });
  }
  function visit(p){
    _navPush();
    currentNotebookId=p.notebookId;
    currentPageId=p.id;
    route='notebooks';
    render();
  }
  function quickCreate(book,key){
    const defaultPage=getNotebookPages(book.id).find(p=>p.id===book.templatePageId);
    const page=key?fromTemplate(book,key):createPage({title:'Untitled',notebookId:book.id,
      content:defaultPage?.content||'',tags:[...(defaultPage?.tags||[])]});
    visit(page);
    document.getElementById('pgTitle')?.select();
  }
  function snippet(p,q=''){
    const text=(p.content||'').replace(/^#{1,6}\s+/gm,'').replace(/^\s*-\s*\[[ xX]\]\s*/gm,'')
      .replace(/\n+/g,' · ').replace(/\s+/g,' ').trim().replace(/\s*·\s*$/,'');
    const start=q?Math.max(0,text.toLowerCase().indexOf(q.toLowerCase())-35):0;
    return e((start?'…':'')+LinkLabels.plain(text.slice(start,start+150)).replace(/^[#\s]+/,'')+(text.length>start+150?'…':''));
  }
  function pageLink(p,subtitle){
    return `<button class="book-page" data-visit="${e(p.id)}"><strong>${e(label(p))}</strong>
      <small>${e(subtitle)}</small></button>`;
  }
  let query='',sort='recent',pins=false;
  function home(){
    const {list,names,map}=hierarchy(db.notebooks||[]);
    const pages=new Map(),groups=new Map(list.map(b=>[b.id,[]]));
    for(const p of db.notes){
      if(p.deletedAt || p.type!=='page' || !map.has(p.notebookId)) continue;
      pages.set(p.id,p);
      groups.get(p.notebookId).push(p);
    }
    const tasks=new Map();
    for(const t of db.tasks||[]){
      const bookId=pages.get(t.noteId)?.notebookId;
      if(bookId && !t.deletedAt && ['TODO','BACKLOG'].includes(t.status)) tasks.set(bookId,(tasks.get(bookId)||0)+1);
    }
    const last=new Map(list.map(b=>[b.id,[b,...groups.get(b.id)].sort(recent)[0]]));
    const recents=historyIds().map(id=>pages.get(id)).filter(Boolean).slice(0,3);
    const prompts=renderReferencePromptsCard('notebooks');
    content.innerHTML=`<div class="studio books" id="bookHome">
      <div class="work-row"><h2>Notebooks</h2><button class="btn acc" id="newNotebook">+ New notebook</button></div>
      <div class="work-row book-search"><input id="bookSearch" type="search" aria-label="Search notebooks and pages" placeholder="Search notebooks, page text or #tags" value="${e(query)}">
        <button class="btn" id="bookPins" aria-pressed="${pins}">Pinned</button>
        <select aria-label="Sort notebooks" data-no-fancy id="bookSort"><option value="recent">Recently edited</option><option value="name">A–Z</option><option value="size">Most pages</option></select></div>
      <div id="bookResults"></div>
      ${prompts?`<details class="book-reference"><summary>Reference prompts</summary>${prompts}</details>`:''}</div>`;
    const root=document.getElementById('bookHome'),results=root.querySelector('#bookResults');
    const search=root.querySelector('#bookSearch'),select=root.querySelector('#bookSort');
    select.value=sort;
    wireReferencePromptsCard();
    function draw(){
      const q=query.trim().toLowerCase();
      const visible=list.filter(b=>(!pins||b.pinned) && (!q||(names.get(b.id)+' '+(b.description||'')).toLowerCase().includes(q)));
      if(sort==='recent') visible.sort((a,b)=>recent(last.get(a.id),last.get(b.id)));
      if(sort==='size') visible.sort((a,b)=>groups.get(b.id).length-groups.get(a.id).length);
      const hits=(q||pins)?[...pages.values()].filter(p=>(!pins||p.pinned) && match(p,q)).sort(recent):[];
      results.innerHTML=`${!q&&!pins&&recents.length?`<h3>Continue writing</h3><div class="book-resume">
        ${recents.map(p=>pageLink(p,names.get(p.notebookId))).join('')}</div>`:''}
        ${hits.length?`<h3>${pins?'Pinned pages':'Matching pages'} · ${hits.length}</h3><div class="book-hits">
          ${hits.map(p=>`<button class="book-page" data-visit="${e(p.id)}"><strong>${e(label(p))}</strong>
            <small>${e(names.get(p.notebookId))} · ${snippet(p,q)}</small></button>`).join('')}</div>`:''}
        ${visible.length?`<h3>${pins?'Pinned notebooks':'Notebooks'} · ${visible.length}</h3>
        <div class="book-grid">${visible.map(b=>{
          const id=e(b.id),rows=groups.get(b.id);
          return `<article class="book-card">
            <div class="book-flex">${cover(b)}<button class="btn" data-pin-book="${id}" aria-pressed="${!!b.pinned}">${b.pinned?'Unpin':'Pin'}</button></div>
            <button class="book-open" data-open-nb="${id}"><strong>${e(names.get(b.id))}</strong>
              <small>${e(b.description||'')}</small></button>
            <small>${count(rows.length,'page')} · ${tasks.get(b.id)||0} open · ${e(date(last.get(b.id)))}</small>
            <div class="book-actions"><button class="btn" data-quick="${id}">+ Page</button>
              <button class="btn" data-rename-nb="${id}">Edit</button><button class="btn" data-parent="${id}">Move</button>
              <button class="btn" data-delete-nb="${id}" aria-label="Delete ${e(b.title)}" title="Delete notebook">Delete</button></div></article>`;
        }).join('')}</div>`:''}
        ${visible.length||hits.length?'':`<div class="book-empty"><h3>${q||pins?'No matches':'Create your first notebook'}</h3>
          ${q||pins?'<button class="btn" data-reset>Clear filters</button>':'<p>Start with a blank notebook or a research question, a paper review and an experiment log.</p><button class="btn" data-create>Choose a starting point</button>'}</div>`}`;
      CompactLists.attach(results.querySelector('.book-grid'),'notebooks',{key:[q,pins]});
      CompactLists.attach(results.querySelector('.book-hits'),'matching pages',{key:[q,pins],mobile:5});
    }
    root.querySelector('#newNotebook').onclick=()=>edit();
    search.oninput=()=>{query=search.value;draw();};
    select.onchange=()=>{sort=select.value;draw();};
    root.querySelector('#bookPins').onclick=ev=>{pins=!pins;ev.currentTarget.setAttribute('aria-pressed',pins);draw();};
    results.onclick=async ev=>{
      const button=ev.target.closest('button');
      if(!button){
        const title=ev.target.closest('.book-card')?.querySelector('[data-open-nb]');
        if(title) openNotebookContext(title.dataset.openNb);
        return;
      }
      const d=button.dataset;
      if('reset' in d){query=search.value='';pins=false;root.querySelector('#bookPins').setAttribute('aria-pressed',false);draw();}
      if('create' in d) edit();
      if(d.visit) visit(pages.get(d.visit));
      if(d.openNb) openNotebookContext(d.openNb);
      if(d.quick) quickCreate(map.get(d.quick));
      if(d.parent) moveBook(map.get(d.parent));
      if(d.renameNb) edit(map.get(d.renameNb));
      if(d.pinBook){updateNotebook(d.pinBook,{pinned:!map.get(d.pinBook).pinned});draw();}
      if(d.deleteNb){
        const book=map.get(d.deleteNb);
        if(await showConfirm(`Delete “${book.title}”? ${count(groups.get(book.id).length,'page')} will move to Trash. Nested notebooks will move up one level.`,'Delete','Cancel')){
          deleteNotebook(book.id);renderNotebooks();
        }
      }
    };
    draw();
  }

  async function ask(ids){
    window._pgFlush?.();
    const origin=document.getElementById('bookOverview')||document.getElementById('pgContent');
    if(!await persistDB()) return showQuickToast('Save failed. Try again after reconnecting.');
    if(origin?.isConnected) Ask.start(ids);
  }
  function exportBook(book){
    window._pgFlush?.();
    const pages=ordered(getNotebookPages(book.id));
    const lines=['# '+book.title,book.description||'', '_Exported '+todayKey()+' · '+count(pages.length,'page')+'_'];
    for(const p of pages){
      lines.push('---',(p.parentPageId?'### ':'## ')+label(p));
      if(p.tags?.length) lines.push(p.tags.map(t=>'#'+t).join(' '));
      lines.push(p.content||'_(empty page)_');
    }
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([lines.join('\n\n')],{type:'text/markdown'}));
    a.download=book.title.replace(/[^\p{L}\p{N}]+/gu,'_')+'.md';
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  }
  function all(){
    if(window._navHistory?.at(-1)?.route==='notebooks' && !window._navHistory.at(-1).notebookId) window._navHistory.pop();
    currentNotebookId=currentPageId=null;
    route='notebooks';
    render();
  }
  // Keep stable IDs only. Changes to the original appear on the next render.
  function sources(data,bookId){
    const rows=new Map();
    const add=(key,type,title,row)=>rows.set(key,{id:key,type,title:title||'Untitled',row});
    for(const n of data.notes){
      if(n.deletedAt || n.notebookId===bookId) continue;
      const paper=n.doi || n.tags?.some(t=>String(t).toLowerCase()==='paper') ||
        n.attachments?.some(a=>a.type==='application/pdf');
      if(paper || !n.type || n.type==='note' || n.type==='idea')
        add('notes:'+n.id,paper?'Paper':'Note',n.title,n);
    }
    for(const l of data.links||[]) if(!l.deletedAt)
      add('links:'+l.id,'Reading',l.metadata?.title||l.title||l.url,l);
    for(const r of data.researchLab||[]) if(!r.deletedAt)
      add('lab:'+r.id,'Lab',r.title,r);
    return rows;
  }
  function pickSource(available,onAdd){
    const form=dialog('Link a source',`<label>Find by title, tag, author or URL
      <input type="search" name="search" autofocus placeholder="Search saved sources"></label>
      <label>Collection<select name="type" data-no-fancy><option value="">All sources</option>
      <option>Paper</option><option>Reading</option><option>Lab</option><option>Note</option></select></label>
      <label>Results<select name="source" size="6" required data-no-fancy></select></label>
      <small>Links update with the original. Removing a link leaves the original intact.</small>`,'Link source',({source})=>{
      if(!source) return 'Choose a source.';
      onAdd(source);
    });
    const f=form.elements;
    function filter(){
      const q=f.search.value.trim().toLowerCase();
      const matches=available.filter(({type,title,row})=>(!f.type.value || f.type.value===type) &&
        [title,row.url,row.doi,row.author,row.metadata?.authors,...(row.tags||[]).map(t=>'#'+t)].join(' ').toLowerCase().includes(q));
      f.source.replaceChildren(...matches.slice(0,100).map(r=>new Option(r.type+' · '+r.title,r.id)));
      form.querySelector('[role=status]').textContent=matches.length>100?'Showing 100 results. Type to narrow the list.':
        matches.length?'':'No matching sources to link.';
      form.querySelector('.acc').disabled=!matches.length;
    }
    f.search.oninput=f.type.onchange=filter;
    filter();
  }
  function overview(book,pages){
    const {list,path}=hierarchy(db.notebooks);
    const sub=list.filter(b=>b.parentId===book.id);
    const byId=new Map(pages.map(p=>[p.id,p]));
    const tasks=db.tasks.filter(t=>!t.deletedAt && byId.has(t.noteId) && ['TODO','BACKLOG'].includes(t.status))
      .sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999'));
    const last=historyIds().map(id=>byId.get(id)).find(Boolean);
    const tags=[...new Set(pages.flatMap(p=>p.tags||[]))].sort();
    const selected=new Set();
    const catalog=sources(db,book.id);
    const linked=new Set(book.sourceIds||[]);
    const tpl=byId.get(book.templatePageId);
    content.innerHTML=`<div class="studio books" id="bookOverview">
      <div class="book-actions book-breadcrumb"><button class="btn" id="backToNbs">← All notebooks</button>
        ${path(book).slice(0,-1).map(b=>`<button class="btn" data-book="${e(b.id)}">${e(b.title)}</button>`).join('')}
        <button class="btn" id="nbExportMd">Export .md</button>
        <button class="btn" id="bookAddChild">+ Notebook inside</button></div>
      <div class="book-mast">${cover(book)}<div><h2>${e(book.title)}</h2>
        <small>${count(pages.length,'page')} · ${tasks.length} open tasks${book.description?' · '+e(book.description):''}</small></div>
        <div class="book-actions">${last?`<button class="btn" data-visit="${e(last.id)}" title="${e(label(last))}">Resume</button>`:''}
          <button class="btn acc" id="newPage">+ New page</button></div></div>
      ${sub.length?`<div class="work-row"><strong>Inside</strong>${sub.map(b=>`<button class="btn" data-book="${e(b.id)}">${e(label(b))}</button>`).join('')}</div>`:''}
      <div class="book-templates"><div class="book-flex"><h3>Start from a template</h3>
        ${tpl?`<small>New page uses ${e(label(tpl))}</small>`:''}</div>
        <div class="book-choices">${Object.entries(templates).map(([key,[name]])=>`<button data-template="${key}"><span>+</span>${name}</button>`).join('')}</div>
      </div>
      <div class="book-jump book-actions">
        <button class="btn" data-jump="bookPagesPanel">Pages</button>
        <button class="btn" data-jump="bookSourcePanel">Sources</button>
        <button class="btn" data-jump="bookTaskPanel">Tasks · ${tasks.length}</button></div>
      <div class="book-columns">
        <section class="book-box" id="bookPagesPanel"><div class="book-flex"><h3 id="bookCount">Pages</h3>
          <div class="book-actions"><button class="btn" id="bookClear" hidden>Clear</button>
          <button class="btn" id="bookAsk" disabled>Ask UltraNote</button></div></div>
          <div class="work-row book-filters">
            <input type="search" id="bookFind" placeholder="Find a page or phrase" aria-label="Search in notebook">
            <select id="bookTags" data-no-fancy aria-label="Filter pages by tag"><option value="">All tags</option>
              ${tags.map(t=>`<option value="${e(t)}">#${e(t)}</option>`).join('')}</select>
            <select id="bookOrder" data-no-fancy aria-label="Page order"><option value="manual">Page order</option><option value="latest">Recent</option><option value="pins">Pinned</option><option value="az">A–Z</option></select>
          </div><div id="bookPages"></div>
        </section>
        <div class="book-side">
        <section class="book-box" id="bookSourcePanel">
          <div class="book-flex"><h3>Sources</h3><button id="bookLink" class="btn">+ Link source</button></div>
          <div id="linkedSources"></div><button class="btn book-ask-mobile" id="sourceAsk" hidden>Ask</button>
        </section>
        <section class="book-box book-task-list" id="bookTaskPanel"><h3>Open tasks · ${tasks.length}</h3>
          ${tasks.map(t=>`<div class="book-task">
            <button class="btn" data-done="${e(t.id)}" aria-label="Complete ${e(t.title)}" title="Mark done">✓</button>
            <div><button data-task="${e(t.id)}">${e(LinkLabels.plain(t.title))}</button>
              <small>${t.due?e(t.due)+' · ':''}<button data-visit="${e(t.noteId)}">${e(label(byId.get(t.noteId)))}</button></small></div>
            </div>`).join('')||'<p>Use → Task below a page checklist to track work here.</p>'}
        </section></div>
      </div></div>`;
    const root=document.getElementById('bookOverview'),get=id=>root.querySelector('#'+id);
    CompactLists.attach(get('bookTaskPanel'),'notebook tasks',{items:'.book-task',inside:true,key:book.id,search:true});
    const askBtn=get('bookAsk');
    function drawSources(){
      get('linkedSources').innerHTML=[...linked].map(id=>catalog.get(id)).filter(Boolean).map(s=>
        `<div class="book-entry">
          <input type="checkbox" data-pick-page="${e(s.id)}" aria-label="Select ${e(s.title)} for Ask UltraNote">
          <button class="book-page" data-source="${e(s.id)}"><strong>${e(s.title)}</strong><small>${s.type}</small></button>
          <button class="btn" title="Unlink source" aria-label="Unlink ${e(s.title)}" data-unlink="${e(s.id)}">×</button>
        </div>`).join('')||'<p>Link a paper, a Reading entry, a Lab record or a note to use with your pages.</p>';
      CompactLists.attach(get('linkedSources'),'linked sources',{items:'.book-entry',key:book.id,search:true});
      selection();
    }
    function changeSources(){
      updateNotebook(book.id,{sourceIds:[...linked]});
      drawSources();
    }
    get('bookLink').onclick=()=>pickSource([...catalog.values()].filter(s=>!linked.has(s.id)),id=>{
      linked.add(id);
      changeSources();
    });
    function selection(){
      askBtn.disabled=!selected.size;
      askBtn.textContent=selected.size?'Ask · '+selected.size+'/6':'Ask UltraNote';
      get('bookClear').hidden=!selected.size;
      get('sourceAsk').hidden=!selected.size;
      get('sourceAsk').textContent=askBtn.textContent;
      root.querySelectorAll('[data-pick-page]').forEach(c=>{
        c.checked=selected.has(c.dataset.pickPage);
        c.disabled=!c.checked && selected.size>=6;
      });
    }
    function draw(){
      const q=get('bookFind').value.trim(),tag=get('bookTags').value,order=get('bookOrder').value;
      const rows=ordered(pages).filter(p=>(!q||match(p,q))&&(!tag||p.tags?.includes(tag))&&(order!=='pins'||p.pinned));
      if(order==='latest') rows.sort(recent);
      if(order==='az') rows.sort((a,b)=>label(a).localeCompare(label(b)));
      get('bookCount').textContent='Pages · '+rows.length;
      get('bookPages').innerHTML=rows.map(p=>{
        const parent=byId.get(p.parentPageId);
        return `<div class="book-entry">
          <input type="checkbox" data-pick-page="notes:${e(p.id)}" aria-label="Select ${e(label(p))} for Ask UltraNote">
          <button class="book-page" data-visit="${e(p.id)}">
            <strong>${parent?'↳ ':''}${e(label(p))}</strong>
            <small>${parent?e(label(parent))+' / ':''}${snippet(p,q)||'Blank page'}</small>
            <small class="book-stamp">${e(date(p))} ${p.tags?.length?' · '+e(p.tags.map(t=>'#'+t).join(' ')):''}</small>
          </button><button class="btn" data-pin-page="${e(p.id)}" aria-pressed="${!!p.pinned}">${p.pinned?'Unpin':'Pin'}</button>
        </div>`;
      }).join('')||`<p>${pages.length?'No matching pages.':'Create a page above to start writing.'}</p>`;
      CompactLists.attach(get('bookPages'),'notebook pages',{items:'.book-entry',key:[book.id,q,tag,order],mobile:5,desktop:8});
      selection();
    }
    get('bookFind').oninput=get('bookTags').onchange=get('bookOrder').onchange=draw;
    root.onchange=ev=>{
      const id=ev.target.dataset.pickPage;
      if(!id) return;
      if(ev.target.checked) selected.add(id); else selected.delete(id);
      selection();
    };
    root.onclick=ev=>{
      const button=ev.target.closest('button');
      if(!button) return;
      const d=button.dataset;
      if(d.visit) visit(byId.get(d.visit));
      if(d.source) Ask.openSource({id:d.source});
      if(d.unlink){linked.delete(d.unlink);selected.delete(d.unlink);changeSources();}
      if(d.book) openNotebookContext(d.book);
      if(d.template) quickCreate(book,d.template);
      if(d.pinPage){updateNote(d.pinPage,{pinned:!byId.get(d.pinPage).pinned});draw();}
      if(d.task) openTaskModal(d.task);
      if(d.done){setTaskStatus(d.done,'DONE');render();}
      if(d.jump) get(d.jump).scrollIntoView({block:'start'});
      if(button.id==='bookAsk'||button.id==='sourceAsk') ask([...selected]);
      if(button.id==='bookClear'){selected.clear();selection();}
      if(button.id==='newPage') quickCreate(book);
      if(button.id==='nbExportMd') exportBook(book);
      if(button.id==='backToNbs') all();
      if(button.id==='bookAddChild') edit(null,book.id);
    };
    drawSources();
    draw();
  }

  function movePage(p){
    window._pgFlush?.();
    const {list,names,map}=hierarchy(db.notebooks);
    const old=map.get(p.notebookId);
    if(!old) return;
    const children=getNotebookPages(old.id).filter(c=>c.parentPageId===p.id);
    const form=dialog('Move page',`<label>Notebook<select name="book" data-no-fancy>${options(list,names,old.id)}</select></label>
      ${children.length?`<p>${count(children.length,'subpage')} will move with this page.</p>`:
        '<label>Parent page<select name="parent" data-no-fancy></select></label>'}`,'Move',({book,parent})=>{
      const dest=map.get(book);
      if(!regular(dest)||p.deletedAt) return 'Reopen the notebook and try again.';
      const rows=getNotebookPages(book);
      if(parent && (children.length || !rows.some(r=>r.id===parent && !r.parentPageId && r.id!==p.id))) return 'Choose a top-level parent.';
      if(old.id===book && (p.parentPageId||'')===(parent||'')) return;
      const nextOrder=rows.reduce((n,r)=>Math.max(n,r.sortOrder||0),-1)+1;
      updateNote(p.id,{notebookId:book,parentPageId:parent||null,sortOrder:nextOrder});
      if(old.id!==book){
        children.forEach((c,i)=>updateNote(c.id,{notebookId:book,sortOrder:nextOrder+1+i}));
        const moved=new Set([p,...children].map(r=>r.id));
        updateNotebook(old.id,{collapsedPageIds:(old.collapsedPageIds||[]).filter(id=>!moved.has(id)),
          ...(moved.has(old.templatePageId)?{templatePageId:null}:{})});
      }
      if(parent) updateNotebook(book,{collapsedPageIds:(dest.collapsedPageIds||[]).filter(id=>id!==parent)});
      currentNotebookId=book;
      renderNotebookDetail(book);
    });
    if(!children.length){
      const target=form.elements.book;
      target.onchange=()=>{
        const available=getNotebookPages(target.value).filter(r=>r.id!==p.id && !r.parentPageId);
        form.elements.parent.innerHTML='<option value="">Top level</option>'+options(available,new Map(available.map(r=>[r.id,label(r)])),p.parentPageId);
      };
      target.onchange();
    }
  }
  function editorTools(p){
    remember(p.id);
    _navSaveSession();
    const book=db.notebooks.find(b=>b.id===p.notebookId);
    if(!regular(book)) return;
    const bar=document.createElement('div');
    bar.className='book-actions book-tools';
    bar.innerHTML=`<button class="btn" data-overview>Overview</button>
      <button class="btn" data-ask>Ask about page</button>
      <button class="btn" data-move>Move</button><button class="btn" data-copy title="Copy this page’s text and tags">Duplicate</button>`;
    if(p.sourceUrl && SourceNotes.key(p.sourceUrl)){
      const link=document.createElement('a');
      link.href=p.sourceUrl;
      link.target='_blank';
      link.rel='noopener noreferrer';
      link.className='btn';
      link.textContent='Source ↗';
      bar.append(link);
    }
    document.getElementById('pgTitle').before(bar);
    bar.querySelector('[data-overview]').onclick=()=>{
      const prev=window._navHistory?.at(-1);
      if(prev?.route==='notebooks' && prev.notebookId===p.notebookId && !prev.pageId) window._navHistory.pop();
      currentPageId=null;
      render();
    };
    bar.querySelector('[data-ask]').onclick=()=>ask(['notes:'+p.id]);
    bar.querySelector('[data-move]').onclick=()=>movePage(p);
    bar.querySelector('[data-copy]').onclick=()=>{
      window._pgFlush?.();
      const copy=createPage({title:label(p)+' (copy)',notebookId:p.notebookId,parentPageId:p.parentPageId||null,
        content:p.content,tags:[...(p.tags||[])]});
      currentPageId=copy.id;
      renderNotebookDetail(book.id);
      document.getElementById('pgTitle')?.select();
    };
  }
  return {home,overview,editorTools,exportBook,regular,ordered,hierarchy,match,sources,visit};
})();
if(typeof module!=='undefined') module.exports=Notebooks;
