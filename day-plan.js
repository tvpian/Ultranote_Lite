// Shared civil-day rules. A scheduled item keeps its source note. Planner
// edits to the due date also change which day shows that item.
const DayPlan=(()=>{
  const labels=typeof document==='undefined'?require('./link-labels'):LinkLabels;
  const iso=d=>d.toISOString().slice(0,10);
  const date=s=>new Date(s+'T12:00:00Z');
  const valid=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(+date(s))&&iso(date(s))===s;
  function shift(day,n){
    const d=date(day);
    d.setUTCDate(d.getUTCDate()+n);
    return iso(d);
  }
  function repeat(task,day){
    if(!['daily','weekly','monthly'].includes(task.repeat)||task.nextTaskId) return;
    const start=task.due||day,d=date(start);
    const repeatDay=task.repeatDay||d.getUTCDate();
    if(task.repeat==='monthly'){
      d.setUTCMonth(d.getUTCMonth()+2,0);
      d.setUTCDate(Math.min(repeatDay,d.getUTCDate()));
    }else d.setUTCDate(d.getUTCDate()+(task.repeat==='weekly'?7:1));
    return {due:iso(d),repeatDay};
  }
  function age(day,origin){
    const days=valid(origin)?Math.max(0,Math.round((date(day)-date(origin))/86400000)):0;
    const hint=days>=30?'Weekly cleanup':days>=15?'Reconsider':days>=8?'Schedule or park':days>=3?'Revisit':'';
    return {days,hint};
  }
  // Older releases copied Monthly rows into daily notes, sometimes including
  // the template description and checklist. Generated subtask IDs can differ.
  const normalize=s=>String(s||'').trim().replace(/\s+/g,' ').toLowerCase();
  const signature=t=>JSON.stringify([normalize(t.title),String(t.description||'').trim(),
    (Array.isArray(t.subtasks)?t.subtasks:[]).map(s=>s?.title)]);
  function routineIndex(monthly,month){
    const keys=new Set();
    for(const m of monthly||[]){
      if(m.deletedAt||!m.title||(month&&m.month!==month)) continue;
      keys.add(signature({title:m.title}));
      keys.add(signature(m));
    }
    return keys;
  }
  function routineCopy(t,keys){
    if(!t||t.status!=='TODO'||t.projectId||t.captured||t.originDay||t.manualTask||
      t.due||t.repeat||t.dayScheduled||(t.priority&&t.priority!=='medium')) return false;
    return keys.has(signature(t));
  }
  function snapshot(db,day){
    const dates=new Map(db.notes.filter(n=>n.type==='daily'&&!n.deletedAt).map(n=>[n.id,n.dateIndex]));
    const routines=routineIndex(db.monthly);
    const rows=[],focus=[];
    for(const t of db.tasks){
      if(t.deletedAt||t.projectId||!dates.has(t.noteId)||!['TODO','DONE'].includes(t.status)) continue;
      if(routineCopy(t,routines)) continue;
      const from=dates.get(t.noteId);
      const when=t.dayScheduled&&t.due||from;
      if(t.focusDay===day&&when===day) focus.push(t);
      if(t.status!=='TODO'||when>day) continue;
      const origin=t.originDay||from;
      rows.push({t,origin,when,...age(day,origin)});
    }
    return {rows,focus};
  }
  function enrich(rows){
    const seen=new Map();
    for(const row of rows){
      row.link=labels.readingCapture(row.t.title);
      const key=row.link?'url:'+row.link.key:'title:'+row.t.title.trim().toLowerCase().replace(/\s+/g,' ');
      const previous=seen.get(key);
      if(previous) previous.duplicate=row.duplicate=true;
      seen.set(key,row);
    }
    return rows;
  }
  return {valid,shift,age,repeat,routineIndex,routineCopy,snapshot,enrich};
})();
if(typeof module!=='undefined') module.exports=DayPlan;
