// Share the same compact previews and full-entry reader across Today, Projects and local Ask.
const WorkHistory=(()=>{
  const live=()=> (db.workLog?.entries||[]).filter(e=>!e.deletedAt);
  const newest=(a,b)=>b.day.localeCompare(a.day)||b.time.localeCompare(a.time)||b.createdAt.localeCompare(a.createdAt);
  const group=time=>time<'12:00'?'Morning':time<'17:00'?'Afternoon':'Evening';
  const label=row=>row.kind==='Blocker'?(row.resolvedBy?'Resolved':'Open blocker'):row.kind;
  const projectName=row=>db.projects?.find(p=>p.id===row.projectId)?.name||row.project||'No project';
  const count=n=>n+(n===1?' entry':' entries');
  const chooseProject=(select,rows,selected)=>{
    const projects=new Map(rows.map(r=>[r.projectId,projectName(r)]));
    select.replaceChildren(new Option('All projects','*'));
    for(const [id,name] of projects) select.add(new Option(name,id));
    select.value=projects.has(selected)?selected:'*';
  };
  function sheet(name,body){
    const panel=document.createElement('dialog');
    panel.className='wh-sheet';
    panel.setAttribute('aria-label',name);
    panel.innerHTML='<div class="wh-head"><strong></strong><button class="btn" autofocus>Close</button></div>'+body;
    panel.querySelector('strong').textContent=name;
    panel.querySelector('button').onclick=()=>panel.close();
    panel.onclose=()=>panel.remove();
    document.body.append(panel);
    panel.showModal();
    return panel;
  }
  // Prevent Today and project keyboard shortcuts from acting behind the reader.
  window.addEventListener('keydown',event=>{
    const panel=event.target.closest?.('.wh-sheet, #workSummary');
    if(!panel) return;
    if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'){
      event.preventDefault();
      if(event.target.closest('form')) event.target.form.requestSubmit();
    }
    event.stopImmediatePropagation();
  },true);

  function preview(row,{edit,showDate=false}={}){
    const article=document.createElement('article');
    article.className='wh-row';
    const read=document.createElement('button');
    read.type='button';
    read.className='wh-preview';
    read.innerHTML='<span><time></time><strong></strong><small></small></span><span class="wh-excerpt"></span>';
    read.querySelector('time').textContent=(showDate?row.day+' · ':'')+row.time;
    read.querySelector('strong').textContent=label(row);
    read.querySelector('small').textContent=projectName(row);
    read.querySelector('.wh-excerpt').textContent=row.text.replace(/\s+/g,' ');
    read.onclick=()=>openEntry(row.id,edit);
    article.append(read);
    if(edit){
      const change=document.createElement('button');
      change.type='button';
      change.className='wl-link';
      change.dataset.editWork='';
      change.setAttribute('aria-label','Edit work entry at '+row.time);
      change.textContent='Edit';
      change.onclick=()=>edit(row);
      article.append(change);
    }
    return article;
  }

  function openEntry(id,edit){
    const rows=live();
    const row=rows.find(r=>r.id===id);
    if(!row) return showQuickToast('Entry unavailable. Sync to refresh the work log.');
    const panel=sheet('Work entry','<div class="wh-body"><strong></strong><p></p><div class="wh-links"></div><div class="wh-actions"></div><div role="alert"></div></div>');
    const find=s=>panel.querySelector(s);
    find('.wh-body strong').textContent=[row.day,row.time,projectName(row),label(row)].join(' · ');
    find('p').textContent=row.text;
    const actions=find('.wh-actions'),links=find('.wh-links');
    function link(title,other){
      const caption=document.createElement('strong');
      caption.textContent=title+' · '+other.day+' · '+other.time;
      const text=document.createElement('p');
      text.textContent=other.text;
      links.append(caption,text);
    }
    const solution=rows.find(r=>r.id===row.resolvedBy);
    if(solution) link('Resolution',solution);
    for(const blocker of rows.filter(r=>r.resolvedBy===row.id)) link('Resolved blocker',blocker);
    function action(title,click){
      const btn=document.createElement('button');
      btn.type='button';
      btn.className='btn';
      btn.textContent=title;
      btn.onclick=click;
      actions.append(btn);
    }
    if(edit) action('Edit',()=>{panel.close();edit(row);});
    if(row.kind!=='Blocker') return;
    let busy=false;
    panel.oncancel=event=>{if(busy) event.preventDefault();};
    async function update(payload){
      if(busy) return;
      busy=true;
      const controls=panel.querySelectorAll('button,textarea,select');
      controls.forEach(c=>c.disabled=true);
      try{
        await WorkLog.post('',{id,day:row.day,version:row.version,...payload});
        panel.close();
        showQuickToast(payload.action==='resolve'?'Blocker resolved':'Blocker reopened');
      }catch(err){
        find('[role=alert]').textContent=WorkLog.message(err);
        controls.forEach(c=>c.disabled=false);
      }finally{busy=false;}
    }
    if(solution){
      action('Reopen blocker',()=>update({action:'reopen'}));
      return;
    }
    action('Resolve blocker',()=>{
      actions.innerHTML=`<form>
        <label>Resolution<select name="result" data-no-fancy="1"><option value="">Write a new result</option></select></label>
        <textarea name="solution" required maxlength="1500" rows="3" placeholder="What fixed the issue?" aria-label="Solution"></textarea>
        <small></small><button class="btn acc">Mark resolved</button></form>`;
      const form=find('form');
      const {result,solution}=form.elements;
      const choices=rows.filter(r=>r.projectId===row.projectId&&r.day>=row.day&&r.kind!=='Blocker').sort(newest);
      choices.forEach(r=>result.add(new Option([r.day,r.time,r.kind,r.text.slice(0,100)].join(' · '),r.id)));
      result.onchange=()=>{
        const selected=choices.find(r=>r.id===result.value);
        solution.disabled=solution.hidden=!!selected;
        find('small').textContent=selected?selected.text:'Saves a linked Result in this project for today.';
      };
      result.onchange();
      solution.focus();
      form.onsubmit=event=>{
        event.preventDefault();
        const selected=choices.find(r=>r.id===result.value);
        if(!selected&&!solution.value.trim()) return solution.focus();
        update(selected?{action:'resolve',resultId:selected.id,resultVersion:selected.version}:
          {action:'resolve',resultId:WorkLog.newId(),solution:{day:todayKey(),time:new Date().toTimeString().slice(0,5),text:solution.value}});
      };
    });
  }

  function history({projectId,day,filter='*',edit}){
    const fixed=projectId!==undefined;
    const title=fixed?projectName({projectId})+' · Work history':'Work history';
    const panel=sheet(title,`
      <div class="wh-tools">
        <input type="search" placeholder="Search entries…" aria-label="Search work history">
        <select data-period data-no-fancy="1" aria-label="Dates"><option></option><option value="all">All dates</option></select>
        <select data-project data-no-fancy="1" aria-label="History project"></select>
        <div class="wh-types" role="group" aria-label="Filter by type"></div>
      </div>
      <div class="wh-body" tabindex="0"></div>`);
    const find=s=>panel.querySelector(s);
    const date=find('[data-period]'),project=find('[data-project]'),search=find('input'),body=find('.wh-body');
    let kind='',limit=40;
    date.hidden=project.hidden=fixed;
    if(!fixed){
      date.options[0].textContent=day;
      chooseProject(project,live(),filter);
    }
    function draw(reset=true){
      if(reset){limit=40;body.scrollTop=0;}
      const query=search.value.trim().toLowerCase();
      const rows=live().filter(r=>fixed?r.projectId===projectId:
        (date.value==='all'||day===r.day)&&(project.value==='*'||project.value===r.projectId))
        .filter(r=>!query||[r.text,projectName(r),r.kind,r.day,label(r)].join(' ').toLowerCase().includes(query)).sort(newest);
      const matches=(r,k)=>!k||r.kind===k||(k==='Open'&&r.kind==='Blocker'&&!r.resolvedBy);
      const types=find('.wh-types');
      types.replaceChildren();
      for(const k of ['','Open',...WorkLog.kinds]){
        const n=rows.filter(r=>matches(r,k)).length;
        if(!n&&k&&kind!==k) continue;
        const button=document.createElement('button');
        button.textContent=(k==='Open'?'Open blockers':k||'All')+' '+n;
        button.setAttribute('aria-pressed',String(k===kind));
        button.onclick=()=>{kind=k;draw();};
        types.append(button);
      }
      const filtered=rows.filter(r=>matches(r,kind));
      body.replaceChildren();
      if(!filtered.length) body.textContent='No matching entries.';
      let previous='';
      for(const row of filtered.slice(0,limit)){
        const heading=row.day+' · '+group(row.time);
        if(previous!==heading){
          const h=document.createElement('h3');
          h.textContent=heading;
          body.append(h);
          previous=heading;
        }
        body.append(preview(row,{edit:edit&&row.day===day?value=>{panel.close();edit(value);}:null}));
      }
      if(filtered.length>limit){
        const more=document.createElement('button');
        more.className='btn';
        more.textContent='Show more';
        more.onclick=()=>{limit+=40;draw(false);};
        body.append(more);
      }
    }
    search.oninput=date.onchange=project.onchange=()=>draw();
    panel.redraw=()=>draw(false);
    draw();
  }
  function timeline(list,entries,day,draft,edit){
    list.innerHTML=`<div class="wh-bar"><strong></strong>
      <select aria-label="Filter timeline by project" data-no-fancy="1"></select></div>
      <div class="wh-latest"></div><button class="wh-history" type="button"></button>`;
    const filter=list.querySelector('select'),more=list.querySelector('.wh-history');
    chooseProject(filter,entries,draft.filter);
    function draw(){
      draft.filter=filter.value;
      const rows=entries.filter(r=>draft.filter==='*'||r.projectId===draft.filter);
      list.querySelector('strong').textContent=count(rows.length);
      const latest=list.querySelector('.wh-latest');
      latest.replaceChildren(...rows.slice(0,3).map(row=>preview(row,{edit})));
      if(!rows.length){
        const empty=document.createElement('p');
        empty.className='muted';
        empty.textContent=entries.length?'No entries for this project.':'Your three latest entries will appear here.';
        latest.append(empty);
      }
      more.textContent=rows.length>3?'Show '+(rows.length-3)+' earlier · History':'View history';
      more.onclick=()=>history({day,filter:draft.filter,edit});
    }
    filter.hidden=filter.options.length<=2;
    filter.onchange=draw;
    draw();
  }
  function project(id){
    const target=document.getElementById('projectWork');
    if(!target) return;
    target.dataset.project=id;
    const rows=live().filter(r=>r.projectId===id).sort(newest);
    target.hidden=!rows.length;
    target.innerHTML='<div class="wh-bar"><strong></strong><button class="btn">View history</button></div>';
    target.querySelector('strong').textContent='Work log · '+count(rows.length);
    target.querySelector('button').onclick=()=>history({projectId:id});
    target.append(...rows.slice(0,2).map(row=>preview(row,{showDate:true})));
  }
  function sync(){
    document.querySelectorAll('.wh-sheet[open]').forEach(panel=>panel.redraw?.());
    const target=document.getElementById('projectWork');
    if(target) project(target.dataset.project);
  }
  return {timeline,project,openEntry,sync};
})();
