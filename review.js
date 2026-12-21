// Calendar keys use local dates. Monthly habit keys already represent civil days.
const Review=(()=>{
  let tab='overview',days=7,queue='pending',query='',priority='',point='';
  const key=value=>{
    if(!value) return '';
    if(typeof value==='string'&&/^\d{4}-\d\d-\d\d$/.test(value)) return value;
    const d=new Date(value);
    if(!Number.isFinite(d.getTime())) return '';
    return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);
  };
  const date=k=>new Date(k+'T12:00:00');
  const shift=(k,n)=>{const d=date(k);d.setDate(d.getDate()+n);return key(d);};
  const short=k=>date(k).toLocaleDateString(undefined,{month:'short',day:'numeric'});
  function measure(today,span,tasks,habits,notes){
    const start=shift(today,1-span),previous=shift(start,-span),byDay=new Map();
    const bucket=k=>{
      if(!byDay.has(k)) byDay.set(k,{tasks:[],habits:[]});
      return byDay.get(k);
    };
    for(const t of tasks) if(!t.deletedAt&&t.status==='DONE'&&t.completedAt) bucket(key(t.completedAt)).tasks.push(t);
    for(const h of habits) if(!h.deletedAt) for(const [day,done] of Object.entries(h.completions||{})){
      if(done===true) bucket(day).habits.push(h);
    }
    let streak=0,prior=0;
    const counts=[],finished=[],checks=[],totals=Array(7).fill(0);
    for(let i=0;i<span;i++){
      const k=shift(start,i),{tasks,habits}=bucket(k);
      const count=tasks.length+habits.length;
      counts.push({k,count,tasks,habits});
      finished.push(...tasks);checks.push(...habits);
      totals[date(k).getDay()]+=count;
      const before=bucket(shift(previous,i));
      prior+=before.tasks.length+before.habits.length;
    }
    for(let i=0;i<=byDay.size;i++){
      const entry=byDay.get(shift(today,-i));
      if(entry&&(entry.tasks.length||entry.habits.length)) streak++;
      else if(i>0) break;
    }
    const created=notes.filter(n=>!n.deletedAt&&key(n.createdAt)>=start&&key(n.createdAt)<=today);
    return {start,counts,finished,checks,prior,streak,created,totals};
  }
  function draw({pending,backlog,history,projects,habits,research,notebooks,logs,tags,cleanup}){
    const today=todayKey(),e=htmlesc;
    const stats=measure(today,days,db.tasks,db.monthly||[],db.notes);
    const {start,counts,finished,checks,prior,streak,created,totals}=stats;
    const total=finished.length+checks.length,delta=total-prior;
    const priorityRank={high:0,medium:1,low:2};
    const order=(a,b)=>(a.due||'9999').localeCompare(b.due||'9999')||(priorityRank[a.priority]??1)-(priorityRank[b.priority]??1);
    pending.sort(order);
    const groups={
      late:['Overdue',pending.filter(t=>t.due&&t.due<today)],
      today:['Due today',pending.filter(t=>t.due===today)],
      soon:['Next 7 days',pending.filter(t=>t.due>today&&t.due<=shift(today,7))],
      pending:['All pending',pending],backlog:['Backlog',backlog],
      filed:['Filed',db.tasks.filter(t=>!t.deletedAt&&t.status==='FILED').sort((a,b)=>String(b.filed?.at||'').localeCompare(String(a.filed?.at||'')))],
      dropped:['Dropped',db.tasks.filter(t=>!t.deletedAt&&t.status==='DROPPED')],
      done:['Completed',history.slice().sort((a,b)=>(b.completedAt||'').localeCompare(a.completedAt||''))]
    };
    const tabs={overview:'Overview',tasks:'Tasks',research:'Research',activity:'Activity',cleanup:'Cleanup'};
    const projectName=new Map(db.projects.filter(p=>!p.deletedAt).map(p=>[p.id,p.name]));
    const noteById=new Map(db.notes.filter(n=>!n.deletedAt).map(n=>[n.id,n]));
    const top=projects.slice().sort((a,b)=>b.completed-a.completed)[0];
    const peak=Math.max(1,...counts.map(c=>c.count));
    const best=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][totals.indexOf(Math.max(...totals))];
    const countOf=k=>groups[k][1].length;
    const nav=(k,title)=>`<button class="btn" data-rv-tab="${k}">${title} →</button>`;
    const listButton=(t,action)=>`<div class="rv-line"><div>${LinkLabels.html(t.title)}
      <small>${e([projectName.get(t.projectId),t.priority==='high'?'High priority':'',t.status==='DONE'?shortSafe(t.completedAt):t.due&&short(t.due)].filter(Boolean).join(' · '))}</small>
      </div>${action}</div>`;
    const shortSafe=value=>key(value)?short(key(value)):'';
    const taskButton=t=>`<button class="btn" data-view-task="${e(t.id)}">View</button>`;
    function progress(){
      return projects.map(({project,completed,total,progress})=>`<button class="rv-progress" data-open-project="${e(project.id)}">
        <span>${e(project.name)}</span><small>${completed}/${total} · ${progress}%</small>
        <progress max="100" value="${progress}" aria-label="${e(project.name)}"></progress></button>`).join('')||'<p>No project tasks yet.</p>';
    }
    function overview(){
      const allDone=history.length+(db.monthly||[]).filter(m=>!m.deletedAt).reduce((sum,h)=>sum+Object.values(h.completions||{}).filter(v=>v===true).length,0);
      const all=allDone+pending.length;
      return `<div class="rv-pair">
        <section class="rv-box rv-trend">
          <div class="rv-head"><h3>Activity</h3><select aria-label="Review range" id="rvRange" data-no-fancy>
            ${[7,14,30].map(n=>`<option value="${n}" ${days===n?'selected':''}>Last ${n} days</option>`).join('')}</select></div>
          <div class="rv-total"><strong>${total}</strong> completions <small>${delta>0?'+':''}${delta} vs previous ${days} days</small></div>
          <div class="rv-bars">${counts.map(({k,count,tasks,habits})=>`<button data-day="${k}" aria-pressed="${point===k}" title="${short(k)} · ${count} completed" aria-label="${short(k)} · ${count} completed">
            <span style="height:${100*habits.length/peak}%"></span><i style="height:${100*tasks.length/peak}%"></i></button>`).join('')}</div>
          <div class="rv-head"><small>${short(start)}</small><small>${short(today)}</small></div>
          <div class="rv-legend"><b>${finished.length} tasks</b><b>${checks.length} habits</b><span>${created.length} new notes</span></div>
          <div id="rvDay"></div>
        </section>
        <section class="rv-box"><div class="rv-head"><h3>Needs attention</h3>${nav('tasks','All tasks')}</div>
        <div class="rv-numbers">${['late','today','soon'].map(k=>`<button data-queue="${k}"><strong>${countOf(k)}</strong>${groups[k][0]}</button>`).join('')}</div>
        ${pending.slice(0,3).map(t=>listButton(t,taskButton(t))).join('')||'<p>No pending tasks.</p>'}
        </section></div>
        <div class="rv-pair"><section class="rv-box"><div class="rv-head"><h3>Project progress</h3>${nav('activity','Activity')}</div>
        ${progress()}</section>
        <section class="rv-box"><div class="rv-head"><h3>Patterns</h3>${nav('research','Research')}</div>
          <div class="rv-line">Completed today <b>${counts.at(-1).count}</b></div>
          <div class="rv-line">Current streak <b>${streak} days</b></div>
          <div class="rv-line">Busiest day in range <b>${total?best:'—'}</b></div>
          <div class="rv-line">All-time progress <b>${allDone}/${all} · ${all?Math.round(allDone*100/all):0}%</b></div>
          ${top?.completed?`<div class="rv-line">Top project <b>${e(top.project.name)} · ${top.completed}</b></div>`:''}
        </section></div>`;
    }
    function work(){
      return `<section class="rv-box"><div class="rv-tabs">${Object.entries(groups).map(([k,[name,rows]])=>
        `<button class="btn" aria-pressed="${queue===k}" data-queue="${k}">${name} · ${rows.length}</button>`).join('')}</div>
        <div class="work-row"><input type="search" id="rvSearch" placeholder="Find a task or project" aria-label="Search tasks" value="${e(query)}">
        <select id="rvPriority" data-no-fancy aria-label="Task priority"><option value="">Any priority</option>
        ${Object.keys(priorityRank).map(k=>`<option value="${k}" ${priority===k?'selected':''}>${k} · ${pending.filter(t=>(t.priority||'medium')===k).length} pending</option>`).join('')}</select></div>
        <small id="rvMatches"></small><div id="rvTasks"></div></section>`;
    }
    function taskList(){
      const rows=groups[queue][1].filter(t=>(!priority||priority===(t.priority||'medium'))&&
        [t.title,t.description,projectName.get(t.projectId),...(t.tags||[])].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
      get('rvMatches').textContent=rows.length+' matching';
      CompactLists.attach(get('rvTasks'),'review tasks',{key:[queue,priority,query],data:rows,render:t=>{
        const id=e(t.id);
        const source=projectName.has(t.projectId)?`data-open-project="${e(t.projectId)}"`:noteById.has(t.noteId)?`data-open="${e(t.noteId)}"`:'';
        return listButton(t,`<div class="rv-buttons">${t.status==='FILED'?`<small>${t.filed?.destination==='research'?'Research inbox':'Reading'} · ${e(t.originDay)}</small>`:''}${taskButton(t)}${source?`<button class="btn" ${source}>Source</button>`:''}
          ${t.status==='TODO'?`<button class="btn" data-tomorrow="${id}">Tomorrow</button><button class="btn acc" data-done="${id}">Done</button>`:
          `<button class="btn" data-restore="${id}">Reopen</button>`}</div>`);
      }});
    }
    function researchPanel(){
      const links=(db.links||[]).filter(x=>!x.deletedAt);
      return `<section class="rv-box"><div class="rv-head"><h3>Research Lab</h3><button class="btn" data-coach>Weekly coach →</button></div>
        <div id="rvLab">Loading research…</div></section>
        <div class="rv-pair"><section class="rv-box"><h3>Reading list</h3>
        ${['NEW','READING','READ'].map((s,i)=>`<div class="rv-line">${['To read','Reading','Finished'][i]} <b>${links.filter(l=>(l.status||'NEW')===s).length}</b></div>`).join('')}
        <button class="btn" data-goto="links">Open reading list →</button></section>
        <section class="rv-box"><h3>Research notebook</h3>${research}</section></div>`;
    }
    async function lab(target){
      try{
        const res=await fetch('/api/lab',{cache:'no-store'});
        if(!res.ok) throw Error();
        const rows=(await res.json()).records.filter(r=>!r.deletedAt);
        const open=rows.filter(r=>!LabSchema.finished(r)).sort(order);
        target.innerHTML=`<div class="rv-tabs">${Object.entries(LabSchema.kinds).map(([k,s])=>`<button class="btn" data-lab="${k}">${s.label} · ${rows.filter(r=>r.kind===k).length}</button>`).join('')}</div>
          <h3>Open work · ${open.length}</h3>`+open.slice(0,6).map(r=>`<div class="rv-line"><div><b>${e(r.title)}</b>
            <small>${e([r.stage,r.due,r.next].filter(Boolean).join(' · '))}</small></div><button class="btn" data-record-id="${e(r.id)}">Open</button></div>`).join('')+
          (open.length?'<button class="btn" data-reflect>Ask about these records</button>':'<p>Start with a paper from Library.</p>');
        const ask=target.querySelector('[data-reflect]');
        if(ask) ask.onclick=()=>Ask.start(open.slice(0,6).map(r=>'lab:'+r.id),'What should I prioritize next, and what evidence is missing?');
      }catch{target.textContent='Reconnect to see Research Lab.';}
    }
    const root=document.createElement('div');
    root.className='review studio';
    root.innerHTML=`<div class="rv-head"><h2>Review</h2><button class="btn acc" id="rvNote">${tab==='overview'?days:7}-day reflection</button></div>
      <div class="rv-tabs">${Object.entries(tabs).map(([k,name])=>`<button class="btn" aria-pressed="${k===tab}" data-rv-tab="${k}">${name}</button>`).join('')}</div>
      ${tab==='overview'?overview():tab==='tasks'?work():tab==='research'?researchPanel():tab==='activity'?
      `<section class="rv-box"><h3>Habit streaks · ${today.slice(0,7)}</h3>${habits}</section><div class="rv-pair">
       <section class="rv-box"><h3>Notebook activity</h3>${notebooks}</section>
       <section class="rv-box"><h3>Recent daily logs</h3>${logs}<h3>Tags</h3>${tags}</section></div>`:cleanup()}`;
    content.replaceChildren(root);
    const get=id=>root.querySelector('#'+id);
    function dayPanel(){
      const day=counts.find(c=>c.k===point);
      get('rvDay').innerHTML=day?`<h3>${short(day.k)}</h3>`+(day.tasks.map(t=>listButton(t,taskButton(t))).join('')+
        day.habits.map(h=>`<p>Habit · ${e(h.title)}</p>`).join('')||'<small>No completions</small>'):'';
      CompactLists.attach(get('rvDay'),'completions',{items:':scope > .rv-line, :scope > p',inside:true,key:point});
      root.querySelectorAll('[data-day]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.day===point)));
    }
    if(tab==='overview'){
      get('rvRange').onchange=ev=>{days=Number(ev.target.value);point='';renderReview();};
      dayPanel();
    }
    if(tab==='tasks'){
      taskList();
      get('rvSearch').oninput=ev=>{query=ev.target.value;taskList();};
      get('rvPriority').onchange=ev=>{priority=ev.target.value;taskList();};
    }
    if(tab==='research') lab(get('rvLab'));
    get('rvNote').onclick=()=>{
      const span=tab==='overview'?days:7;
      const period=measure(today,span,db.tasks,db.monthly||[],db.notes);
      const title='Review · '+period.start+' – '+today;
      const found=db.notes.find(n=>!n.deletedAt&&n.title===title&&n.tags?.includes('reflection'));
      const body=['## Wins',period.finished.length+' tasks · '+period.checks.length+' habits · '+period.created.length+' notes created',
        ...period.finished.slice(0,12).map(t=>'- '+LinkLabels.plain(t.title)),'','## What did I learn?','','## What got in the way?','','## Next priorities',
        ...pending.slice(0,3).map(t=>'- [ ] '+LinkLabels.plain(t.title))].join('\n');
      openNote((found||createNote({title,content:body,tags:['reflection']})).id);
    };
    root.addEventListener('click',event=>{
      const b=event.target.closest('button');
      if(!b||!root.isConnected||b.onclick) return;
      const d=b.dataset;
      if(d.rvTab){tab=d.rvTab;return renderReview();}
      if(d.queue){tab='tasks';queue=d.queue;priority=query='';return renderReview();}
      if(d.day){point=point===d.day?'':d.day;return dayPanel();}
      if(d.viewTask) return openTaskModal(d.viewTask);
      if(d.open) return openNote(d.open);
      if(d.openProject) return openProjectContext(d.openProject);
      if(d.done){setTaskStatus(d.done,'DONE');renderNav();return renderReview();}
      if(d.restore) return reopenReviewedTask(d.restore);
      if(d.tomorrow){
        const t=db.tasks.find(x=>x.id===d.tomorrow&&!x.deletedAt);
        if(t){
          t.due=shift(today,1);t.updatedAt=nowISO();if(t.repeat==='monthly') t.repeatDay=date(t.due).getDate();
          appendTaskJournal(t.id,'schedule','Moved to '+t.due);renderNav();renderReview();
        }
      }
      if(d.lab||d.recordId||b.hasAttribute('data-coach')) return ResearchLab.visit(d.lab||'review',d.recordId);
      if(d.goto){_navPush();route=d.goto;render();}
    });
  }
  return {draw,measure};
})();
if(typeof module!=='undefined') module.exports=Review;
