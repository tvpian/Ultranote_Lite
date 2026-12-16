const test=require('node:test');
const assert=require('node:assert/strict');
const {change}=require('../source-note-service');
const {key}=require('../source-notes');
const {conflictCopy,preserveAppends}=require('../insight-service');
const {records}=require('../ask-research');
const {saveCapture}=require('../phone-capture');

const url='https://www.youtube.com/watch?v=dgs9UzfB6Ao&t=300s';
const short='https://youtu.be/dgs9UzfB6Ao?si=ABC';
const title='Coding agents for motion planning';
function fixture(){
  let db={tasks:[{id:'t',title:url,status:'TODO'}],
    links:[{id:'r',url:short,title,description:'Why I saved this',status:'READING'}],
    notes:[],notebooks:[{id:'lab',title:'Robot learning'},{id:'private',title:'People',system:true}]};
  let writes=0;
  const read=()=>structuredClone(db);
  const write=next=>{db=next;writes++;return true;};
  return {get db(){return db;},get writes(){return writes;},read,write,
    run:(data={},writer=write)=>change({action:'save',url,title,content:'Study the baseline',...data},read,writer)};
}

test('source identity accounts for playback position and paper versions, keeping unrelated links distinct',()=>{
  for(const other of [short,'https://m.youtube.com/shorts/dgs9UzfB6Ao','https://www.youtube.com/embed/dgs9UzfB6Ao?start=13']) assert.equal(key(url),key(other));
  assert.notEqual(key(url),key('https://youtu.be/ASsL_czEuLA'));
  assert.equal(key('https://arxiv.org/abs/2401.12345v2'),key('https://arxiv.org/pdf/2401.12345v2.pdf#page=9'));
  assert.notEqual(key('https://arxiv.org/abs/2401.12345v2'),key('https://arxiv.org/abs/2401.12345v1'));
  assert.equal(key('https://doi.org/10.1000/ABC'),key('https://dx.doi.org/10.1000/abc'));
  assert.equal(key('https://example.com/read.pdf#page=4'),key('https://example.com/read.pdf?utm_medium=share'));
  assert.notEqual(key('https://example.com/?id=1'),key('https://example.com/?id=2'));
  assert.notEqual(key('https://example.com/#/one'),key('https://example.com/#/two'));
  for(const raw of ['file:///secrets','javascript:void(0)','https://u:p@example.com',null,{}]) assert.equal(key(raw),'');
});

test('opening, invalid data, empty drafts and failed saves create no records',()=>{
  const f=fixture(),before=f.read();
  assert.equal(f.run({action:'open'}).body.page,null);
  for(const item of [{content:'  '},{content:[]},{bookId:'private'},{url:'javascript:void(0)'},{action:'delete'}]){
    assert.ok(f.run(item).status>=400);
  }
  assert.equal(f.run({},()=>false).status,500);
  assert.deepEqual(f.db,before);
  assert.equal(f.writes,0);
});

test('one page survives completion, moves, and bookmark deletion and is visible to local Ask',()=>{
  const f=fixture(),before=f.read();
  const {page,book}=f.run().body;
  assert.equal(book.title,'Source notes');
  assert.equal(page.sourceUrl,url);
  assert.deepEqual(f.db.tasks,before.tasks);
  assert.deepEqual(f.db.links,before.links);
  assert.equal(f.run({url:short}).body.page.id,page.id);
  assert.equal(f.writes,1);
  f.db.tasks[0].status='DONE';
  f.db.links[0].deletedAt='yesterday';
  f.db.notes[0].notebookId='lab';
  f.db.notes[0].attachments=[{name:'sketch.png'}];
  const next=f.run({url:short,base:page.updatedAt,pageId:page.id,content:'Reproduce baseline'}).body;
  assert.equal(next.book.id,'lab');
  assert.equal(next.page.attachments[0].name,'sketch.png');
  assert.equal(f.db.notes.length,1);
  assert.match(records(f.db,true).find(r=>r.id==='notes:'+page.id).text,/Reproduce baseline/);
});

test('concurrent edits require reconciliation, retries and large deletions are guarded',()=>{
  const f=fixture();
  const first=f.run({bookId:'lab',content:'a'.repeat(600)}).body.page;
  assert.equal(first.notebookId,'lab');
  assert.equal(f.run({url:short}).status,409);
  const edit={pageId:first.id,base:first.updatedAt,content:'Shorter'};
  assert.equal(f.run(edit).status,422);
  const updated=f.run({...edit,confirmShrink:true}).body.page;
  assert.equal(f.run(edit).body.page.id,first.id);
  const stale=f.run({...edit,content:'Laptop version'});
  assert.equal(stale.status,409);
  assert.equal(stale.body.page.content,'Shorter');
  assert.equal(preserveAppends(updated,first,[]),false);
  assert.equal(conflictCopy(first).sourceUrl,undefined);
  assert.equal(f.writes,2);
  f.db.notes[0].deletedAt='today';
  assert.equal(f.run(edit).status,409);
  assert.notEqual(f.run().body.page.id,first.id);
  assert.equal(f.db.notes.filter(n=>n.sourceUrl).length,1);
});

test('single request phone captures preserve long notes and never create extra source pages',()=>{
  const f=fixture();
  f.run({content:'A'.repeat(150000)});
  const before=f.read().notes[0];
  for(const [i,dest] of ['today','reading'].entries()){
    const response=saveCapture({requestId:String(i).repeat(32),text:url,day:'2026-01-01',dest},f.read,f.write,{auto(){}});
    assert.deepEqual(response.body,{ok:true});
  }
  assert.equal(f.writes,3);
  assert.deepEqual(f.db.notes.filter(n=>n.sourceUrl),[before]);
});
