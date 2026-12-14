const test=require('node:test');
const assert=require('node:assert/strict');
const {capture,preserveAppends,conflictCopy}=require('../insight-service');
const {routeKey}=require('../insights');
const {workspaceSources,searchSources}=require('../sources');

function fixture(){
  let db={monthly:[{id:'t1',title:'TEDx',month:'2026-12',completions:{'2026-12-15':true}},
    {id:'t2',title:' TEDx ',month:'2027-01'}],
    notebooks:[{id:'lab',title:'Robotics'},{id:'locked',title:'System',system:true}],
    notes:[{id:'p',type:'page',notebookId:'lab',title:'Practice',content:'Original',tags:['keep']},
      {id:'gone',type:'page',notebookId:'lab',deletedAt:'yesterday'},
      {id:'secret',type:'page',notebookId:'locked'},{id:'note',type:'note'}]};
  const read=()=>structuredClone(db);
  let serial=0;
  const save=(input={},write=next=>{db=next;return true;})=>capture({
    kind:'Insight',day:'2026-12-14',taskId:'t1',text:'Try a smaller prototype.',
    requestId:(++serial).toString(16).padStart(32,'0'),...input
  },read,write);
  return {read,save};
}
test('entries become searchable notebook pages without changing the habit or adding tasks',()=>{
  const {read,save}=fixture();
  const initial=read();
  const first=save().body;
  assert.equal(first.book.title,'Commonplace Book');
  assert.equal(first.page.title,'TEDx Lessons');
  assert.match(first.page.content,/^## 2026-12-14 · TEDx · Insight/);
  const second=save({kind:'Quote',text:'Two\nlines',source:'A speaker'}).body;
  assert.equal(second.book.id,first.book.id);
  assert.equal(second.page.title,'Quotes worth remembering');
  assert.ok(second.page.content.endsWith('> Two\n> lines\n\n— A speaker'));
  const third=save({taskId:'',kind:'Quote',text:'From the train'}).body;
  assert.equal(third.page.id,second.page.id);
  assert.match(third.page.content,/## 2026-12-14 · Quote/);
  assert.equal(searchSources(workspaceSources(read()),'prototype')[0].id,'notes:'+first.page.id);
  assert.deepEqual(read().monthly,initial.monthly);
  assert.equal(read().tasks,undefined);
});
test('routes are unique per recurring title and type across months and retain page IDs',()=>{
  const {save}=fixture();
  const {page}=save({pageId:'p'}).body;
  assert.deepEqual(page.tags,['keep']);
  assert.ok(page.content.startsWith('Original\n\n'));
  const {routes}=save({day:'2027-01-01',taskId:'t2',bookId:'lab',title:'Trial log'}).body;
  assert.equal(routes.length,1);
  assert.equal(routes[0].key,routeKey('tedX','Insight'));
  assert.notEqual(routes[0].pageId,page.id);
  assert.equal(save({kind:'Reflection'}).body.routes.length,2);
});
test('a lost reply is safe to retry after another device saves',()=>{
  const {save,read}=fixture();
  const payload={requestId:'a'.repeat(32)};
  save(payload);
  const next=save({text:'Second device'}).body.page;
  const snapshot=read();
  assert.deepEqual(save(payload).body.page,next);
  assert.equal(save({...payload,text:'changed'}).status,409);
  assert.deepEqual(read(),snapshot);
  assert.equal(save({text:'no disk'},()=>false).status,500);
  assert.deepEqual(read(),snapshot);
});
test('invalid data and inaccessible destinations never change the workspace',()=>{
  const {save,read}=fixture();
  const initial=read();
  for(const input of [{taskId:'absent'},{day:'2026-02-30'},{day:'2027-01-02'},
    {kind:'Task'},{text:'   '},{text:'a'.repeat(12001)},{requestId:'bad'},{source:'x\ny'},
    {bookId:'locked'},{pageId:'gone'},{pageId:'secret'},{pageId:'note'}]){
    assert.ok([400,409].includes(save(input).status));
    assert.deepEqual(read(),initial);
  }
});
test('a stale page edit keeps verified appends once and detects conflicting edits',()=>{
  const {save,read}=fixture();
  save({pageId:'p'});
  const {page}=save({pageId:'p',text:'Second device'}).body;
  const {insightReceipts}=read();
  const stale={id:'p',title:'Practice',content:'Edited on laptop'};
  const client={...stale};
  assert.ok(preserveAppends(page,client,insightReceipts));
  assert.ok(preserveAppends(page,client,insightReceipts));
  assert.equal(client.content,page.content.replace('Original',stale.content));
  assert.equal(client.insightRev,2);
  assert.equal(preserveAppends({...page,content:page.content+' edit'},stale,insightReceipts),false);
  assert.equal(preserveAppends(page,stale,[]),false);
  assert.equal(conflictCopy(stale).content,stale.content);
  assert.equal(conflictCopy(stale).id,conflictCopy({...stale}).id);
});
