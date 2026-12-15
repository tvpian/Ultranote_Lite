// Lab records live on the server. Only explicit saves commit model suggestions.
const ResearchLab=(()=>{
  const {kinds,finished}=LabSchema, e=htmlesc;
  let records=[],catalog=[],model='',root,tab='paper',archive=false,query='',stage='',pending=[];
  let selected=new Set();
  const $=selector=>root.querySelector(selector);
  const active=()=>records.filter(r=>!r.deletedAt);
  let index=new Map(),catalogIndex=new Map(),backlinks=new Map();
  const byId=id=>index.get(id);
  const source=r=>catalogIndex.get(r.source);
  const options=(list,value)=>list.map(v=>`<option ${value===v?'selected':''}>${e(v)}</option>`).join('');
  const link=url=>/^https?:\/\//i.test(url)?`<a class="btn" target="_blank" rel="noopener noreferrer" href="${e(url)}">Open link ↗</a>`:'';
  const connected=r=>[...new Set([...r.refs,...(backlinks.get(r.id)||[])])].map(byId).filter(v=>v&&!v.deletedAt);
  const manuscript=r=>db.notes.find(n=>!n.deletedAt&&n.labPublicationId===r.id);
  const transitions={gap:'question',question:'experiment',experiment:'publication'};
  const sortWork=(a,b)=>Number(finished(a))-Number(finished(b))||
    (a.due||'9999').localeCompare(b.due||'9999')||a.priority.localeCompare(b.priority)||b.updatedAt.localeCompare(a.updatedAt);
  async function request(path='',body,signal){
    const res=await fetch('/api/lab'+path,{signal,cache:'no-store',...(body?{method:'POST',
      headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},body:JSON.stringify(body)}:{})});
    const data=await res.json().catch(()=>({error:'Reconnect to UltraNote and sign in.'}));
    if(!res.ok||data.error) throw Error(data.error||'Request failed.');
    return data;
  }
  function selectTab(kind){
    tab=kind;archive=false;query=stage='';
  }
  async function load(body){
    const data=await request('',body);
    ({records,catalog,model}=data);
    index=new Map(records.map(r=>[r.id,r]));
    catalogIndex=new Map(catalog.map(c=>[c.key,c]));
    backlinks=new Map();
    for(const r of active()) for(const id of r.refs){
      if(!backlinks.has(id)) backlinks.set(id,[]);
      backlinks.get(id).push(r.id);
    }
    if(body?.action==='import') selected=new Set(data.ids);
    else selected=new Set([...selected].filter(id=>byId(id)&&!byId(id).deletedAt));
  }
  let target='';
  function visit(kind,id=''){
    target=id;selectTab(kind);_navPush();route='lab';render();
  }
  function open(keys=[]){
    pending=keys;selectTab('paper');_navPush();route='lab';render();
  }
  async function draw(){
    content.innerHTML='<section id="labRoot" class="studio lab">Loading Research Lab…</section>';
    const node=root=document.getElementById('labRoot');
    const keys=pending;pending=[];
    try{
      await load(keys.length?{action:'import',keys}:undefined);
      if(!node.isConnected) return;
      const record=byId(target);
      if(target&&record) selectTab(record.kind);
      paint();
      if(target){
        target='';
        if(!record||record.deletedAt) showQuickToast('Record unavailable');
        else edit(record);
      }
    }catch(err){
      node.innerHTML=`<p>${e(err.message)}</p><button class="btn">Retry</button>`;
      node.querySelector('button').onclick=()=>{pending=keys;draw();};
    }
  }
  const hints={
    paper:'Select papers to compare methods and results. Open a title to review PDF evidence.',
    gap:'Check a possible gap against contrary evidence, then turn it into a question.',
    question:'Make a prediction and define what would change your mind.',
    experiment:'Record controls and success criteria before logging runs.',
    publication:'Track claims, submissions, reviewer feedback and deadlines.',
    review:'Review your progress and pick the next action for Today.'
  };
  function paint(){
    if(!root.isConnected) return;
    const spec=kinds[tab], paper=tab==='paper'&&!archive;
    root.innerHTML=`<div class="work-row"><h2>Research Lab</h2>
      ${paper?'<button class="btn acc" id="labImport">Import sources</button>':''}
      <button class="btn ${paper?'':'acc'}" id="labNew">New ${spec.noun}</button></div>
      <div class="lab-tabs">${Object.entries(kinds).map(([k,s])=>`<button class="btn" aria-pressed="${k===tab}" data-tab="${k}">${s.label} <span>${active().filter(r=>r.kind===k).length}</span></button>`).join('')}</div>
      <p>${hints[tab]}</p>
      ${tab==='review'&&!archive?coachPanel():''}
      <div class="work-row"><input id="labQuery" type="search" aria-label="Search records" placeholder="Search ${spec.label.toLowerCase()}" value="${e(query)}">
      <select id="labStage" aria-label="Filter stage"><option value="">All stages</option>${options(spec.stages,stage)}</select>
      <button id="labArchive" class="btn" aria-pressed="${archive}">Archive</button></div>
      ${paper?`<div class="work-row" id="labCompare"><strong></strong><button class="btn" data-a="clear">Clear</button>
        <button class="btn" data-a="gap">Check gaps</button><button class="btn" data-a="compare">Compare with AI</button>
        <button class="btn" data-a="export">Export Markdown</button></div>`:''}
      <div role="status" id="labStatus"></div><div id="labList"></div>`;
    if(paper) CompactLists.actions($('#labCompare'),'Compare & export');
    $('#labQuery').oninput=ev=>{query=ev.target.value;list();};
    $('#labStage').onchange=ev=>{stage=ev.target.value;list();};
    root.onclick=click;
    root.onchange=ev=>{
      const id=ev.target.dataset.pick;
      if(id){if(ev.target.checked) selected.add(id);else selected.delete(id);list();}
    };
    list();
  }
  function list(){
    const rows=records.filter(r=>r.kind===tab&&!!r.deletedAt===archive&&(!stage||r.stage===stage)&&
      Object.values(r).some(v=>typeof v==='string'&&v.toLowerCase().includes(query.trim().toLowerCase()))).sort(sortWork);
    const paper=!!$('#labCompare');
    if(paper) $('#labCompare strong').textContent=selected.size+' selected';
    $('#labList').innerHTML=(!rows.length?`<div class="work-task">${archive?'Archive is empty.':query||stage?'No matching records.':paper?'Import Library papers or saved Reading links to start your matrix.':(tab==='experiment'?'Create an ':'Create a ')+kinds[tab].noun+' to get started.'}</div>`:'')+
      (paper&&selected.size?matrix([...selected].map(byId)):'')+rows.map(card).join('');
    CompactLists.attach($('#labList'),'lab records',{items:':scope > article[data-record]',key:[tab,query,stage,archive],inside:true});
  }
  function matrix(rows){
    const fields=['method','dataset','metrics','findings','limits','evidence'];
    return `<div class="lab-matrix" tabindex="0" role="region" aria-label="Literature comparison">
      <table><thead><tr><th>Compare</th>${rows.map((r,i)=>`<th><button data-id="${e(r.id)}">[${i+1}] ${e(r.title)}</button></th>`).join('')}</tr></thead>
      <tbody>${fields.map(k=>`<tr><th>${kinds.paper.fields[k]}</th>${rows.map(r=>`<td><div>${e(r[k]||'—')}</div></td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  function card(r){
    const next=transitions[r.kind],id=e(r.id);
    const links=connected(r);
    return `<article class="work-task" data-record="${id}">
      <div class="work-row">${r.kind==='paper'&&!archive?`<input type="checkbox" data-pick="${id}" ${selected.has(r.id)?'checked':''} aria-label="Select ${e(r.title)}">`:''}
      <button data-id="${id}">${e(r.title)}</button>
      <span class="lab-chip">${e(r.stage)}</span>${r.priority==='High'?'High priority':''}
      ${r.due?`<time class="${!finished(r)&&r.due<todayKey()?'late':''}">${e(r.due)}</time>`:''}</div>
      <small>${e([r.citation,r.venue,r.objective,r.hypothesis,r.rationale].filter(Boolean).join(' · ').slice(0,280))}</small>
      ${r.plan?`<pre>${e(r.plan)}</pre>`:''}
      ${r.next?`<div class="lab-next">${e(r.next)}</div>`:''}
      ${archive?'<button class="btn" data-a="restore">Restore</button>':`
      ${links.length?`<details><summary>${links.length} connections</summary>${links.map(x=>`<button data-id="${e(x.id)}">${kinds[x.kind].noun} · ${e(x.title)}</button>`).join('')}</details>`:''}
      <div class="work-row lab-tools">
      <button class="btn" data-a="ask">Ask about this</button>
      ${source(r)?.files.length?`<button class="btn" data-id="${id}">Read PDF</button>`:''}
      ${r.source&&source(r)?.key.startsWith('note:')?'<button class="btn" data-a="source">Source note</button>':link(source(r)?.url||r.url)}
      ${r.next?'<button class="btn" data-a="task">Add to Today</button>':''}
      ${next?`<button class="btn" data-a="promote">Create ${kinds[next].noun} →</button>`:''}
      ${r.kind==='publication'?'<button class="btn" data-a="draft">'+(manuscript(r)?'Open draft note':'Create draft note')+'</button>':''}
      </div>`}</article>`;
  }
  async function click(ev){
    const b=ev.target.closest('button');
    if(!b) return;
    const {a,id,tab:kind}=b.dataset, r=byId(b.closest('[data-record]')?.dataset.record);
    const status=$('#labStatus');
    status.textContent='';
    if(kind){selectTab(kind);return paint();}
    if(id) return edit(byId(id));
    if(b.id==='labNew') return edit({kind:tab});
    if(b.id==='labArchive'){archive=!archive;query=stage='';return paint();}
    if(b.id==='labImport') return importSources();
    if(a==='clear'){selected.clear();return list();}
    if(a==='ask') return Ask.start([r,...connected(r)].slice(0,6).map(x=>'lab:'+x.id));
    if(a==='source') return openNote(r.source.slice(5));
    if(a==='promote') return edit({kind:transitions[r.kind],refs:[r.id,...r.refs],hypothesis:r.hypothesis,
      rationale:r.rationale,evidence:r.evidence,contribution:r.decision,outline:r.results,metrics:r.prediction});
    if(a==='task'){
      const title=r.next.split('\n')[0].slice(0,240);
      if(db.tasks.some(t=>!t.deletedAt&&t.title===title&&t.status==='TODO'&&t.due===todayKey())) return showQuickToast('Already on Today');
      createTask({title,due:todayKey(),noteId:createDailyNoteFor(todayKey()).id,description:r.title+'\n'+r.next,tags:['research']});
      return showQuickToast('Added to Today');
    }
    if(a==='draft'){
      const existing=manuscript(r);
      if(existing) return openNote(existing.id);
      const body=Object.entries(kinds.publication.fields).filter(([k])=>r[k]).map(([k,v])=>'## '+v+'\n'+r[k]);
      const references=connected(r).map(x=>'- '+x.title+' '+(x.citation||'')+'\n'+(x.findings||x.results||x.evidence||''));
      const note=createNote({title:r.title,tags:['manuscript'],content:[...body,'## Supporting work',...references].join('\n\n')});
      updateNote(note.id,{labPublicationId:r.id});
      return openNote(note.id);
    }
    b.disabled=true;
    try{
      if(a==='restore'){await load({action:a,id:r.id,revision:r.revision});return paint();}
      if(a==='coach') return await coach(b,status);
      const rows=[...selected].map(byId);
      if(a==='export'){if(!rows.length) throw Error('Select papers to export.');return exportMatrix(rows);}
      if(rows.length<2) throw Error('Select at least two papers first.');
      if(a==='gap') return manualGap(rows);
      if(a==='compare'){
        if(rows.length>6) throw Error('Compare up to six papers per local model request.');
        if(rows.some(x=>!x.method&&!x.findings&&!x.evidence)) throw Error('Add methods, findings or evidence to each selected paper first.');
        status.textContent='Comparing selected papers locally…';
        const input={records:rows.map((x,i)=>projection(x,i,1100))};
        const data=await request('/assist',{mode:'compare',input});
        if(!b.isConnected) return;
        status.textContent='';
        edit({kind:'gap',...data,evidence:data.comparison+'\n\n'+numbered(rows),refs:data.sources.map(n=>rows[n-1].id)},true);
      }
    }catch(err){status.textContent=err.message;}
    finally{b.disabled=false;}
  }
  function numbered(rows){return rows.map((r,i)=>'['+(i+1)+'] '+r.title).join('\n');}
  function manualGap(rows){
    const issues=[];
    for(const k of ['method','dataset','metrics','findings','limits']){
      const missing=rows.flatMap((r,i)=>r[k]?[]:['['+(i+1)+']']);
      if(missing.length) issues.push(kinds.paper.fields[k]+' missing from '+missing.join(', '));
      else if(new Set(rows.map(r=>r[k].toLowerCase())).size>1) issues.push('Check differences in '+kinds.paper.fields[k].toLowerCase()+'.');
    }
    edit({kind:'gap',title:'Are the reported results directly comparable?',refs:rows.map(x=>x.id),
      rationale:'Checks for this selection only. Missing entries may be gaps in the notes.\n'+issues.join('\n'),
      evidence:numbered(rows),next:'Verify the differences in the original sources and search for counterexamples.'});
  }
  function exportMatrix(rows){
    const cell=s=>String(s||'—').replace(/\|/g,'\\|').replace(/\n/g,'<br>');
    const fields=Object.entries(kinds.paper.fields);
    const text=[['Paper',...fields.map(([,v])=>v)],Array(fields.length+1).fill('---'),
      ...rows.map(r=>[r.title,...fields.map(([k])=>r[k])])].map(row=>'| '+row.map(cell).join(' | ')+' |').join('\n');
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([text],{type:'text/markdown'}));
    a.download='literature-'+todayKey()+'.md';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  }
  function modal(title,body){
    const d=document.createElement('dialog');
    d.className='studio reader lab';
    d.innerHTML=`<form><div class="work-row"><h2>${e(title)}</h2><button class="btn" type="button" data-close>Cancel</button></div>
      ${body}<footer class="work-row"><button class="btn acc" type="submit">Save</button><span role="status"></span></footer></form>`;
    document.body.append(d);
    const form=d.querySelector('form');
    const status=form.querySelector('footer span');
    const close=async ()=>{
      if(!form.dataset.busy&&(!form.dataset.changed||await showConfirm('Discard unsaved changes to this record?','Discard'))) d.close();
    };
    d.querySelector('[data-close]').onclick=close;
    d.oncancel=ev=>{ev.preventDefault();close();};
    form.addEventListener('input',ev=>{
      if(ev.target.name) form.dataset.changed='1';
    });
    form.addEventListener('keydown',ev=>{
      if(ev.key==='Enter'&&ev.target.type==='search') ev.preventDefault();
    });
    d.onclose=()=>d.remove();
    d.showModal();
    async function commit(body){
      if(form.dataset.busy||form.querySelector('footer button').disabled) return;
      form.dataset.busy='1';
      try{
        await load(body);
        if(body.record) selectTab(body.record.kind);
        if(body.action==='import') selectTab('paper');
        d.close();paint();
      }catch(err){status.textContent=err.message;}
      finally{delete form.dataset.busy;}
    }
    return {form,d,commit};
  }
  function picker(items,checked){
    return `<input type="search" placeholder="Find sources or records" aria-label="Filter choices" data-filter>
      <div class="lab-choices">${items.map(([id,label])=>`<label><input type="checkbox" name="refs" value="${e(id)}" ${checked.includes(id)?'checked':''}> ${e(label)}</label>`).join('')||'<p>No records yet.</p>'}</div>`;
  }
  function filterChoices(form){
    form.querySelector('[data-filter]').oninput=ev=>{
      for(const label of form.querySelectorAll('.lab-choices label'))
        label.hidden=!label.textContent.toLowerCase().includes(ev.target.value.toLowerCase());
    };
  }
  function importSources(){
    const {form,commit}=modal('Import sources',`<p>Choose from Library and Reading. Existing entries will be selected again.</p>
      ${picker(catalog.map(c=>[c.key,(c.files.length?'PDF':c.url?'Reading':'Note')+' · '+c.title]),[])}`);
    filterChoices(form);
    form.onsubmit=ev=>{ev.preventDefault();commit({action:'import',keys:new FormData(form).getAll('refs')});};
  }
  function edit(r,ai=false){
    if(!r) return;
    if(r.deletedAt) return showQuickToast('Restore the record to edit');
    const spec=kinds[r.kind],refs=r.refs||[],src=source(r);
    const choices=records.filter(x=>x.id!==r.id&&(!x.deletedAt||refs.includes(x.id)))
      .map(x=>[x.id,(x.deletedAt?'Archived · ':'')+kinds[x.kind].noun+' · '+x.title]);
    choices.sort(([a],[b])=>refs.includes(b)-refs.includes(a));
    const {d,form,commit}=modal((ai?'Review AI draft · ':r.id?'Edit ':'New ')+spec.noun,`
      ${ai?'<p>Verify these suggestions and the linked evidence before saving.</p>':''}
      <label>Title<input name="title" required maxlength="400" value="${e(r.title)}"></label>
      <div class="work-row">
      <label>Stage<select name="stage">${options(spec.stages,r.stage)}</select></label>
      <label>Priority<select name="priority">${options(['Normal','High'],r.priority)}</select></label>
      <label>Target date<input type="date" name="due" value="${e(r.due)}"></label></div>
      ${src?`<section class="lab-reader"><div class="work-row">
        <select data-file aria-label="Source text">${src.files.map(a=>`<option value="${e(a.id)}">${e(a.name)}</option>`).join('')}
        <option value="">Notes and annotations</option></select>
        <button class="btn" type="button" data-text>Load full text</button></div>
        <div data-pages></div><small data-progress role="status"></small></section>`:r.source?'<p>Original source unavailable.</p>':''}
      <div class="lab-fields">${Object.entries(spec.fields).map(([k,v])=>`<label>${v}
        <textarea name="${k}" rows="${k==='evidence'||k==='plan'?5:3}" maxlength="20000">${e(r[k])}</textarea></label>`).join('')}</div>
      <details ${refs.length?'open':''}><summary>Linked evidence and records (${refs.length})</summary>${picker(choices,refs)}</details>
      <label>${r.kind==='experiment'?'Log a run':'Add a dated update'}<textarea name="entry" rows="2" maxlength="12000"></textarea></label>
      ${r.log?.length?`<details><summary>History (${r.log.length})</summary>${r.log.slice().reverse().map(x=>`<small>${e(new Date(x.at).toLocaleString())}</small><pre>${e(x.text)}</pre>`).join('')}</details>`:''}
      ${r.id?'<button type="button" class="btn" data-archive>Archive record</button>':''}`);
    filterChoices(form);
    if(src) reader(d,r);
    const links=form.querySelector('.lab-choices');
    links.onchange=()=>links.closest('details').querySelector('summary').textContent='Linked evidence and records ('+links.querySelectorAll(':checked').length+')';
    const identity={id:r.id,revision:r.revision};
    if(r.id) form.querySelector('[data-archive]').onclick=async ()=>{
      if(!form.dataset.changed||await showConfirm('Archive without saving these edits?','Archive')) commit({action:'archive',...identity});
    };
    form.onsubmit=ev=>{
      ev.preventDefault();
      const data=new FormData(form),record={...Object.fromEntries(data),kind:r.kind,refs:data.getAll('refs')};
      commit({action:'save',...identity,record,entry:data.get('entry')});
    };
  }
  function reader(d,r){
    const get=s=>d.querySelector(s);
    const files=get('[data-file]'),box=get('[data-pages]'),progress=get('[data-progress]'),load=get('[data-text]');
    const fields=get('form').elements;
    let controller;
    const stop=()=>controller?.abort();
    d.addEventListener('close',stop);
    files.onchange=()=>{stop();box.replaceChildren();progress.textContent='';};
    function append(key,value){
      const t=fields.namedItem(key);
      if(t.value.includes(value)) return;
      const text=[t.value,value].filter(Boolean).join('\n');
      if(text.length>t.maxLength) throw Error('Draft field full. Review and shorten the entries before continuing.');
      t.value=text;
      t.form.dataset.changed='1';
    }
    load.onclick=async()=>{
      controller=new AbortController();
      const file=files.value;
      const label=i=>file?files.selectedOptions[0].text+' · p. '+(i+1):'Notes';
      progress.textContent='Reading text…';box.replaceChildren();
      load.disabled=files.disabled=true;
      try{
        const {pages}=await request('/text',{id:r.id,file},controller.signal);
        box.innerHTML=`<div class="work-row"><input type="search" data-search aria-label="Find pages" placeholder="Find pages">
          <select data-page aria-label="Page"></select></div>
          <textarea data-body readonly rows="7" aria-label="Source passage"></textarea>
          <div class="work-row"><button type="button" class="btn" data-quote>Quote selection</button>
          <button type="button" class="btn" data-ai>Analyze all pages</button>\n          <button type="button" class="btn" data-single>Analyze this page</button>
          <button type="button" class="btn" data-stop hidden>Stop</button></div>`;
        const page=get('[data-page]'),body=get('[data-body]'),search=get('[data-search]');
        const ai=get('[data-ai]'),single=get('[data-single]'),cancel=get('[data-stop]');
        page.onchange=()=>{body.value=pages[page.value]||'';body.scrollTop=0;};
        search.oninput=()=>{
          page.replaceChildren();
          pages.forEach((s,i)=>{if(s.toLowerCase().includes(search.value.toLowerCase())) page.add(new Option('Page '+(i+1),i));});
          page.onchange();
          if(!page.length) progress.textContent='No matching pages.';
          else progress.textContent=page.length+' matching page(s).';
        };
        search.oninput();
        progress.textContent=pages.length+' page(s) loaded. Select text to quote or analyze all pages locally.';
        get('[data-quote]').onclick=()=>{
          const text=body.value.slice(body.selectionStart,body.selectionEnd).trim();
          if(!text) return progress.textContent='Select a passage in the text first.';
          try{append('evidence',label(Number(page.value))+' · “'+text+'”');progress.textContent='Added to evidence. Review and save below.';}
          catch(err){progress.textContent=err.message;}
        };
        cancel.onclick=stop;
        ai.onclick=single.onclick=async ev=>{
          const only=ev.currentTarget===single;
          if(only&&!page.value) return progress.textContent='Choose a page first.';
          controller=new AbortController();
          const {signal}=controller;
          const parts=[];
          pages.forEach((s,i)=>{
            if(only&&i!==Number(page.value)) return;
            for(let start=0;start<s.length;start+=4300) parts.push({i,text:s.slice(start,start+4500)});
          });
          const save=get('footer button');
          save.disabled=single.disabled=ai.disabled=load.disabled=files.disabled=true;cancel.hidden=false;
          let count=0;
          try{
            for(const [j,part] of parts.entries()){
              progress.textContent='Analyzing '+(j+1)+' of '+parts.length+' locally · '+count+' supported suggestions';
              const {facts}=await request('/assist',{mode:'extract',input:part.text},signal);
              for(const f of facts){
                const ref=label(part.i);
                append('evidence',ref+' · '+kinds.paper.fields[f.field]+' · “'+f.quote+'”');
                append(f.field,f.value+' ('+ref+')');count++;
              }
            }
            progress.textContent=count?'Review the draft against the quotes before saving.':'No verifiable quotes returned. Add evidence manually.';
          }catch(err){progress.textContent=(signal.aborted?'Stopped.':err.message)+' Earlier suggestions remain in the draft.';}
          finally{save.disabled=single.disabled=ai.disabled=load.disabled=files.disabled=false;cancel.hidden=true;}
        };
      }catch(err){progress.textContent=err.message;}
      finally{load.disabled=files.disabled=false;}
    };
  }
  function projection(r,i,budget){
    const item={source:i+1,kind:r.kind,title:r.title.slice(0,120),stage:r.stage,due:r.due,priority:r.priority,updated:r.updatedAt.slice(0,10)};
    const keys=Object.keys(kinds[r.kind].fields).filter(k=>r[k]);
    const limit=Math.floor((budget-JSON.stringify(item).length)/Math.max(1,keys.length))-18;
    for(const k of keys) if(limit>0) item[k]=r[k].slice(0,limit);
    return item;
  }
  function week(){
    const start=Date.now()-7*86400000;
    const end=new Date(todayKey()+'T00:00:00Z');end.setUTCDate(end.getUTCDate()+7);
    const work=active().filter(r=>r.kind!=='review').sort(sortWork);
    const updated=work.filter(r=>Date.parse(r.updatedAt)>=start);
    const stalled=work.filter(r=>!finished(r)&&Date.parse(r.updatedAt)<start);
    const due=work.filter(r=>!finished(r)&&r.due&&r.due<=end.toISOString().slice(0,10));
    const unread=(db.links||[]).filter(l=>!l.deletedAt&&l.status!=='READ').length;
    const tasks=db.tasks.filter(t=>!t.deletedAt&&t.tags?.includes('research')&&Date.parse(t.completedAt)>=start).length;
    const metrics={updated:updated.length,stalled:stalled.length,dueOrOverdue:due.length,unread,researchTasksCompleted:tasks};
    const focus=[...new Set([...due,...stalled,...work.filter(x=>!finished(x)),...updated])].slice(0,9);
    return {metrics,focus};
  }
  function coachPanel(){
    const {metrics:m,focus}=week();
    const goal=active().filter(r=>r.kind==='review'&&!finished(r)).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))[0]?.objective;
    return `<section class="work-task lab-coach"><h3>Weekly check-in</h3>
      <div class="lab-stats">${[[m.updated,'updated in 7 days'],[m.researchTasksCompleted,'tasks done'],[m.dueOrOverdue,'due within 7 days or late'],[m.stalled,'idle for 7+ days'],[m.unread,'unread links']].map(([n,label])=>`<div><strong>${n}</strong><small>${label}</small></div>`).join('')}</div>
      <label>Research goal<input id="labGoal" maxlength="400" value="${e(goal)}" placeholder="What do you want to establish this week?"></label>
      <div class="work-row"><button class="btn acc" data-a="coach">Plan with AI</button><button class="btn" data-a="coach" data-manual>Plan manually</button>
      <small>${e(model||'No local model configured')}</small></div>
      <details><summary>Focus records (${focus.length})</summary>${focus.map(x=>`<button data-id="${e(x.id)}">${e(x.due||x.stage)} · ${e(x.title)}</button>`).join('')}</details></section>`;
  }
  async function coach(b,status){
    const {metrics,focus}=week(),objective=$('#labGoal').value.trim();
    const base={kind:'review',title:'Weekly review · '+todayKey(),objective};
    if(b.hasAttribute('data-manual')) return edit({...base,progress:metrics.updated+' records updated. '+metrics.researchTasksCompleted+' research tasks completed.',
      plan:focus.slice(0,3).map(r=>r.title+' · '+(r.next||r.stage)).join('\n'),next:focus[0]?.next,refs:focus.slice(0,3).map(r=>r.id)});
    if(!focus.length) throw Error('Add research records first or start a manual review.');
    status.textContent='Reviewing progress with your local model…';
    const input={today:todayKey(),objective,metrics,records:focus.map((r,i)=>projection(r,i,750))};
    const data=await request('/assist',{mode:'coach',input});
    if(!b.isConnected) return;
    status.textContent='';
    edit({...base,...data,refs:data.sources.map(i=>focus[i-1].id)},true);
  }
  return {draw,open,visit};
})();
