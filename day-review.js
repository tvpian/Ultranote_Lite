const DayReview=(()=>{
  const e=v=>htmlesc(String(v??''));
  const version=t=>({id:t.id,version:t.updatedAt||t.createdAt||''});
  const names={focus:'Focus',today:'Today',tomorrow:'Tomorrow',week:'This week',reading:'Reading',
    research:'Research',project:'Project',backlog:'Backlog',drop:'Drop',done:'Done'};
  const starIcon=`<svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" fill="none"><path d="m12 3 2.8 5.8 6.4.9-4.6 4.5 1.1 6.3-5.7-3-5.7 3 1.1-6.3-4.6-4.5 6.4-.9Z"/></svg>`;
  function star(t,day){
    const pinned=t.focusDay===day;
    const label=pinned?'Remove from focus':'Add to focus';
    return `<button type="button" class="btn day-star" data-star="${e(t.id)}" aria-pressed="${pinned}" aria-label="${label}" title="${label}">${starIcon}</button>`;
  }
  async function post(day,tasks,fields){
    if(todayKey()!==day) throw Error('The day changed. Reopen Today first.');
    const response=await fetch('/api/day-review',{method:'POST',redirect:'error',
      headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},
      body:JSON.stringify({day,items:tasks.map(version),...fields}),
      signal:AbortSignal.timeout(fields.action==='suggest'?95000:25000)});
    const data=await response.json();
    if(!response.ok) throw Error(data.error||'Review unavailable.');
    if(data.patch){
      for(const [key,rows] of Object.entries(data.patch)){
        const collection=db[key]??=[];
        const byId=new Map(collection.map(v=>[v.id,v]));
        for(const item of rows){
          const local=byId.get(item.id);
          if(!local) collection.push(item);
          else if(!(Date.parse(local.updatedAt)>Date.parse(item.updatedAt))) Object.assign(local,item);
        }
      }
    }
    return data;
  }
  let working=false;
  function bind(plan,list,refresh){
    const bar=document.getElementById('dayBar');
    if(!bar) return;
    const day=todayKey();
    const old=plan.rows.filter(r=>r.when<day).length;
    const count=plan.focus.length;
    bar.innerHTML=`<span>${starIcon} <strong>Focus</strong> ${count} / 3</span>
      <button type="button" id="dayOpen" class="btn" title="Review today's tasks and earlier unfinished items">
        Review remaining <b>${plan.rows.length}</b></button>`;
    const trigger=bar.querySelector('button');
    trigger.disabled=!plan.rows.length;
    if(old) trigger.title=old+' unfinished from previous days';
    trigger.onclick=()=>open(day,refresh);
    list.querySelectorAll('[data-star]').forEach(button=>button.onclick=async()=>{
      if(working) return;
      const task=db.tasks.find(t=>t.id===button.dataset.star);
      const pin=task.focusDay!==day;
      if(pin&&count>=3) return showQuickToast('Three in focus. Unstar a task to make room.');
      working=true;button.disabled=true;
      try{
        const original={...task};
        if(!await persistDB()) throw Error('Could not sync tasks. Retry when connected.');
        await post(day,[original],{action:pin?'focus':'unfocus'});
        window._tasksCollapsed=false;
        refresh();
        if(pin) list.closest('.today-lists').scrollTop=0;
      }catch(error){showQuickToast(error.message);}
      finally{working=false;button.disabled=false;}
    });
  }
  const shell=`<header><div><small>DAILY REVIEW</small><h2>Review remaining</h2></div><button data-close>Close</button></header>
    <div class="day-tools">
      <div class="day-line"><input type="search" aria-label="Find tasks" placeholder="Search tasks or links" data-search>
        <select aria-label="Review group" data-filter data-no-fancy="1"></select></div>
      <div class="day-line"><label><input type="checkbox" data-all> <span data-count></span></label>
        <button data-ai title="Suggest actions for up to 20 tasks using the local model">Suggest locally</button></div>
    </div>
    <div data-list></div>
    <div class="day-actions" role="group" aria-label="Task actions">
      <div data-message role="status"></div>
      <div data-choices>${Object.entries(names).map(([key,name])=>`<button data-action="${key}">${name}</button>`).join('')}</div>
      <form hidden>
        <strong data-prompt></strong><p data-summary></p>
        <select aria-label="Choose project" data-project data-no-fancy="1"></select>
        <input type="date" aria-label="Scheduled date" data-date>
        <input type="text" aria-label="Drop reason" maxlength="500" data-reason placeholder="Why are you dropping these?">
        <div class="day-line"><button type="button" data-cancel>Cancel</button><button type="submit" data-apply>Apply</button></div>
      </form>
    </div>`;
  async function open(day,refresh){
    if(working||document.getElementById('dayReview')) return;
    const panel=document.createElement('dialog');
    panel.id='dayReview';panel.setAttribute('aria-label','Daily review');
    panel.innerHTML=shell;document.body.append(panel);
    const $=key=>panel.querySelector('[data-'+key+']');
    const form=panel.querySelector('form'),list=$('list'),filter=$('filter'),select=$('all');
    const projects=db.projects.filter(p=>!p.deletedAt&&!p.archivedAt);
    const selected=new Set(),advice=new Map();
    const tomorrow=DayPlan.shift(day,1);
    const weekday=new Date(day+'T12:00:00Z').getUTCDay();
    const sunday=DayPlan.shift(day,weekday?7-weekday:1);
    let rows=[],matches=[],busy=false,choice,asking=false;
    const message=s=>{$('message').textContent=s;};
    const selectionMessage=()=>message(selected.size?
      'Choose an action · '+selected.size+' selected':'Select tasks to enable actions.');
    const groups={
      all:['All open',()=>true],captured:['Captured today',r=>r.t.captured&&r.when===day],
      earlier:['Unfinished',r=>r.when<day],yesterday:['Yesterday',r=>r.when===DayPlan.shift(day,-1)],
      links:['Links',r=>r.link],aging:['8+ days',r=>r.days>=8],weekly:['Weekly cleanup',r=>r.days>=30],
      duplicates:['Possible duplicates',r=>r.duplicate],focus:['In focus',r=>r.t.focusDay===day]
    };
    function update(){
      const n=selected.size;
      select.checked=!!n&&n===matches.length;
      select.indeterminate=!!n&&n<matches.length;
      select.disabled=!matches.length||!!choice;
      $('count').textContent=n?n+' selected':'Select all · '+matches.length;
      $('ai').disabled=asking||!matches.length||!!choice;
      for(const b of panel.querySelectorAll('[data-action]')) b.disabled=!n;
      $('search').disabled=filter.disabled=!!choice;
      list.inert=!!choice;
    }
    function render(reset=true){
      const q=$('search').value.toLowerCase().trim();
      matches=rows.filter(r=>groups[filter.value][1](r)&&(!q||[r.t.title,r.t.description].some(s=>s?.toLowerCase().includes(q))));
      list.innerHTML=matches.map(({t,origin,days,hint,duplicate,link},index)=>{
        const badges=[t.focusDay===day?'In focus':'',t.due?'Due '+t.due:'',days?days+'d old':'Today',hint,
          duplicate?'Possible duplicate':''].filter(Boolean).map(e).join(' · ');
        const suggestion=advice.get(t.id);
        const project=projects.find(p=>p.id===suggestion?.projectId);
        return `<div class="day-item"><label>
          <input type="checkbox" data-index="${index}" ${selected.has(t.id)?'checked':''}>
          <span><strong>${e(link?.title||LinkLabels.plain(t.title))}</strong>
          ${link?`<small>${e(link.host)}</small>`:''}
          <small title="Original day ${e(origin)}">${badges}</small></span></label>
          ${suggestion?`<div class="day-tip"><button data-tip="${index}">${names[suggestion.action]}${project?' · '+e(project.name):''}</button> ${e(suggestion.reason)}</div>`:''}
        </div>`;
      }).join('')||`<p>${rows.length?'No matches here. Try All open.':'All clear for today.'}</p>`;
      if(reset) list.scrollTop=0;
      update();
    }
    function load(){
      const current=filter.value;
      rows=DayPlan.enrich(DayPlan.snapshot(db,day).rows).map(r=>({...r,t:{...r.t}}));
      rows.sort((a,b)=>b.days-a.days);
      filter.replaceChildren();
      for(const [k,[label,test]] of Object.entries(groups)){
        const total=rows.filter(test).length;
        if(total||k==='all') filter.add(new Option(label+' · '+total,k));
      }
      if(current&&rows.some(groups[current][1])) filter.value=current;
      render(false);
    }
    function clear(){
      choice=null;form.hidden=true;$('choices').hidden=false;
      $('reason').value='';update();
    }
    function choose(action,items,projectId){
      if(!items.length||busy) return;
      if(items.length>500) return message('Choose up to 500 at once.');
      if(action==='reading'&&items.some(r=>!r.link)) return message('Use the Links filter. Each task needs one link, DOI or arXiv ID.');
      if(action==='focus'){
        const count=new Set([...DayPlan.snapshot(db,day).focus,...items.map(r=>r.t)].map(t=>t.id)).size;
        if(count>3) return message('Choose up to three focus tasks. Unstar a task in Today to free a slot.');
      }
      if(action==='project'&&!projects.length) return message('Create a project first.');
      const details={
        today:'Move the original tasks into Today. Keep their deadlines.',
        focus:'Pin these tasks at the top of Today. Keep their deadlines.',
        tomorrow:'Set the due date to '+tomorrow+' and show these tasks tomorrow.',
        week:'Choose a date to show these tasks and replace their due dates.',
        reading:'Keep existing bookmarks and progress. Find the original tasks in Review → Tasks → Filed.',
        research:'Send to the Research inbox. Keep originals under Review → Tasks → Filed.',
        project:'Move the tasks to this project with their deadlines and notes.',
        backlog:'Park these tasks until you restore them.',
        drop:'Keep the reason and history under Review → Tasks → Dropped.',
        done:'Mark as complete. Repeating tasks will follow their normal schedule.'
      };
      choice={action,items};
      $('prompt').textContent=names[action]+' · '+items.length+(items.length===1?' task':' tasks');
      $('summary').textContent=details[action];
      for(const [key,kind] of [['reason','drop'],['project','project'],['date','week']]){
        $(key).hidden=action!==kind;$(key).required=action===kind;
      }
      $('project').replaceChildren(new Option('Choose a project',''));
      for(const p of projects) $('project').add(new Option(p.name,p.id));
      $('project').value=projectId||'';
      $('date').min=tomorrow;$('date').value=sunday;
      $('choices').hidden=true;form.hidden=false;message('');update();
      (form.querySelector('input:not([hidden]),select:not([hidden])')||$('apply')).focus();
    }
    $('cancel').onclick=()=>{clear();selectionMessage();};
    form.onsubmit=async event=>{
      event.preventDefault();
      if(busy||!choice) return;
      const {action,items}=choice;
      const fields={action};
      if(action==='tomorrow'||action==='week'){
        fields.action='schedule';fields.due=action==='tomorrow'?tomorrow:$('date').value;
      }
      if(action==='drop') fields.reason=$('reason').value.trim();
      if(action==='project') fields.projectId=$('project').value;
      busy=true;panel.inert=true;message('Saving…');
      try{
        await post(day,items.map(r=>r.t),fields);
        selected.clear();items.forEach(r=>advice.delete(r.t.id));
        clear();load();refresh();
        message(names[action]+' · '+items.length+' saved');
      }catch(err){message(err.message+' Close and reopen to refresh.');}
      finally{panel.inert=false;busy=false;}
    };
    $('choices').onclick=ev=>{
      const action=ev.target.dataset.action;
      if(action) choose(action,matches.filter(r=>selected.has(r.t.id)));
    };
    list.onclick=ev=>{
      const r=matches[ev.target.dataset.tip];
      if(!r) return;
      const tip=advice.get(r.t.id);
      choose(tip.action,[r],tip.projectId);
    };
    list.onchange=ev=>{
      const row=matches[ev.target.dataset.index];
      if(!row) return;
      if(ev.target.checked) selected.add(row.t.id);else selected.delete(row.t.id);
      update();selectionMessage();
    };
    select.onchange=()=>{
      selected.clear();
      if(select.checked) matches.forEach(r=>selected.add(r.t.id));
      render(false);selectionMessage();
    };
    $('search').oninput=filter.onchange=()=>{selected.clear();render();message('Select tasks to review.');};
    $('ai').onclick=async()=>{
      const items=matches.filter(r=>!selected.size||selected.has(r.t.id)).slice(0,20);
      if(!items.length||asking) return;
      asking=true;update();message('Asking your local model about '+items.length+' tasks…');
      try{
        const data=await post(day,items.map(r=>r.t),{action:'suggest'});
        for(const tip of data.suggestions){
          const original=items.find(r=>r.t.id===tip.id);
          if(original&&rows.some(r=>r.t.id===tip.id&&r.t.updatedAt===original.t.updatedAt)) advice.set(tip.id,tip);
        }
        render(false);message(data.suggestions.length?'Select a suggestion to review it before applying.':'No suggestions. Choose your own actions.');
      }catch(err){message(err.message);}
      finally{asking=false;update();}
    };
    panel.oncancel=ev=>{if(busy||choice){ev.preventDefault();if(!busy) $('cancel').click();}};
    $('close').onclick=()=>{if(!busy) panel.close();};
    panel.onclose=()=>panel.remove();
    panel.onkeydown=ev=>{ev.stopPropagation();if((ev.ctrlKey||ev.metaKey)&&ev.key.toLowerCase()==='s') ev.preventDefault();};
    panel.showModal();
    busy=true;panel.inert=true;message('Syncing tasks…');
    const saved=await persistDB();
    panel.inert=false;busy=false;
    if(!saved){panel.querySelector('.day-tools').hidden=$('choices').hidden=true;message('Could not sync. Close and try again.');return;}
    load();refresh();message('Select tasks or ask for up to 20 local suggestions.');
  }
  return {star,bind};
})();
