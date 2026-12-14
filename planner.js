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

  function summary() {
    document.querySelector('.agenda')?.remove();
    const heading = document.querySelector('.daily-heading');
    if (!heading || selectedDailyDate !== todayKey()) return;
    const pending = db.tasks.filter(t => !t.deletedAt && t.status === 'TODO' && t.due);
    const day = todayKey();
    const stats = [
      ['Overdue',pending.filter(t=>t.due<day).length,'late'],
      ['Due today',pending.filter(t=>t.due===day).length,'today'],
      ['Upcoming',pending.filter(t=>t.due>day).length,'next']
    ];
    heading.insertAdjacentHTML('afterend', '<div class="agenda">'+stats.map(([label,n,id])=>
      `<button data-focus="${id}"><strong>${n}</strong> ${label}</button>`).join('')+'</div>');
    document.querySelectorAll('.agenda button').forEach(b => b.onclick = () => {
      filter = b.dataset.focus;
      mode = 'Timeline';
      project = '';
      _navPush(); route = 'planner'; render();
    });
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
      <input name="due" type="date" aria-label="Due date"><button class="btn acc">Add task</button></form>${body}</div>`;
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
      createTask({title:fields.get('title').trim(),due:fields.get('due')||null,projectId:project||null});
      filter='';mode='Board';draw();
    };
    one('#remind').onclick = async ()=>{
      if(localStorage.ultraRemind==='on') localStorage.ultraRemind='off';
      else if(window.Notification && await Notification.requestPermission()==='granted') localStorage.ultraRemind='on';
      else return alert('Enable browser notifications on localhost or HTTPS to get due-date reminders.');
      if(route==='planner') draw();
    };
    function move(id,status) {
      if (!tasks.some(t=>t.id===id && t.status!==status)) return;
      setTaskStatus(id,status); draw();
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
