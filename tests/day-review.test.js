const test=require('node:test');
const assert=require('node:assert/strict');
const plan=require('../day-plan');
const {change,suggest}=require('../day-review-service');
const {saveCapture}=require('../phone-capture');

const day='2026-03-08';
const address='https://arxiv.org/abs/2401.12345';
const task=(id,title,extra={})=>({id,title,status:'TODO',noteId:'old',priority:'medium',createdAt:'2026-02-01',updatedAt:'2026-02-02',...extra});
function fixture(){
  let db={notes:[{id:'old',type:'daily',dateIndex:'2026-02-01'},{id:'today',type:'daily',dateIndex:day},
    {id:'inbox',type:'page',title:'📥 Inbox',content:'# Inbox\n## Captures\n- [ ] Earlier'}],
    monthly:[{title:'Habit'}],links:[],projects:[{id:'p',name:'Robotics'}],tasks:[
      task('a','[Policy]('+address+')',{description:'Check table 2',journal:[{text:'Start'}],subtasks:[{id:'one',title:'Find weights'}]}),
      task('b','https://arxiv.org/pdf/2401.12345.pdf#page=2'),
      task('c','Inspect camera'),task('d','Fix sensor',{noteId:'today'}),task('habit','Habit'),
      task('project','Project',{projectId:'p'}),task('deleted','Deleted',{deletedAt:day})]};
  let writes=0;
  const read=()=>structuredClone(db),write=next=>{db=next;writes++;return true;};
  const get=id=>db.tasks.find(t=>t.id===id);
  const payload=(action,ids,extra={})=>({action,day,items:ids.map(id=>({id,version:get(id).updatedAt})),...extra});
  const run=(...args)=>change(payload(...args),read,write);
  return {read,write,get,payload,run,get db(){return db;},get writes(){return writes;}};
}

test('daily review uses calendar days, skips routines, project and trash, identifies possible duplicates',()=>{
  const f=fixture();
  const rows=plan.enrich(plan.snapshot(f.db,day).rows);
  assert.deepEqual(rows.map(r=>r.t.id),['a','b','c','d']);
  assert.deepEqual(rows.filter(r=>r.duplicate).map(r=>r.t.id),['a','b']);
  assert.equal(rows[0].days,35);
  for(const [days,hint] of [[0,''],[2,''],[3,'Revisit'],[8,'Schedule or park'],[15,'Reconsider'],[30,'Weekly cleanup']])
    assert.deepEqual(plan.age(day,plan.shift(day,-days)),{days,hint});
  assert.equal(plan.shift(day,1),'2026-03-09');
  assert.equal(plan.valid('2026-02-29'),false);
});

test('phone captures are one idempotent write, no enrichment, classifier or extra storage lookup',()=>{
  const f=fixture();
  const payload={dest:'today',requestId:'a'.repeat(32),day,text:address};
  let reads=0;
  const capture=()=>saveCapture(payload,()=>{reads++;return f.read();},f.write,{auto:()=>assert.fail('metadata during capture')});
  assert.equal(capture().body.ok,true);
  assert.equal(reads,1);
  assert.equal(capture().body.ok,true);
  assert.equal(f.writes,1);
  const task=f.db.tasks.at(-1);
  assert.equal(task.captured,true);
  assert.equal(task.due,null);
  assert.equal(task.noteId,'today');
  assert.equal(plan.snapshot(f.db,day).rows.at(-1).t.id,task.id);
});

test('focus preserves the original row and enforces the limit across devices',()=>{
  const f=fixture(),before=f.read();
  assert.equal(f.run('focus',['a','b','c']).body.ok,true);
  assert.equal(f.run('focus',['d']).status,400);
  assert.equal(f.db.tasks.length,before.tasks.length);
  assert.deepEqual(f.get('a').subtasks,before.tasks[0].subtasks);
  assert.equal(f.get('a').originDay,'2026-02-01');
  assert.equal(f.get('a').journal[0].text,'Start');
  assert.equal(f.get('a').noteId,'today');
  assert.equal(f.run('unfocus',['a']).body.ok,true);
  assert.equal(f.run('focus',['d']).body.ok,true);
  assert.equal(plan.snapshot(f.db,plan.shift(day,1)).focus.length,0);
});

test('bulk filing is atomic and keeps existing reading progress, descriptions, Study notes and history',()=>{
  const f=fixture();
  f.db.notes.push({id:'study',type:'note',studyUrl:address,content:'Original study'});
  f.db.links.push({id:'link',url:address,title:'Custom',status:'READING',description:'Why I saved it'});
  const before=f.read();
  assert.equal(f.run('reading',['a','c']).status,400);
  assert.deepEqual(f.db,before);
  const payload=f.payload('reading',['a','b']);
  assert.equal(change(payload,f.read,f.write).body.ok,true);
  assert.equal(change(payload,f.read,f.write).status,409);
  assert.deepEqual(f.db.links,before.links);
  assert.deepEqual(f.db.notes,before.notes);
  assert.equal(f.get('a').description,'Check table 2');
  assert.equal(f.get('a').filed.id,'link');
  assert.equal(f.get('b').status,'FILED');
  assert.ok(!f.get('a').completedAt);
  assert.equal(f.writes,1);
  const fresh=fixture();
  const jobs=[];
  const request=fresh.payload('reading',['a','b']);
  const queue={auto:link=>jobs.push(link.id)};
  change(request,fresh.read,()=>false,queue);
  assert.equal(jobs.length,0);
  change(request,fresh.read,fresh.write,queue);
  assert.deepEqual(jobs,[fresh.db.links[0].id]);
  assert.equal(fresh.db.links.length,1);
  assert.equal(fresh.db.links[0].title,'Policy');
  assert.equal(fresh.db.links[0].description,'Check table 2');
});

