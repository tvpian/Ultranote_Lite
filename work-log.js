const WorkLog=(()=>{
  const kinds=['Development','Experiment','Blocker','Discovery','Decision','Result'];
  const sections={progress:'Progress & results',blockers:'Open blockers',next:'Next steps'};
  function period(day,scope){
    if(scope==='daily') return {scope,start:day,end:day};
    // Use calendar dates, independent of the server zone and daylight saving.
    const monday=new Date(day+'T00:00:00Z');
    monday.setUTCDate(monday.getUTCDate()-(monday.getUTCDay()+6)%7);
    const start=monday.toISOString().slice(0,10);
    monday.setUTCDate(monday.getUTCDate()+6);
    return {scope,start,end:monday.toISOString().slice(0,10)};
  }
  if(typeof document==='undefined') return {kinds,sections,period};

  const esc=value=>htmlesc(value);
  const dateLabel=day=>new Date(day+'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric'});
  const title=range=>range.scope==='daily'?'Daily summary · '+range.start:'Weekly summary · '+range.start+' – '+range.end;
  const newId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
  const drafts=new Map();
  let personal=false,refresh=null,generating=null;
  function receive(log){
    if(!log||!(log.revision>(db.workLog?.revision||0))) return;
    db.workLog=log;
    refresh?.();
  }
  async function post(path,payload){
    const res=await fetch('/api/work-log'+path,{method:'POST',headers:{
      'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'
    },body:JSON.stringify(payload),signal:AbortSignal.timeout(path?600000:20000)});
    if(res.status===401) throw Error('Sign in again, then retry.');
    const data=await res.json();
    if(!res.ok||!data.workLog) throw Error(data.error||'Could not save. Please retry.');
    receive(data.workLog);
  }
  const message=error=>['SyntaxError','TimeoutError','TypeError'].includes(error.name)?
    'Connection interrupted. Check your server and retry.':error.message;
  function mount(day){
    const root=document.getElementById('dailyLog');
    const find=selector=>root.querySelector(selector);
    const work=find('#workLog'),journal=find('#personalJournal');
    const active=()=>root.isConnected;
    if(!drafts.has(day)) drafts.set(day,{scope:'daily',projectId:'',kind:kinds[0],text:'',time:'',id:newId()});
    const draft=drafts.get(day);
    work.innerHTML=`
      <form id="workForm">
        <fieldset>
          <div class="wl-fields">
            <select name="project" aria-label="Work project" data-no-fancy="1"><option value="">No project</option></select>
            <select name="kind" aria-label="Entry type" data-no-fancy="1"></select>
          </div>
          <textarea name="entry" rows="2" maxlength="1500" required aria-label="Work entry" placeholder="What did you work on?"></textarea>
          <div class="wl-row">
            <input type="time" aria-label="Entry time" name="time" required>
            <button type="button" class="wl-link" id="workDelete" hidden>Delete</button>
            <button type="button" class="wl-link" id="workCancel">Cancel</button>
            <button type="submit" class="btn acc" id="workAdd"></button>
          </div>
        </fieldset>
      </form>
      <div role="alert" id="workError"></div>
      <div id="workSummary">
        <div class="wl-row"><strong>Work summary</strong><span class="wl-local">Local AI</span></div>
        <div class="wl-row wl-switch" role="group" aria-label="Summary period">
          <button type="button" data-scope="daily">Daily</button>
          <button type="button" data-scope="weekly">Weekly</button>
        </div>
        <div class="wl-row wl-generate"><span id="workRange"></span><button class="btn" id="workGenerate"></button></div>
        <div role="status" id="workStatus"></div>
        <div id="workReport"></div>
      </div>
      <div id="workTimeline"></div>`;
    const form=find('#workForm');
    const {entry,project,kind,time}=form.elements;
    for(const p of db.projects||[]) if(!p.deletedAt&&!p.archivedAt) project.add(new Option(p.name,p.id));
    kinds.forEach(k=>kind.add(new Option(k,k)));
    const add=find('#workAdd'),cancel=find('#workCancel'),error=find('#workError');
    const status=find('#workStatus'),generate=find('#workGenerate'),output=find('#workReport');
    const now=()=>new Date().toTimeString().slice(0,5);
    function switchTab(showPersonal){
      personal=showPersonal;
      work.hidden=personal;
      journal.hidden=!personal;
      find('#workTab').setAttribute('aria-pressed',String(!personal));
      find('#journalTab').setAttribute('aria-pressed',String(personal));
    }
    find('#workTab').onclick=()=>switchTab(false);
    find('#journalTab').onclick=()=>switchTab(true);
    switchTab(personal);
    function fill(){
      if(draft.projectId&&![...project.options].some(o=>o.value===draft.projectId))
        project.add(new Option(draft.project||'Archived project',draft.projectId));
      project.value=draft.projectId;
      kind.value=draft.kind;
      entry.value=draft.text;
      time.value=draft.time||now();
      cancel.hidden=!draft.version&&!draft.text;
      find('fieldset').disabled=!!draft.busy;
      add.textContent=draft.busy?'Saving…':draft.version?'Save edit':'+ Add entry';
      error.textContent=draft.error||'';
    }
    function clear(){
      Object.assign(draft,{id:newId(),version:null,kind:kinds[0],text:'',time:'',error:'',busy:false});
      fill();
    }
    fill();
    entry.onfocus=()=>{if(!draft.time&&!draft.text) time.value=now();};
    form.oninput=event=>{
      if(!draft.time&&event?.target!==time) time.value=now();
      Object.assign(draft,{projectId:project.value,kind:kind.value,time:time.value,text:entry.value});
      cancel.hidden=!draft.version&&!draft.text;
    };
    form.onkeydown=e=>{
      if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){
        e.preventDefault();
        form.requestSubmit();
      }
    };
    form.onsubmit=async event=>{
      event.preventDefault();
      if(draft.busy||!entry.value.trim()) return;
      form.oninput();
      draft.busy=true;
      draft.error='';
      fill();
      const {id,version,text}=draft;
      try{
        await post('',{action:version?'edit':'add',id,day,version,text,time:draft.time,projectId:draft.projectId,kind:draft.kind});
        clear();
        showQuickToast(version?'Work entry updated':'Work entry saved');
      }catch(err){
        draft.error=message(err);
        draft.busy=false;
        fill();
      }
      refresh?.();
    };
    function timeline(entries){
      const list=find('#workTimeline');
      list.innerHTML=entries.length?`<div class="wl-count">${entries.length} ${entries.length===1?'entry':'entries'} · ${dateLabel(day)}</div>`:
        '<div class="wl-count">No work entries yet for this day.</div>';
      for(const row of entries){
        const article=document.createElement('article');
        article.innerHTML=`<div class="wl-row"><time>${esc(row.time)}</time><strong>${esc(row.kind)}</strong>
          <span>${esc(row.project)}</span><button type="button" class="wl-link" data-edit-work>Edit</button></div>
          <p>${esc(row.text)}</p>`;
        const edit=article.querySelector('button');
        edit.disabled=!!draft.busy;
        edit.setAttribute('aria-label','Edit work entry at '+row.time);
        edit.onclick=async()=>{
          if(draft.text&&draft.id!==row.id&&!await showConfirm('Discard the current draft to edit this entry?','Discard')) return;
          Object.assign(draft,{id:row.id,version:row.version,text:row.text,projectId:row.projectId,
            project:row.project,time:row.time,kind:row.kind,error:''});
          fill();
          find('#workDelete').hidden=false;
          entry.focus();
        };
        list.append(article);
      }
    }
    const remove=find('#workDelete');
    remove.onclick=async()=>{
      if(!await showConfirm('Delete this work entry? Its daily and weekly summaries will be cleared.','Delete')) return;
      draft.busy=true;
      fill();
      try{
        await post('',{action:'delete',id:draft.id,day,version:draft.version});
        clear();
      }catch(err){
        draft.busy=false;
        draft.error=message(err);
        fill();
      }
      refresh?.();
    };
    cancel.onclick=()=>{clear();remove.hidden=true;};

    function reportView(report,rows){
      output.replaceChildren();
      if(!report) return;
      const byId=new Map(rows.map(r=>[r.id,r]));
      const copy=[title(report)];
      const details=document.createElement('details');
      details.open=draft.open===report.createdAt;
      details.innerHTML='<summary>View summary</summary>';
      details.ontoggle=()=>{
        if(details.isConnected) draft.open=details.open?report.createdAt:null;
      };
      for(const [section,label] of Object.entries(sections)){
        const items=report.items.filter(item=>item.section===section);
        if(!items.length) continue;
        copy.push('',label);
        const heading=document.createElement('strong');
        heading.textContent=label;
        details.append(heading);
        for(const item of items){
          copy.push('• '+item.text);
          const source=document.createElement('details');
          source.innerHTML='<summary>'+esc(item.text)+'</summary>';
          for(const id of item.ids){
            const row=byId.get(id);
            if(!row) continue;
            const excerpt=document.createElement('p');
            excerpt.textContent=[dateLabel(row.day),row.time,row.project,row.kind,row.text].filter(Boolean).join(' · ');
            source.append(excerpt);
          }
          details.append(source);
        }
      }
      const footer=document.createElement('div');
      footer.className='wl-row';
      footer.innerHTML='<small>'+esc(report.provider)+' · '+esc(report.model)+'</small><button class="btn">Copy summary</button>';
      footer.querySelector('button').onclick=async()=>{
        const text=copy.join('\n');
        if(await copyTextToClipboard(text)) return showQuickToast('Summary copied');
        let field=details.querySelector('textarea');
        if(!field){
          field=document.createElement('textarea');
          field.readOnly=true;
          field.setAttribute('aria-label','Select and copy summary');
          details.append(field);
        }
        field.value=text;
        field.focus();
        field.select();
      };
      details.append(footer);
      output.append(details);
    }
    function draw(){
      if(!active()) return;
      remove.hidden=!draft.version;
      const range=period(day,draft.scope);
      const rows=(db.workLog?.entries||[]).filter(r=>!r.deletedAt&&range.start<=r.day&&r.day<=range.end);
      const daily=rows.filter(r=>r.day===day).sort((a,b)=>b.time.localeCompare(a.time)||b.createdAt.localeCompare(a.createdAt));
      timeline(daily);
      const report=db.workLog?.reports.find(r=>r.scope===range.scope&&r.start===range.start);
      const dates=draft.scope==='daily'?dateLabel(day):dateLabel(range.start)+' – '+dateLabel(range.end);
      find('#workRange').textContent=dates+' · '+rows.length+(rows.length===1?' entry':' entries');
      work.querySelectorAll('[data-scope]').forEach(b=>b.setAttribute('aria-pressed',String(draft.scope===b.dataset.scope)));
      generate.disabled=!rows.length||!!generating;
      generate.textContent=generating?'Generating…':report?'Regenerate':'Generate';
      generate.setAttribute('aria-label',generate.textContent+' '+draft.scope+' work summary');
      status.textContent=generating?'Generating '+title(generating).toLowerCase()+' on your server…':draft.summaryError||'';
      reportView(report,rows);
    }
    work.querySelectorAll('[data-scope]').forEach(button=>button.onclick=()=>{
      draft.scope=button.dataset.scope;
      draft.summaryError='';
      draw();
    });
    generate.onclick=async()=>{
      if(generating) return;
      const scope=draft.scope;
      generating=period(day,scope);
      draft.summaryError='';
      draw();
      try{
        await post('/summary',{day,scope});
        const report=db.workLog.reports.find(r=>r.scope===scope&&r.start===generating.start);
        if(report) draft.open=report.createdAt;
      }catch(err){draft.summaryError=message(err);}
      finally{generating=null;refresh?.();}
    };
    refresh=()=>{if(active()){if(find('fieldset').disabled!==!!draft.busy) fill();draw();}};
    draw();
  }
  return {mount,receive};
})();
if(typeof module!=='undefined') module.exports=WorkLog;
