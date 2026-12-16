// Calendar keys are civil dates. Noon avoids DST changes around midnight.
const Planner = (() => {
  const key = d => [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
  const date = value => new Date(value+'T12:00:00');
  const modes = ['Board','Calendar','Timeline','Progress'];
  const lanes = {BACKLOG:'Backlog', TODO:'To do', DONE:'Done'};
  let mode = 'Board', project = '', month, filter = '';

  function repeat(task) {
    if (!['daily','weekly','monthly'].includes(task.repeat) || task.nextTaskId) return;
    const d = date(task.due || todayKey());
    const anchor = task.repeatDay || d.getDate();
    if (task.repeat === 'monthly') {
      d.setMonth(d.getMonth()+2, 0);
      d.setDate(Math.min(anchor, d.getDate()));
    } else d.setDate(d.getDate() + (task.repeat === 'weekly' ? 7 : 1));
    const next = createTask({...task, due:key(d), noteId:null,
      subtasks:(task.subtasks || []).map(s => ({id:uid(), title:s.title, status:'TODO'}))});
    next.repeat = task.repeat;
    next.repeatDay = anchor;
    task.nextTaskId = next.id;
  }

  function startReminders() {
    const check = () => {
      if(view && view.day!==todayKey() && document.getElementById('dueBanner')){
        summary();
        renderNav();
      }
      if (localStorage.getItem('ultraRemind') !== 'on' || window.Notification?.permission !== 'granted') return;
      const day = todayKey();
      const sent = new Set(JSON.parse(localStorage.getItem('ultraSent:'+day) || '[]'));
      for (const t of db.tasks) {
        if (t.deletedAt || t.status !== 'TODO' || t.due !== day || sent.has(t.id)) continue;
        try {
          new Notification('Due today', {body:LinkLabels.plain(t.title), tag:t.id});
          sent.add(t.id);
          localStorage.setItem('ultraSent:'+day, JSON.stringify([...sent]));
        } catch { break; }
      }
    };
    check();
    setInterval(check, 60000);
  }

  const labels={late:'Overdue',today:'Due today',next:'Upcoming'};
  const weight={high:0,medium:1,low:2};
  const stamp=value=>Date.parse(value+'T00:00:00Z');
  function shortDate(value,day){
    return date(value).toLocaleDateString(undefined,{month:'short',day:'numeric',
      year:value.slice(0,4)!==day.slice(0,4)?'numeric':undefined});
  }

  // A single set of counts and rows, always based on the local calendar day.
  // Keep view state across saves, including the in-progress date picker.
  const arrow='<svg class="deadline-arrow" aria-hidden="true" viewBox="0 0 16 16"><path d="M4 12l8-8M5 4h7v7"/></svg>';
  const snapshots=new WeakMap();
  let view;
  function summary(force=false) {
    const box=document.getElementById('dueBanner');
    if(!box) return;
    const day=todayKey(), e=htmlesc;
    const groups={late:[],today:[],next:[]};
    const projects=new Map(db.projects.filter(p=>!p.deletedAt).map(p=>[p.id,p]));
    const notes=new Map(db.notes.filter(n=>!n.deletedAt).map(n=>[n.id,n]));
    function source(t){
      const p=projects.get(t.projectId), n=notes.get(t.noteId);
      if(p) return {name:p.name,project:p.id};
      if(n?.dateIndex) return {name:'Daily · '+shortDate(n.dateIndex,day),day:n.dateIndex};
      if(n) return {name:n.title||'Note',note:n.id};
    }
    for(const t of db.tasks){
      if(!t.deletedAt && t.status==='TODO' && t.due)
        groups[t.due<day?'late':t.due===day?'today':'next'].push(t);
    }
    if(!view || view.day!==day || view.page!==selectedDailyDate){
      view={day,page:selectedDailyDate,active:selectedDailyDate!==day?'':groups.late.length?'late':groups.today.length?'today':'',
        limit:3,priority:false,edit:null,undo:null};
    }
    const state=view;
    if(!state.active && !state.collapsed && selectedDailyDate===day){
      state.active=groups.late.length?'late':groups.today.length?'today':'';
    }
    const active=state.active;
    const rows=groups[active]||[];
    const byDate=(a,b)=>a.due.localeCompare(b.due);
    const byPriority=(a,b)=>(weight[a.priority]??1)-(weight[b.priority]??1);
    rows.sort((a,b)=>state.priority?byPriority(a,b)||byDate(a,b):byDate(a,b)||byPriority(a,b));
    const visible=rows.slice(0,state.limit);
    const signature=JSON.stringify([day,Object.values(groups).map(g=>g.length),
      visible.map(t=>[t.id,t.title,t.priority,t.due,t.repeat,source(t),t.subtasks?.map(s=>s.status)])]);
    if(!force && snapshots.get(box)===signature) return;
    snapshots.set(box,signature);
    const offset=n=>{const d=date(day);d.setDate(d.getDate()+n);return key(d);};
    function row(t){
      const id=e(t.id), target=source(t), days=(stamp(day)-stamp(t.due))/86400000;
      const due=shortDate(t.due,day);
      const age=days>0?(days===1?'1 day late':days+' days late'):days===0?'Today':days===-1?'Tomorrow':due;
      const detail=days>0?age+' · '+due:age;
      const sub=t.subtasks||[];
      const progress=sub.length?sub.filter(s=>s.status==='DONE').length+'/'+sub.length+' subtasks':'';
      const editing=state.edit===t.id;
      const title=e(LinkLabels.plain(t.title));
      return `<article class="deadline" data-deadline="${id}">
        <label class="deadline-check"><input type="checkbox" data-due-done="${id}" aria-label="Complete ${title}"></label>
        <div class="deadline-copy">
          <div class="deadline-title">${LinkLabels.html(t.title)}</div>
          <div class="deadline-meta">
            <time datetime="${e(t.due)}">${e(detail)}</time>
            ${t.priority==='high'?'<b>High</b>':''}
            ${target?`<button data-due-open="${id}" title="Open ${e(target.name)}">${e(target.name)} ${arrow}</button>`:''}
            ${progress?`<span>${progress}</span>`:''}
            ${t.repeat?`<span>↻ ${e(t.repeat)}</span>`:''}
          </div>
        </div>
        <button class="deadline-toggle" data-schedule aria-expanded="${editing}" aria-label="Reschedule or edit ${title}">
          <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18M8 15h3"/></svg>
          <span>${editing?'Close':'Reschedule'}</span>
        </button>
        ${editing?`<div class="deadline-editor">
          <div class="deadline-presets">
            ${[[0,'Today'],[1,'Tomorrow'],[7,'In a week']].map(([n,name])=>`<button class="btn" data-shift="${offset(n)}" ${t.due===offset(n)?'disabled':''}>${name}</button>`).join('')}
          </div>
          <form><input aria-label="New due date" type="date" required value="${e(t.due)}">
            <button class="btn acc">Set date</button></form>
          <button class="deadline-link" data-task-edit>Edit task</button>
        </div>`:''}
      </article>`;
    }
    const undo=state.undo;
    box.innerHTML=`
      ${selectedDailyDate!==day?'<small>Current deadlines across all days</small>':''}
      <div class="agenda" role="group" aria-label="Deadlines">
        ${Object.entries(labels).map(([id,name])=>`<button data-focus="${id}" aria-expanded="${active===id}" aria-controls="deadlineList"><strong>${groups[id].length}</strong>${name}</button>`).join('')}
      </div>
      <div id="deadlineList" data-group="${active}" ${active?'':'hidden'}>
        <div class="deadline-bar">
          <button class="deadline-link" data-sort aria-pressed="${state.priority}" title="Change sort order">${state.priority?'High priority first':active==='late'?'Oldest first':'Earliest first'} ⇅</button>
          <button class="deadline-link" data-timeline>Planner ${arrow}</button>
          <button class="deadline-link" data-collapse>Hide</button>
        </div>
        ${visible.map(row).join('')||`<p class="muted">${active==='late'?'No overdue tasks.':active==='today'?'Nothing due today.':'No upcoming deadlines.'}</p>`}
        ${rows.length>3?`<div class="deadline-foot">
          <span>${visible.length} of ${rows.length}</span>
          ${rows.length>visible.length?'<button class="deadline-link" data-more>Show more</button>':''}
          ${visible.length>3?'<button class="deadline-link" data-less>Show less</button>':''}
        </div>`:''}
      </div>
      <div class="deadline-feedback" role="status">${undo?`<span>${e(undo.message)}</span><button class="deadline-link" data-undo>Undo</button>`:''}</div>`;

    SourceNotes.attach(box);
    function switchTo(group){
      state.collapsed=!group;
      state.active=group;
      state.limit=3;
      state.edit=null;
      summary(true);
      box.querySelector('[data-focus="'+(group||active)+'"]')?.focus({preventScroll:true});
    }
    function redraw(){
      window.drawTasks?.();
      window.drawBacklog?.();
      window.drawProjectTasks?.();
      renderNav();
      summary(true);
    }
    function act(t,newDue){
      if(t.status!=='TODO' || t.deletedAt) return summary(true);
      const original={id:t.id,due:t.due,anchor:t.repeatDay,group:active};
      state.edit=null;
      if(newDue){
        if(newDue===t.due) return summary(true);
        t.due=newDue;
        t.repeatDay=null;
        appendTaskJournal(t.id,'reschedule','Due date changed from '+original.due+' to '+newDue);
      } else {
        const previousNext=t.nextTaskId;
        setTaskStatus(t.id,'DONE');
        if(!previousNext && t.nextTaskId){
          const next=db.tasks.find(r=>r.id===t.nextTaskId);
          original.generated={id:next.id,updated:next.updatedAt};
        }
      }
      state.undo={...original,updated:t.updatedAt,completed:!newDue,
        message:(newDue?'Due '+shortDate(newDue,day):'Completed')+' · '+LinkLabels.plain(t.title)};
      const last=state.undo;
      setTimeout(()=>{
        if(view!==state || state.undo!==last) return;
        state.undo=null;
        document.querySelector('#dueBanner .deadline-feedback')?.replaceChildren();
      },15000);
      redraw();
    }
    box.onclick=event=>{
      const b=event.target.closest('button');
      if(!b) return;
      const d=b.dataset;
      if(d.focus) return switchTo(d.focus===active?'':d.focus);
      if(b.hasAttribute('data-collapse')) return switchTo('');
      if(b.hasAttribute('data-timeline')){
        filter=active; mode='Timeline'; project='';
        _navPush(); route='planner'; render(); return;
      }
      if(b.hasAttribute('data-undo') && undo){
        const t=db.tasks.find(t=>t.id===undo.id);
        state.undo=null;
        if(!t || t.deletedAt || t.updatedAt!==undo.updated){
          showQuickToast('Task changed. Open it to review.');
          return summary(true);
        }
        // Reversing a completion should not leave an extra recurring task.
        // Never remove a follow-up which someone has already changed.
        if(undo.generated){
          const follow=db.tasks.find(r=>r.id===undo.generated.id);
          if(!follow || follow.updatedAt!==undo.generated.updated || follow.deletedAt || follow.status!=='TODO'){
            showQuickToast('The next occurrence changed. Review both tasks in Planner.');
            return summary(true);
          }
          delete t.nextTaskId;
          deleteTask(follow.id);
        }
        state.active=undo.group;
        state.edit=null;
        if(undo.completed) setTaskStatus(t.id,'TODO');
        else {
          t.due=undo.due;
          t.repeatDay=undo.anchor;
          appendTaskJournal(t.id,'reschedule','Restored due date '+undo.due);
        }
        return redraw();
      }
      if(b.hasAttribute('data-sort')){
        state.priority=!state.priority; state.edit=null;
        summary(true);
        box.querySelector('[data-sort]').focus({preventScroll:true});
        return;
      }
      if(b.hasAttribute('data-more') || b.hasAttribute('data-less')){
        state.limit=b.hasAttribute('data-more')?state.limit+5:3;
        summary(true);
        if(state.limit===3) box.scrollIntoView({block:'nearest'});
        return;
      }
      const t=rows.find(t=>t.id===b.closest('[data-deadline]')?.dataset.deadline);
      if(!t) return;
      if(b.hasAttribute('data-schedule')){
        state.edit=state.edit===t.id?null:t.id;
        summary(true);
        box.querySelectorAll('[data-schedule]')[visible.indexOf(t)]?.focus({preventScroll:true});
      }
      if(d.shift) act(t,d.shift);
      if(b.hasAttribute('data-task-edit')) openTaskModal(t.id);
      if(d.dueOpen){
        const target=source(t);
        if(target?.project){ _navPush(); route='projects'; currentProjectId=target.project; render(); }
        else if(target?.day){ _navPush(); route='today'; selectedDailyDate=target.day; render(); }
        else if(target?.note) openNote(target.note);
      }
    };
    box.onchange=event=>{
      const t=rows.find(t=>t.id===event.target.dataset.dueDone);
      if(t && event.target.checked) act(t);
    };
    box.onsubmit=event=>{
      event.preventDefault();
      const t=rows.find(t=>t.id===event.target.closest('[data-deadline]').dataset.deadline);
      if(t) act(t,event.target.querySelector('input').value);
    };
  }

  function draw() {
    month ||= todayKey().slice(0,7);
    const e = htmlesc, day = todayKey();
    const projects = db.projects.filter(p=>!p.deletedAt);
    if (!projects.some(p=>p.id===project)) project = '';
    const recurring = _allRecurringTitles();
    const tasks = db.tasks.filter(t=>!t.deletedAt && Object.hasOwn(lanes,t.status) &&
      !isUndivergedRecurringTask(t, recurring) && (!project || t.projectId===project));
    tasks.sort((a,b)=>(a.due||'z').localeCompare(b.due||'z'));
    const names = new Map(projects.map(p=>[p.id,p.name]));
    const card = t => {
      const title=LinkLabels.html(t.title);
      const linked=title.includes('class="web-ref"');
      const edit=`<button data-edit="${e(t.id)}" ${linked?'class="btn"':''}>${linked?'Edit':title}</button>`;
      return `<article class="work-task" draggable="true" data-task="${e(t.id)}">
        ${linked?`<div class="plan-ref">${title}</div>`:edit}
        <small class="${t.due && t.due<day && t.status!=='DONE'?'late':''}">${e([names.get(t.projectId),t.due,t.repeat].filter(Boolean).join(' · '))}</small>
        <select aria-label="Move task" data-move="${e(t.id)}">${Object.entries(lanes).map(([id,label])=>`<option value="${id}" ${t.status===id?'selected':''}>${label}</option>`).join('')}</select>
        ${linked?edit:''}
      </article>`;
    };
    let body = '';
    if (mode==='Board') {
      body = '<div class="lanes">'+Object.entries(lanes).map(([id,label])=>{
        const rows = tasks.filter(t=>t.status===id);
        return `<section data-lane="${id}"><h3>${label} · ${rows.length}</h3>${rows.map(card).join('') || '<small>Drop a task here</small>'}</section>`;
      }).join('')+'</div>';
    } else if (mode==='Calendar') {
      const first = date(month+'-01');
      const days = new Date(first.getFullYear(), first.getMonth()+1,0).getDate();
      const byDate = group(tasks);
      body = `<input type="month" aria-label="Calendar month" value="${month}" id="planMonth">
        <div class="month-scroll"><div class="month-grid">${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(s=>'<b>'+s+'</b>').join('')}
        ${Array.from({length:days},(_,i)=>{
          const value = month+'-'+String(i+1).padStart(2,'0');
          return `<section class="${value===day?'is-today':''}" style="${i?'':'grid-column:'+((first.getDay()+6)%7+1)}">
            <button data-date="${value}" title="Plan a task">${i+1} +</button>
            ${(byDate.get(value)||[]).map(t=>`<button data-edit="${e(t.id)}">${t.status==='DONE'?'✓ ':''}${e(LinkLabels.plain(t.title))}</button>`).join('')}</section>`;
        }).join('')}</div></div>`;
    } else if (mode==='Timeline') {
      const rows = tasks.filter(t=> !filter || (t.status==='TODO' && t.due &&
        (filter==='late'?t.due<day:filter==='today'?t.due===day:t.due>day)));
      body = `<div class="work-row">${[['','All'],['late','Overdue'],['today','Due today'],['next','Upcoming']].map(([id,label])=>
        `<button class="btn" data-time="${id}" aria-pressed="${filter===id}">${label}</button>`).join('')}</div>`;
      for (const [due,list] of group(rows)) body += `<section class="timeline"><h3>${e(due || 'Unscheduled')}</h3>${list.map(card).join('')}</section>`;
      if (!rows.length) body += '<p>No matching tasks.</p>';
    } else {
      const counts = new Map();
      for (const t of tasks) {
        const id = names.has(t.projectId)?t.projectId:'';
        const count = counts.get(id) || {done:0,total:0};
        count.total++;
        if (t.status==='DONE') count.done++;
        counts.set(id,count);
      }
      body = [...counts].map(([id,c])=>`<article class="work-task"><button data-project="${e(id)}">${e(names.get(id)||'Unassigned')}</button>
        <progress value="${c.done}" max="${c.total}"></progress> ${c.done} of ${c.total} complete</article>`).join('') || '<p>Add tasks to see progress.</p>';
    }
    content.innerHTML = `<div class="studio"><div class="work-row"><h2>Planner</h2>
      <select id="planProject" aria-label="Project"><option value="">All projects</option>${projects.map(p=>`<option value="${e(p.id)}" ${p.id===project?'selected':''}>${e(p.name)}</option>`).join('')}</select>
      <button class="btn" id="remind">Reminders ${localStorage.ultraRemind==='on'?'on':'off'}</button></div>
      <div class="work-row">${modes.map(m=>`<button class="btn" aria-pressed="${mode===m}" data-mode="${m}">${m}</button>`).join('')}</div>
      <form class="work-row" id="planNew"><input required name="title" placeholder="Add a task" aria-label="Task title">
      <input name="due" type="date" aria-label="Due date"><button class="btn acc">Add task</button></form><div id="planBody">${body}</div></div>`;
    const panel=content.querySelector('#planBody');
    SourceNotes.attach(panel);
    if (mode==='Board') {
      panel.querySelectorAll('[data-lane]').forEach(lane=>{
        CompactLists.attach(lane,lanes[lane.dataset.lane]+' tasks',{items:'.work-task',inside:true,key:project,search:true,desktop:4});
      });
    } else if (mode==='Timeline') {
      CompactLists.attach(panel,'timeline',{items:'.work-task',groups:'.timeline',key:[project,filter],search:true});
    } else if (mode!=='Calendar') {
      CompactLists.attach(panel,'project progress',{key:project,search:true});
    }
    const one = selector => content.querySelector(selector);
    const bind = (selector,fn) => content.querySelectorAll(selector).forEach(b=>b.onclick=()=>fn(b.dataset));
    bind('[data-mode]',d=>{mode=d.mode;filter='';draw();window.scrollTo({top:0,behavior:'instant'});});
    bind('[data-time]',d=>{filter=d.time;draw();});
    bind('[data-edit]',d=>openTaskModal(d.edit));
    bind('[data-project]',d=>{if(d.project) openProjectContext(d.project);});
    bind('[data-date]',d=>{one('[name=due]').value=d.date;one('[name=title]').focus();});
    one('#planProject').onchange = ev=>{project=ev.target.value;draw();};
    if (one('#planMonth')) one('#planMonth').onchange = ev=>{if(ev.target.value){month=ev.target.value;draw();}};
    one('#planNew').onsubmit = ev=>{
      ev.preventDefault();
      const fields = new FormData(ev.target);
      if (!fields.get('title').trim()) return;
      const added=createTask({title:fields.get('title').trim(),due:fields.get('due')||null,projectId:project||null});
      filter='';mode='Board';draw();
      revealTask(added.id);
    };
    one('#remind').onclick = async ()=>{
      if(localStorage.ultraRemind==='on') localStorage.ultraRemind='off';
      else if(window.Notification && await Notification.requestPermission()==='granted') localStorage.ultraRemind='on';
      else return showQuickToast('Enable browser notifications on localhost or HTTPS to get due-date reminders.');
      if(route==='planner') draw();
    };
    function revealTask(id) {
      CompactLists.reveal([...content.querySelectorAll('[data-task]')].find(el=>el.dataset.task===id));
    }
    function move(id,status) {
      if (!tasks.some(t=>t.id===id && t.status!==status)) return;
      setTaskStatus(id,status); draw();
      revealTask(id);
    }
    content.querySelectorAll('[data-move]').forEach(s=>s.onchange=()=>move(s.dataset.move,s.value));
    content.querySelectorAll('[data-task]').forEach(el=>el.ondragstart=ev=>ev.dataTransfer.setData('application/x-ultranote',el.dataset.task));
    content.querySelectorAll('[data-lane]').forEach(el=>{
      el.ondragover=ev=>ev.preventDefault();
      el.ondrop=ev=>{ev.preventDefault();move(ev.dataTransfer.getData('application/x-ultranote'),el.dataset.lane);};
    });
  }

  function group(rows) {
    const groups = new Map();
    for (const t of rows) {
      if (!groups.has(t.due)) groups.set(t.due,[]);
      groups.get(t.due).push(t);
    }
    return groups;
  }
  return {draw,repeat,summary,startReminders};
})();