test('Research filing keeps the original source, avoids false completions and respects deleted inboxes',()=>{
  const f=fixture();
  f.get('c').description='Line one\nLine two';
  f.run('research',['a','c']);
  const inbox=f.db.notes[2];
  assert.ok(inbox.content.includes(address)&&inbox.content.includes('Line one Line two'));
  assert.equal(inbox.content.match(/- \[ \]/g).length,3);
  assert.equal(f.get('c').filed.id,inbox.id);
  assert.ok(!f.db.tasks.some(t=>t.status==='DONE'));
  inbox.deletedAt=day;
  assert.equal(f.run('research',['b']).status,400);
  assert.equal(f.get('b').status,'TODO');
});

test('plan for today or a future day without copying, and reappear if missed',()=>{
  const f=fixture();
  const tomorrow=plan.shift(day,1);
  f.get('b').due='2026-03-05';
  f.run('today',['b']);
  assert.equal(f.get('b').due,'2026-03-05');
  assert.equal(f.run('schedule',['a'],{due:'2026-02-31'}).status,400);
  f.run('schedule',['a'],{due:tomorrow});
  const find=d=>plan.snapshot(f.db,d).rows.find(r=>r.t.id==='a');
  assert.equal(find(day),undefined);
  assert.equal(find(tomorrow).when,tomorrow);
  assert.equal(find('2026-03-10').origin,'2026-02-01');
  assert.equal(f.get('a').due,tomorrow);
  assert.equal(f.get('a').noteId,'old');
  assert.equal(f.db.tasks.length,7);
});

test('project, drop, backlog and done respect each workflow including anchored recurring tasks',()=>{
  const f=fixture();
  assert.equal(f.run('project',['a'],{projectId:'missing'}).status,400);
  f.run('project',['a'],{projectId:'p'});
  assert.equal(f.get('a').projectId,'p');
  assert.equal(f.get('a').noteId,null);
  assert.equal(f.get('a').status,'TODO');
  assert.equal(f.run('drop',['c']).status,400);
  f.run('drop',['c'],{reason:'Already resolved'});
  assert.equal(f.get('c').journal.at(-1).text,'Already resolved');
  assert.equal(f.get('c').status,'DROPPED');
  f.run('backlog',['d']);
  assert.equal(f.get('d').status,'BACKLOG');
  Object.assign(f.get('b'),{repeat:'monthly',due:'2026-01-31'});
  f.run('done',['b']);
  assert.equal(f.get('b').status,'DONE');
  const next=f.get(f.get('b').nextTaskId);
  assert.equal(next.due,'2026-02-28');
  assert.equal(plan.repeat(next,day).due,'2026-03-31');
  assert.equal(f.run('done',['b']).status,409);
  assert.equal(f.db.tasks.length,8);
});

test('stale or invalid selections and write failure leave all rows untouched',()=>{
  const f=fixture(),payload=f.payload('research',['a','b']);
  f.get('b').updatedAt=day;
  const before=f.read();
  assert.equal(change(payload,f.read,f.write).status,409);
  for(const id of ['deleted','project','habit']) assert.equal(f.run('done',[id]).status,409);
  assert.equal(f.run('done',['a','a']).status,400);
  assert.equal(change(f.payload('reading',['a']),f.read,()=>false).status,500);
  assert.equal(f.writes,0);
  assert.deepEqual(f.db,before);
});

test('local suggestions are advisory, bounded and validated against the supplied tasks and projects',async()=>{
  const f=fixture(),before=f.read(),input=f.payload('suggest',['a','b','c','d']);
  const result=await suggest(input,f.db,{model:'test'},async(_,system,prompt)=>{
    assert.ok(!prompt.includes('Check table 2'));
    return {suggestions:[{task:0,action:'reading'},{task:1,action:'done'},{task:2,action:'reading'},
      {task:3,action:'project',project:0},{task:101,action:'focus'},{task:0,action:'drop'}]};
  });
  assert.deepEqual(result.body.suggestions.map(s=>s.action),['reading','project']);
  assert.equal(result.body.suggestions[1].projectId,'p');
  assert.equal((await suggest(input,f.db,null)).status,503);
  assert.deepEqual(f.db,before);
});

test('missed monthly copies stay out of daily review and bulk carry, including copied notes and checklists',()=>{
  const f=fixture();
  const routine={title:'TEDx',month:'2026-02',description:'Watch a talk',completions:{'2026-02-01':false}};
  f.db.monthly.push(routine,{title:'Workout',subtasks:[{id:'template',title:'Stretch'}]});
  f.db.tasks.push(task('ted',' TEDx ',{description:routine.description}),
    task('workout','Workout',{subtasks:[{id:'copy',title:'Stretch',status:'DONE'}]}));
  const before=f.read();
  for(const date of [day,'2026-03-09','2026-04-01']){
    assert.deepEqual(plan.snapshot(f.db,date).rows.map(r=>r.t.id),['a','b','c','d']);
  }
  for(const action of ['today','focus','schedule','backlog']){
    assert.equal(f.run(action,['a','ted'],{due:'2026-03-10'}).status,409);
  }
  assert.equal(f.writes,0);
  assert.deepEqual(f.db,before);
});

test('same-name personal tasks, phone captures and independent planner repeats stay actionable',()=>{
  const f=fixture();
  for(const [id,extra] of Object.entries({manual:{manualTask:true},edited:{description:'Specific paper'},
    link:{captured:true},planner:{repeat:'weekly'},scheduled:{due:day}})){
    f.db.tasks.push(task(id,'Habit',extra));
  }
  assert.deepEqual(plan.snapshot(f.db,day).rows.map(r=>r.t.id).slice(4),
    ['manual','edited','link','planner','scheduled']);
});
