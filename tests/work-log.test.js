const test=require('node:test');
const assert=require('node:assert/strict');
const {change,createSummarizer}=require('../work-log-service');
const {period}=require('../work-log');

const day='2027-01-01';
const entry={action:'add',id:'1'.repeat(32),day,time:'09:01',kind:'Result',projectId:'twin',text:'Calibration error is 2 mm.'};
const config=()=>({model:'fixture',provider:'LM Studio',port:1234});
const answer=n=>({progress:[{text:'Calibration improved.',sources:[n]}],blockers:[],next:[]});
function workspace(){
  let data={notes:[{journal:'PRIVATE',mood:'PRIVATE',content:'PRIVATE'}],settings:{scratch:'PRIVATE'},
    projects:[{id:'twin',name:'Digital Twin',description:'PRIVATE'},{id:'other',name:'PRIVATE'}]};
  const read=()=>structuredClone(data);
  const write=db=>{data=db;return true;};
  const save=patch=>change({...entry,...patch},read,write);
  const summary=(generate,model=config)=>createSummarizer(read,write,{model,generate});
  return {read,write,save,summary};
}

test('calendar weeks run Monday through Sunday across years and daylight saving',()=>{
  assert.deepEqual(period(day,'weekly'),{scope:'weekly',start:'2026-12-28',end:'2027-01-03'});
  assert.equal(period('2026-03-08','weekly').start,'2026-03-02');
  assert.equal(period('2026-03-09','weekly').end,'2026-03-15');
  assert.deepEqual(period(day,'daily'),{scope:'daily',start:day,end:day});
});

test('work entries validate dates and projects, deduplicate retries and reject stale edits',()=>{
  const {read,save}=workspace();
  for(const bad of [{day:'2026-02-29'},{time:'25:40'},{kind:'Note'},{text:' '},{text:'x'.repeat(1501)},{projectId:'missing'}])
    assert.ok(save(bad).status>=400);
  assert.equal(read().workLog,undefined);
  assert.equal(save().status,200);
  assert.equal(save().status,200);
  assert.equal(read().workLog.entries.length,1);
  assert.equal(save({text:'different'}).status,409);
  assert.equal(save({action:'edit',version:1,text:'Updated'}).status,200);
  assert.equal(save({action:'delete',version:1}).status,409);
  assert.equal(read().workLog.entries[0].text,'Updated');
  assert.equal(save({action:'delete',version:2}).status,200);
  assert.equal(save().status,409);
  assert.equal(read().workLog.entries[0].text,'');
});

test('only selected work fields go to the local model, edits clear only affected reports',async()=>{
  const {save,read,summary}=workspace();
  save();
  save({day:'2026-12-28',id:'2'.repeat(32),text:'Monday test'});
  save({day:'2026-12-27',id:'3'.repeat(32),text:'PRIVATE'});
  save({day:'2027-01-04',id:'4'.repeat(32),text:'PRIVATE'});
  save({id:'5'.repeat(32),text:'PRIVATE'});
  save({action:'delete',id:'5'.repeat(32),version:1});
  const run=summary(async(model,system,prompt)=>{
    assert.equal(model.port,1234);
    assert.ok(!prompt.includes('PRIVATE'));
    const {entries,scope}=JSON.parse(prompt);
    assert.equal(entries.length,scope==='weekly'?2:1);
    assert.equal(entries[0].project,'Digital Twin');
    assert.deepEqual(Object.keys(entries[0]),['source','day','time','project','kind','text']);
    return answer(entries.length);
  });
  for(const scope of ['daily','weekly','daily']) assert.equal((await run({day,scope})).status,200);
  assert.equal(read().workLog.reports.length,2);
  assert.deepEqual(read().workLog.reports[0].items[0].ids,[entry.id]);
  save({day:'2026-12-28',id:'2'.repeat(32),action:'edit',version:1,text:'Changed'});
  assert.deepEqual(read().workLog.reports.map(r=>r.scope),['daily']);
  save({action:'delete',version:1});
  assert.deepEqual(read().workLog.reports,[]);
  assert.equal(read().notes[0].journal,'PRIVATE');
});

test('offline, empty and invalid results do not replace a good summary or call a cloud provider',async()=>{
  const {save,read,summary}=workspace();
  const input={day,scope:'daily'};
  const unused=()=>assert.fail('unexpected inference');
  assert.equal((await summary(unused)(input)).status,400);
  save();
  assert.equal((await summary(unused,()=>null)(input)).status,503);
  assert.equal((await summary(async()=>answer(1))(input)).status,200);
  const before=read();
  assert.equal((await summary(async()=>{throw Error('offline');})(input)).status,503);
  assert.equal((await summary(async()=>answer(99))(input)).status,502);
  assert.equal((await summary(async()=>({}))(input)).status,502);
  assert.deepEqual(read(),before);
});

