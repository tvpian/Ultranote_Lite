const test=require('node:test');
const assert=require('node:assert/strict');
const {createBriefing,format,select,dayKey}=require('../daily-brief');
const {generateJSON,localModel}=require('../local-model');
const names={arxiv:'arXiv'};
const now=new Date(2026,10,1,8);
const config={provider:'LM Studio',model:'local',port:1234};
const answer={picks:[{source:1,why:'Relevant evidence',question:'What data was used?'}]};
function fixture(){
  const watches=['topic','person','lab'].map(kind=>({id:kind,kind,name:kind+' watch',sources:['arxiv'],website:'private'}));
  const items=watches.map(w=>({id:w.id,title:w.kind,url:'https://example.org/'+w.kind,
    found:new Date(+now-60000).toISOString(),matches:[{watch:w.id,source:'arxiv'}]}));
  return {watches,items};
}
test('brief selection covers interests, people and labs and excludes private fields, old, dismissed and paused results',()=>{
  const r=fixture();
  const first=r.items[0];
  r.items.unshift(...Array.from({length:13},(_,i)=>({...first,id:String(i)})));
  let batch=select(r,now,names);
  assert.equal(batch.sources.length,10);
  assert.ok(batch.prompt.includes('lab watch') && batch.prompt.includes('person watch'));
  assert.ok(!batch.prompt.includes('private') && !batch.prompt.includes('https:'));
  r.watches[0].paused=true;
  r.items.at(-2).dismissed=true;
  r.items.push({...first,matches:r.items.at(-1).matches,found:'2020-01-01'});
  batch=select(r,now,names);
  assert.deepEqual(batch.sources.map(s=>s.id),['lab']);
});
test('citations must resolve to actual input records and reference the displayed picks',()=>{
  const {items}=fixture(),p=answer.picks[0];
  const result=format({picks:[{...p,source:8},{...p,source:3,url:'bad'},p,p],
    connection:{sources:[1,3],insight:'Compare.'}},items);
  assert.deepEqual(result.picks.map(p=>p.item.url),[items[2].url,items[0].url]);
  assert.deepEqual(result.connection.refs,[2,1]);
  assert.throws(()=>format({picks:[{...p,source:42}]},items),SyntaxError);
});
test('daily timer, manual mode, regeneration and failures preserve prior editions',async()=>{
  let db={radar:fixture()},time=new Date(2026,10,1,6),calls=0,fail=false;
  const service=createBriefing(()=>structuredClone(db),d=>{db=d;return true;},names,{
    model:()=>config,clock:()=>time,generate:async()=>{
      calls++;
      db.notes=['concurrent'];
      if(fail) throw Error('offline');
      return answer;
    }
  });
  await service.run();
  assert.equal(calls,0);
  time=now;
  await Promise.all([service.run(),service.run()]);
  await service.run();
  assert.equal(calls,1);
  assert.equal(db.radar.briefs[0].day,dayKey(now));
  assert.deepEqual(db.notes,['concurrent']);
  await service.run(true);
  assert.equal(calls,2);
  assert.equal(db.radar.briefs.length,1);
  fail=true;
  const prior=structuredClone(db.radar.briefs);
  await service.run(true);
  assert.match(service.status().error,/unavailable/);
  assert.deepEqual(db.radar.briefs,prior);
  time=new Date(2026,10,2,9);
  fail=false;
  await service.run();
  assert.equal(calls,3);
  db.radar.items[0].found=time.toISOString();
  db.radar.briefHour=-1;
  await service.run();
  assert.equal(calls,3);
  await service.run(true);
  assert.equal(db.radar.briefs.length,2);
  assert.equal(db.radar.briefs[0].total,1);
});
test('no model or dismissed during inference never produces a stale brief',async()=>{
  let db={radar:fixture()},active=false,calls=0;
  const service=createBriefing(()=>structuredClone(db),()=>assert.fail(),names,{model:()=>active?config:null,
    clock:()=>now,generate:async()=>{calls++;db.radar.items[0].dismissed=true;return answer;}});
  await service.run();
  assert.equal(calls,0);
  active=true;
  await service.run();
  assert.match(service.status().error,/changed/);
});
test('all supported local model adapters stay on loopback and do not use cloud credentials',async t=>{
  assert.equal(localModel({OPENAI_API_KEY:'secret'}),null);
  for(const [name,port] of [['OLLAMA_MODEL',11434],['LM_STUDIO_MODEL',1234],['LLAMA_CPP_MODEL',8080]]){
    const original=global.fetch;
    try {
      global.fetch=async(url,opts)=>{
        assert.equal(new URL(url).origin,'http://127.0.0.1:'+port);
        assert.equal(opts.redirect,'error');
        assert.ok(!opts.headers.Authorization);
        const content=JSON.stringify(answer);
        return Response.json(port===11434?{response:content}:{choices:[{message:{content}}]});
      };
      assert.deepEqual(await generateJSON(localModel({[name]:'local'}),'brief','data'),answer);
    }finally{global.fetch=original;}
  }
});
