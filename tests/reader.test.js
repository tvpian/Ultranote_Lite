const test=require('node:test');
const assert=require('node:assert/strict');
const {change}=require('../reader-service');
const source=require('../source-note-service');
const {saveCapture}=require('../phone-capture');
const {appendEntry,preserveAppends}=require('../insight-service');
const {key,index}=require('../source-notes');

const web='https://example.org/vision';
const paper='https://arxiv.org/abs/2401.12345';
const pdf='https://arxiv.org/pdf/2401.12345.pdf#page=3';
const version='2026-03-01';
const main={id:'paper',type:'page',notebookId:'lab',title:'Vision',tags:['paper'],updatedAt:version,
  content:'- **Link:** '+paper+'\n\nMy hypothesis',attachments:[{id:'file1',type:'application/pdf'}]};
const study={id:'study',type:'note',title:'Web',tags:['study'],studyUrl:web,content:'A web quote',updatedAt:version,
  attachments:[{id:'file2',type:'application/pdf'}],annotations:[{file:'file2',page:2,text:'prior annotation'}]};
function fixture(...notes){
  let db={notes:structuredClone(notes),notebooks:[{id:'lab',title:'🔬 Research'}]};
  const read=()=>structuredClone(db);
  const write=next=>{db=next;return true;};
  let i=0;
  return {get db(){return db;},
    run:(action,data={},writer=write)=>change({id:main.id,action,...data},read,writer,()=>null),
    open:url=>source.change({action:'open',url},read,write).body.page,
    clip:data=>saveCapture({requestId:String(++i).padStart(32,'0'),day:version,...data},read,write)};
}

test('a paper template, linked project and clipboard selection share one page',()=>{
  const f=fixture(main);
  assert.equal(f.open(pdf).id,main.id);
  assert.equal(f.run('link',{url:web}).body.note.id,main.id);
  assert.equal(f.open(web+'?utm_source=test#intro').id,main.id);
  assert.equal(f.clip({dest:'note',clip:{url:web,title:'Project',note:'New insight'}}).body.study,'appended');
  assert.equal(f.clip({dest:'study',studyId:main.id,text:'From the desktop'}).body.studyId,main.id);
  assert.match(f.open(pdf).content,/My hypothesis[\s\S]+New insight[\s\S]+From the desktop/);
  assert.equal(f.db.notes.length,1);
  assert.equal(f.run('unlink',{url:web}).body.ok,true);
  assert.equal(f.open(web),null);
  assert.equal(f.open(pdf).id,main.id);
});

test('no accidental merge on open or link, combine once and keep both originals accessible',()=>{
  const f=fixture(main,study);
  const before=structuredClone(f.db);
  assert.equal(f.run('open').body.note.id,main.id);
  assert.equal(f.run('link',{url:web}).status,409);
  assert.equal(f.run('combine',{other:study.id,version:'old'}).status,409);
  assert.deepEqual(f.db,before);
  for(let i=0;i<2;i++) assert.equal(f.run('combine',{other:study.id,version}).body.ok,true);
  assert.equal(f.run('open',{id:study.id}).body.note.id,main.id);
  assert.equal(f.open(web).id,main.id);
  f.clip({dest:'study',studyId:study.id,text:'Copy session'});
  f.clip({dest:'note',clip:{url:web,title:'Web',note:'Right click'}});
  const [n,original]=f.db.notes;
  assert.equal(n.content.split(study.content).length,2);
  assert.match(n.content,/Copy session[\s\S]*Right click/);
  assert.equal(n.attachments.length,2);
  assert.deepEqual(n.annotations,study.annotations);
  assert.equal(original.content,study.content);
  assert.deepEqual(original.attachments,study.attachments);
  n.deletedAt=version;
  assert.equal(f.open(web).id,study.id);
});

test('highlight and resume are tied to the attached PDF and survive retries',()=>{
  const f=fixture(main);
  const mark={file:'file1',page:4,text:'Evidence\ncontinued',token:'mark-2345',rects:[[.1,.2,.3,.05]]};
  assert.equal(f.run('mark',{...mark,file:'unknown'}).status,400);
  assert.equal(f.run('mark',{...mark,rects:[[1,1,0,0]]}).status,400);
  for(let i=0;i<2;i++) assert.equal(f.run('mark',mark).body.ok,true);
  const n=f.db.notes[0];
  assert.equal(n.annotations.length,1);
  assert.match(n.content,/> Evidence\n> continued\n\n\[p\. 4\]\(\/api\/attachments\/file1#page=4\)/);
  const pos={file:'file1',page:4,top:.6};
  assert.equal(f.run('position',{...pos,page:0}).status,400);
  assert.equal(f.run('position',pos).body.ok,true);
  assert.deepEqual(f.db.notes[0].reader.position,pos);
  assert.equal(f.db.notes[0].updatedAt,n.updatedAt);
});

test('reader saves preserve captures but prompt on competing changes and large deletions',()=>{
  const f=fixture(main);
  f.clip({dest:'study',studyId:main.id,text:'Concurrent'});
  const save={before:main.content,content:'My draft'};
  const n=f.run('save',save).body.note;
  assert.match(n.content,/My draft[\s\S]*Concurrent/);
  assert.equal(f.run('save',{...save,content:'Different'}).status,409);
  assert.equal(f.run('save',{before:n.content,content:''}).status,422);
  assert.equal(f.run('save',{before:n.content,content:'Revised'},()=>false).status,500);
  assert.equal(f.db.notes[0].content,n.content);
});

test('unrelated mentions, trash, unsafe URLs and unknown files cannot claim a source',()=>{
  const other={...study,id:'misc',studyUrl:null,content:'See '+web};
  const f=fixture(main,other,{...study,deletedAt:version});
  assert.equal(index(f.db.notes).has(key(web)),false);
  for(const url of ['javascript:alert(1)','file:///path','https://me:pass@example.org',' '])
    assert.equal(f.run('link',{url}).status,400);
  assert.equal(f.run('attach',{file:'../x',name:'x.pdf'}).status,400);
  assert.equal(f.run('open',{id:'study'}).status,404);
});

test('interleaved browser and notebook receipts rebase in revision order',()=>{
  const remote={...main},draft={...main,content:'Edited'};
  const older=appendEntry(remote,'Quote',version);
  const newer=appendEntry(remote,'Web highlight',version);
  assert.equal(preserveAppends(remote,draft,[newer,{},older]),true);
  assert.equal(draft.content,'Edited\n\nQuote\n\nWeb highlight');
});

test('two legacy notes keep their old entry points until an explicit combination',()=>{
  const f=fixture({...main,sourceUrl:web,tags:['study']},study);
  assert.equal(f.open(web).id,main.id);
  f.clip({dest:'note',clip:{url:web,title:'Web',note:'Before'}});
  assert.equal(f.db.notes[0].content,main.content);
  const other=f.db.notes[1];
  assert.ok(other.content.endsWith('Before'));
  assert.equal(f.run('combine',{other:study.id,version:other.updatedAt}).body.ok,true);
  f.clip({dest:'note',clip:{url:web,title:'Web',note:'After'}});
  assert.ok(f.open(web).content.endsWith('After'));
  assert.deepEqual(f.db.notes[1].content,other.content);
});
