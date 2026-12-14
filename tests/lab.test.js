const test=require('node:test');
const assert=require('node:assert/strict');
const {change,catalog,validateResult,install}=require('../lab-service');
const {clean,finished,kinds}=require('../lab-schema');
const study={kind:'experiment',stage:'Planned',title:'Seasonal alignment'};
const papers=()=>({notes:[
  {id:'1',title:'First',tags:['Paper'],annotations:[{page:2,text:'Quote'}]},
  {id:'2',title:'Second',doi:'10.1234/xyz'},
  {id:'3',deletedAt:'yesterday',tags:['paper']},{id:'4',title:'Other'}
],links:[{id:'5',url:'https://example.org',metadata:{title:'Paper',authors:'Chen',summary:'A summary'}}]});

test('Import only live research sources and reuse active records',()=>{
  const db=papers();
  assert.deepEqual(catalog(db).map(x=>x.key),['note:1','note:2','link:5']);
  const body={action:'import',keys:['note:1','link:5','note:1','note:3']};
  const ids=change(db,body);
  assert.deepEqual(change(db,body),ids);
  assert.equal(db.researchLab.length,2);
  assert.equal(db.researchLab[1].citation,'Chen');
  assert.throws(()=>change(db,{action:'import',keys:['note:4']}));
});

test('Concurrent edits, linked evidence, run history and reversible archive',()=>{
  const db=papers();
  const [paper]=change(db,{action:'import',keys:['note:1']});
  const [id]=change(db,{action:'save',record:{...study,refs:[paper,paper,'absent']}});
  const update={action:'save',id,revision:1,entry:'Pilot A',record:{...study,stage:'Running',refs:[id,paper]}};
  change(db,update);
  assert.throws(()=>change(db,update),/another device/);
  assert.deepEqual(db.researchLab[1].refs,[paper]);
  assert.deepEqual(db.researchLab[1].log.map(x=>x.text),['Created · Planned','Planned → Running','Pilot A']);
  change(db,{action:'archive',id,revision:2});
  assert.ok(db.researchLab[1].deletedAt);
  assert.throws(()=>change(db,{...update,revision:3}),/Reopen/);
  change(db,{action:'restore',id,revision:3});
  assert.equal(db.researchLab[1].deletedAt,null);
  assert.equal(db.researchLab[1].revision,4);
});

test('Validate stages, dates, lengths and server-owned fields',()=>{
  for(const [kind,s] of Object.entries(kinds)){
    const row=clean({title:' Test ',kind,stage:s.stages[0],revision:999,source:'bogus'});
    assert.equal(row.title,'Test');
    assert.equal(row.source,undefined);
    assert.equal(row.revision,undefined);
    assert.equal(finished(row),false);
    assert.equal(finished({...row,stage:s.stages.at(-1)}),true);
  }
  for(const bad of [{kind:'__proto__'},{title:''},{stage:'bad'},{due:'2025-02-29'},{results:'x'.repeat(20001)}])
    assert.throws(()=>clean({...study,...bad}));
});

test('Only accept quotes from supplied text and real comparison sources',()=>{
  const fact={field:'dataset',quote:'40 river basins',value:'40 sites'};
  assert.deepEqual(validateResult('extract',{facts:[fact,{...fact,quote:'40 invented sites'},{...fact,field:'title'}]},'We evaluated 40\nriver basins.'),{facts:[fact]});
  const input={records:[{},{}]};
  const result={title:'Gap',comparison:'Data',rationale:'Why',next:'Check',sources:[1,1,2,3]};
  assert.deepEqual(validateResult('compare',result,input).sources,[1,2]);
  assert.throws(()=>validateResult('compare',{...result,sources:[2,2,3]},input),SyntaxError);
  assert.throws(()=>validateResult('compare',{...result,comparison:'See [3]'},input),SyntaxError);
  assert.throws(()=>validateResult('coach',{...result,sources:[]},input),SyntaxError);
});

test('Read only the imported source and reject unrelated files before resolving paths',async()=>{
  const db=papers(),routes={};
  const [id,link]=change(db,{action:'import',keys:['note:1','link:5']});
  install({get(){},post:(path,f)=>routes[path]=f},()=>db,()=>true,()=>assert.fail('Unexpected file lookup'));
  const res={set(){return this},status(n){this.code=n;return this},json(data){this.body=data}};
  const text=body=>routes['/api/lab/text']({body},res);
  await text({id});
  assert.deepEqual(res.body.pages,['p. 2 · Quote']);
  await text({id:link});
  assert.deepEqual(res.body.pages,['A summary']);
  await text({id,file:'other_file'});
  assert.equal(res.code,422);
  db.notes[0].deletedAt='today';
  await text({id});
  assert.equal(res.code,422);
});
