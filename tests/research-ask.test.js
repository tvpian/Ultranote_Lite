const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {records,createSearch}=require('../ask-research');
const {kinds}=require('../lab-schema');
const Review=require('../review');
const data=()=>({
  settings:{key:'private'},notes:[{id:'paper',doi:'10.1234/study',author:'A. Chen',year:'2026',title:'Novel methods',
    annotations:[{page:2,text:'Key annotation'}],attachments:[{id:'file',name:'Methods.pdf',type:'application/pdf'}]}],
  researchLab:Object.entries(kinds).map(([kind,spec],i)=>({id:'r'+i,kind,title:'Study '+i,stage:spec.stages[0],refs:i?['r0']:[],
    source:i?null:'note:paper',log:[{at:'2026-02-04',text:'Repeat sample'}],...Object.fromEntries(Object.keys(spec.fields).map(k=>[k,'example-'+k]))})),
  links:[{id:'link',title:'Paper',url:'https://example.org/study?secret=private#token',metadata:{authors:'A Chen',summary:'Estuary study',ai:true},
    description:'Compare to sample',tags:['reading-tag']},{id:'hidden',title:'private',deletedAt:'yesterday'}]
});
test('Local Ask indexes every Lab kind and field, connected titles, logs, citations and Reading',async()=>{
  const db=data(),index=createSearch();
  const all=records(db,true);
  assert.doesNotMatch(JSON.stringify(all),/private/);
  assert.match(all.find(s=>s.id==='links:link').text,/AI summary · Estuary study/);
  for(const row of db.researchLab){
    const s=all.find(s=>s.id==='lab:'+row.id);
    assert.ok(s.text.includes('Repeat sample'));
    for(const k of Object.keys(kinds[row.kind].fields)) assert.ok(s.text.includes('example-'+k));
    assert.ok(s.text.includes(row.kind==='paper'?'Novel methods':'Study 0'));
  }
  for(const [scope,query,id] of [['links','reading-tag','links:link'],['lab','protocol','lab:r3'],['papers','Chen','notes:paper']]){
    const {matches}=await index.search(db,{scope,query});
    assert.equal(matches[0].id,id);
    assert.equal(await index.verify(()=>db,matches,true),true);
    assert.equal(await index.verify(()=>db,matches,false),false);
  }
  const {matches}=await index.search(db,{query:'protocol'});
  db.researchLab[3].deletedAt='today';
  assert.equal(await index.verify(()=>db,matches,true),false);
  assert.doesNotMatch(JSON.stringify(records(db,false)),/example-|Estuary|Methods.pdf/);
});
test('PDF page excerpts must still resolve to live notes and files. Cloud never extracts them',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'ask-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const file=path.join(dir,'file');
  await fs.writeFile(file,'first\nRemote evidence');
  let reads=0;
  const index=createSearch(id=>{assert.equal(id,'file');return file;},async p=>{reads++;return (await fs.readFile(p,'utf8')).split('\n');});
  const db=data();
  assert.equal((await index.search(db,{query:'Remote',local:false})).matches.length,0);
  assert.equal(reads,0);
  const {matches}=await index.search(db,{query:'Remote'});
  assert.equal(matches[0].id,'pdf:paper:file:2');
  assert.equal(await index.verify(()=>db,matches,true),true);
  assert.equal(reads,1);
  assert.equal(await index.verify(()=>db,matches,false),false);
  assert.equal(await index.verify(()=>db,[{...matches[0],id:'pdf:paper:other:1'}],true),false);
  await fs.writeFile(file,'New version');
  assert.equal(await index.verify(()=>db,matches,true),false);
  db.notes[0].deletedAt='today';
  assert.equal(await index.verify(()=>db,matches,true),false);
});
test('Review periods count civil dates, separate habits, skip deleted entries and handle month boundaries',()=>{
  const tasks=['2026-02-22','2026-02-23','2026-02-28'].map(k=>({completedAt:new Date(k+'T23:59:59').toISOString(),status:'DONE'}));
  tasks.push({...tasks[0],deletedAt:'today'});
  const stats=Review.measure('2026-03-01',7,tasks,[{completions:{'2026-03-01':true,'2026-02-27':false}}],
    [{createdAt:'2026-03-01'},{createdAt:'2026-02-22'},{createdAt:'2026-03-01',deletedAt:'today'}]);
  assert.equal(stats.finished.length,2);
  assert.equal(stats.checks.length,1);
  assert.equal(stats.created.length,1);
  assert.equal(stats.prior,1);
  assert.equal(stats.streak,2);
});

test('Reading search finds a recovered task name and keeps the original publication title for citations',async()=>{
  const url='https://example.org/papers/1245';
  const db={tasks:[{id:'t',title:'[Visuomotor calibration]('+url+')'}],
    links:[{id:'l',url,title:url,metadata:{title:'Research publication'}}]};
  const result=await createSearch().search(db,{query:'visuomotor',scope:'links'});
  assert.equal(result.matches[0].id,'links:l');
  assert.equal(result.matches[0].title,'Research publication');
  assert.match(result.matches[0].text,/Visuomotor calibration/);
});