test('busy weeks are batched without skipping entries and slow responses preserve concurrent edits',async()=>{
  const {save,read,write,summary}=workspace();
  for(let i=0;i<12;i++) save({id:i.toString(16).padStart(32,'0'),text:'x'.repeat(1200)});
  const seen=[];
  const input={day,scope:'weekly'};
  const run=summary(async(config,system,prompt)=>{
    const {entries}=JSON.parse(prompt);
    if(entries[0].section){
      return {progress:[{text:'Consolidated results',sources:entries.map(e=>e.source)}]};
    }
    seen.push(...entries.map(e=>e.source));
    const latest=read();
    latest.notes[0].journal='New personal note';
    write(latest);
    return answer(entries[0].source);
  });
  assert.equal((await run(input)).status,200);
  assert.deepEqual(seen,Array.from({length:12},(_,i)=>i+1));
  assert.equal(read().workLog.reports[0].items.length,1);
  assert.ok(read().workLog.reports[0].items[0].ids.length>1);
  assert.equal(read().notes[0].journal,'New personal note');
  let changed=false;
  const late=summary(async(config,system,prompt)=>{
    if(!changed){ save(); changed=true; }
    return answer(JSON.parse(prompt).entries[0].source);
  });
  assert.equal((await late(input)).status,409);
  assert.equal(read().workLog.reports.length,0);
});

test('a solution is a normal result, linked across days, with consistent summaries and local-only search',async()=>{
  const {save,read,summary}=workspace();
  const {createSearch}=require('../ask-research');
  const resultId='b'.repeat(32);
  const solution={day:'2027-01-02',time:'11:40',text:'Resynced the NTP clock.'};
  save({kind:'Blocker',text:'Camera clock drift'});
  const run=summary(async()=>answer(1));
  await run({day,scope:'daily'});
  await run({day,scope:'weekly'});
  const resolve={action:'resolve',version:1,resultId,solution};
  assert.equal(save(resolve).status,200);
  assert.equal(save(resolve).status,409);
  const log=read().workLog;
  assert.equal(log.entries.length,2);
  assert.equal(log.entries[0].resolvedBy,resultId);
  assert.equal(log.entries[1].kind,'Result');
  assert.equal(log.entries[1].projectId,'twin');
  assert.equal(log.reports.length,0);
  let prompt;
  await summary(async(model,system,text)=>{prompt=text;return answer(1);})({day,scope:'daily'});
  assert.match(prompt,/Resolved/);
  assert.doesNotMatch(prompt,/NTP/);
  const index=createSearch(),query='Camera drift';
  const {matches}=await index.search(read(),{local:true,scope:'work',query});
  assert.equal(matches.length,1);
  assert.match(matches[0].text,/Resynced/);
  assert.doesNotMatch(matches[0].text,/PRIVATE/);
  assert.ok(await index.verify(read,matches,true));
  assert.equal(await index.verify(read,matches,false),false);
  assert.equal((await index.search(read(),{local:false,query,scope:'work'})).matches.length,0);
  assert.equal(save({action:'reopen',version:2}).status,200);
  assert.equal(read().workLog.entries[0].resolvedBy,undefined);
  assert.equal(read().workLog.entries[1].text,solution.text);
  assert.equal(await index.verify(read,matches,true),false);
  assert.equal(save({action:'resolve',version:3,resultId,resultVersion:1}).status,200);
  assert.equal(save({action:'delete',id:resultId,version:1,day:solution.day}).status,200);
  assert.equal(read().workLog.entries[0].resolvedBy,undefined);
  assert.equal(read().workLog.entries[0].version,5);
});

test('blocker links reject missing, stale, unrelated and backdated entries',()=>{
  const {save,read}=workspace();
  save({kind:'Blocker'});
  const resultId='2'.repeat(32);
  const link={action:'resolve',resultId,resultVersion:1,version:1};
  assert.equal(save(link).status,409);
  save({id:resultId,projectId:'other'});
  assert.equal(save(link).status,409);
  save({id:resultId,action:'edit',version:1});
  assert.equal(save(link).status,409);
  assert.equal(save({...link,resultVersion:2}).status,200);
  assert.equal(save({id:resultId,action:'edit',version:2,projectId:'other'}).status,409);
  assert.equal(save({...link,resultId:'3'.repeat(32),id:resultId,version:2}).status,400);
  assert.equal(save({action:'reopen',version:2}).status,200);
  const saved=read();
  assert.equal(save({...link,version:3,resultId:'3'.repeat(32),solution:{day:'2026-12-12',time:'15:15',text:'Old'}}).status,400);
  assert.deepEqual(read(),saved);
});
