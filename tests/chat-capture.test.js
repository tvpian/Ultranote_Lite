const test=require('node:test');
const assert=require('node:assert/strict');
const {records}=require('../workspace-records');
const {tools}=require('../workspace-catalog');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const schema=tools.get('save_chat').schema;
test('save_chat is create-only, retries once and preserves the existing version guard',()=>{
  let db={notes:[],notebooks:[{id:'book',name:'Research'}],activity:[]};
  const deps={read:()=>structuredClone(db),write:next=>{db=next;return true;}};
  const call=input=>records('save_chat',schema.parse(input),deps);
  const input={requestId:'a'.repeat(32),title:'Policy',text:'**Evidence**',destination:'study',provider:'Gemini'};
  const result=call(input);
  assert.equal(result.id,call(input).id);
  assert.equal(db.notes.length,1);
  assert(db.notes[0].tags.includes('study'));
  assert(db.notes[0].tags.includes('gemini'));
  assert.throws(()=>call({...input,text:'changed'}),/fresh request/);
  assert.throws(()=>call({...input,id:'overwrite'}));
  assert.throws(()=>call({...input,requestId:'f'.repeat(32),source:'https://untrusted.example/'}));
  const get=()=>records('record_get',{collection:'notes',id:result.id},deps);
  const {version}=get();
  const change={id:result.id,version,changes:{content:'Updated'}};
  records('notes_update',change,deps);
  assert.throws(()=>records('notes_update',change,deps),/changed/);
  assert.equal(get().record.content,'Updated');
  for(const [index,destination] of ['note','idea','task','project','page','paper','person'].entries()){
    const receipt=call({...input,destination,requestId:String(index).repeat(32),
      ...(destination==='page'?{notebookId:'book'}:{})});
    assert(receipt.ok&&receipt.id);
  }
  assert.equal(db.tasks.length,1);
  assert.equal(db.projects.length,1);
});
test('sidebar is packaged alongside the popup, with no injected content scripts',()=>{
  const folder=path.join(__dirname,'..','chrome-extension-agent-capture');
  const manifest=require(path.join(folder,'manifest.json'));
  assert.equal(manifest.action.default_popup,'popup.html');
  assert.equal(manifest.side_panel.default_path,'panel.html');
  assert(manifest.permissions.includes('sidePanel'));
  assert(!manifest.content_scripts);
  const html=readFileSync(path.join(folder,'panel.html'),'utf8');
  const js=readFileSync(path.join(folder,'panel.js'),'utf8');
  for(const [,id] of js.matchAll(/\$\('([\w-]+)'\)/g)) assert(html.includes('id="'+id+'"'),id);
  assert(!js.includes('/api/db'));
  assert(!js.includes('innerHTML'));
});