const test=require('node:test');
const assert=require('node:assert/strict');
const {saveCapture}=require('../phone-capture');

function fixture(initial){
  let db=initial,writes=0;
  const jobs=[];
  return {
    get db(){return db;},get writes(){return writes;},jobs,
    save(payload,fail=false){
      const read=()=>structuredClone(db);
      const write=next=>{
        if(fail) return false;
        db=next;
        writes++;
        return true;
      };
      return saveCapture({requestId:'a'.repeat(32),...payload},read,write,{auto:link=>jobs.push(link.id)});
    }
  };
}

test('a small capture acknowledges only the saved item and queues previews once after commit',()=>{
  const f=fixture({researchLab:[{title:'private'}],notes:[{content:'x'.repeat(2000000)}]});
  const payload={dest:'reading',text:'Read later\nhttps://arxiv.org/pdf/2401.12345.pdf'};
  assert.equal(f.save(payload,true).status,500);
  assert.equal(f.jobs.length,0);
  assert.deepEqual(f.save(payload).body,{ok:true});
  const link=f.db.links[0];
  assert.equal(link.title,'Read later');
  link.status='READ';
  assert.deepEqual(f.save(payload).body,{ok:true});
  assert.deepEqual(f.save({dest:'reading',text:'2401.12345',requestId:'b'.repeat(32)}).body,{ok:true,duplicate:true});
  assert.equal(f.db.links[0].status,'READ');
  assert.deepEqual(f.jobs,[link.id]);
  assert.equal(f.writes,1);
  assert.equal(f.db.researchLab[0].title,'private');
});

test('Today uses the supplied local date and template, supports silent splitting and keeps retries atomic',()=>{
  const f=fixture({settings:{dailyTemplate:'My day'}});
  const input={dest:'today',day:'2026-01-01',text:'Read\nhttps://example.org'};
  assert.ok(f.save(input).body.ok);
  assert.ok(f.save(input).body.ok);
  assert.equal(f.db.tasks.length,1);
  assert.equal(f.db.tasks[0].title,input.text);
  assert.equal(f.db.notes[0].dateIndex,input.day);
  assert.equal(f.db.notes[0].content,'My day');
  assert.equal(f.save({...input,text:'Different'}).status,409);
  f.save({...input,requestId:'b'.repeat(32),split:true});
  assert.equal(f.db.notes.length,1);
  assert.equal(f.db.tasks.length,3);
  assert.ok(f.db.tasks.every(t=>t.noteId===f.db.notes[0].id && t.status==='TODO'));
  assert.equal(f.writes,2);
});

test('two shares append to the latest inbox and never re-create a removed inbox',()=>{
  const f=fixture(null);
  const input={dest:'research',text:'A $&\nB'};
  f.save(input);
  f.save({...input,requestId:'b'.repeat(32),text:'C'});
  f.save(input);
  assert.match(f.db.notes[0].content,/## Captures\n- .* C\n- .* A \$&\n- .* B\n$/);
  assert.equal(f.writes,2);
  f.db.notes[0].deletedAt='2026-01-01';
  assert.equal(f.save({...input,requestId:'c'.repeat(32)}).status,409);
  assert.equal(f.db.notes.length,1);
});

test('invalid captures produce no writes',()=>{
  const f=fixture({});
  for(const input of [
    {dest:'other',text:'hi'}, {dest:'note',text:'  '}, {dest:'note',text:'hi',requestId:'123'},
    {dest:'reading',text:'https://example.org/a https://example.org/b'},
    {dest:'today',text:'task',day:'2026-02-31'}
  ]) assert.equal(f.save(input).status,400);
  assert.equal(f.writes,0);
});

const clip={url:'https://example.org/source?x=1&v=2#part',title:'Policy [video]\nexample',note:'Quote\nwith https://example.org/other'};

test('web clips keep the selected text separate from a clickable Today task, and retry once',()=>{
  const f=fixture({});
  const payload={dest:'today',day:'2026-01-01',clip};
  f.save(payload);
  f.save(payload);
  assert.equal(f.db.tasks.length,1);
  assert.equal(f.db.tasks[0].description,clip.note);
  assert.equal(f.db.tasks[0].noteId,f.db.notes[0].id);
  const html=require('../link-labels').html(f.db.tasks[0].title);
  assert.match(html,/Policy .*video.* example/);
  assert.match(html,/source\?x=1&amp;v=2#part/);
  assert.equal(f.save({...payload,clip:{...clip,note:'Changed'}}).status,409);
});

test('multi-line web clips stay together and duplicate saves preserve prior reading progress',()=>{
  const f=fixture({});
  f.save({dest:'research',clip});
  assert.equal(f.db.notes[0].content.match(/- \[ \]/g).length,1);
  assert.ok(f.db.notes[0].content.includes('Quote with https://example.org/other'));
  f.save({dest:'reading',clip,requestId:'b'.repeat(32)});
  const link=f.db.links[0];
  assert.equal(link.title,'Policy [video] example');
  assert.equal(link.url,clip.url);
  link.status='READING';
  const duplicate=f.save({dest:'reading',clip:{...clip,note:'New'},requestId:'c'.repeat(32)});
  assert.equal(duplicate.body.duplicate,true);
  assert.equal(f.db.links[0].description,clip.note);
  assert.equal(f.db.links[0].status,'READING');
  assert.equal(f.jobs.length,1);
});

test('invalid source URLs, oversized clips and split attempts do not write',()=>{
  const f=fixture({});
  for(const url of ['javascript:void(0)','https://user:secret@example.org/','https://example.org\nbad','file:///test']){
    assert.equal(f.save({dest:'note',clip:{...clip,url}}).status,400);
  }
  assert.equal(f.save({dest:'research',split:true,clip}).status,400);
  assert.equal(f.save({dest:'note',clip:{...clip,note:'a'.repeat(100001)}}).status,400);
  assert.equal(f.writes,0);
});

test('old Chrome captures discard YouTube tab counts without changing annotations or addresses',()=>{
  const f=fixture({});
  const url='https://www.youtube.com/watch?v=ASsL_czEuLA&t=210s';
  const clip={url,title:'(556) How AI Inference Works - YouTube',note:'(556) is part of this quote'};
  f.save({dest:'today',day:'2026-01-01',clip});
  assert.equal(f.db.tasks[0].title,'[How AI Inference Works]('+url+')');
  assert.equal(f.db.tasks[0].description,clip.note);
  f.save({dest:'reading',clip,requestId:'b'.repeat(32)});
  assert.equal(f.db.links[0].title,'How AI Inference Works');
  assert.equal(f.db.links[0].url,url);
  assert.equal(f.db.links[0].description,clip.note);
});

function studyWriter(f){
  let seq=0;
  return (url,note,title='Paper')=>f.save({dest:'note',requestId:(++seq).toString(16).padStart(32,'0'),clip:{url,note,title}}).body.study;
}

test('Study note collects highlights in order, keeping edits and making retries safe',()=>{
  const f=fixture({});
  const save=studyWriter(f);
  assert.equal(save(clip.url,'First'),'created');
  const original=f.db.notes[0];
  original.title='My edited title';
  original.content+='\nMy own words';
  original.pinned=true;
  original.tags.push('robotics');
  original.attachments.push({id:'img'});
  const payload={dest:'note',clip,requestId:'b'.repeat(32)};
  assert.equal(f.save(payload,true).status,500);
  assert.equal(f.writes,1);
  assert.equal(f.save(payload).body.study,'appended');
  assert.equal(f.save(payload).body.study,'appended');
  assert.equal(save(clip.url,''),'existing');
  assert.equal(f.writes,2);
  assert.equal(f.db.notes.length,1);
  const current=f.db.notes[0];
  assert.equal(current.content,original.content+'\n\n---\n\n'+clip.note);
  for(const field of ['id','createdAt','title','tags','pinned','attachments']) assert.deepEqual(current[field],original[field]);
  assert.equal(f.db.activity.at(-1).type,'note:update');
  assert.equal(f.db.links,undefined);
  assert.equal(f.db.tasks,undefined);
  assert.deepEqual(f.jobs,[]);
});

test('recognizes the same paper, PDF, section and video but keeps distinct sources separate',()=>{
  const f=fixture({});
  const save=studyWriter(f);
  for(const [start,other,different] of [
    ['https://arxiv.org/abs/2401.12345v1','https://arxiv.org/pdf/2401.12345v1.pdf#page=4','https://arxiv.org/html/2401.12345v2'],
    ['https://example.org/paper.pdf#page=1','https://example.org/paper.pdf#page=3','https://example.org/other.pdf'],
    ['https://example.org/article?doc=one#intro','https://example.org/article?doc=one&utm_source=test#results','https://example.org/article?doc=two'],
    ['https://youtu.be/dgs9UzfB6Ao?t=30','https://www.youtube.com/watch?v=dgs9UzfB6Ao&t=110s','https://www.youtube.com/watch?v=ASsL_czEuLA'],
    ['https://example.org/app#/paper/1','https://example.org/app#/paper/1','https://example.org/app#/paper/2']
  ]){
    assert.equal(save(start,'One'),'created');
    assert.equal(save(other,'Two','New tab title'),'appended');
    const body=f.db.notes.at(-1).content;
    assert.ok(body.includes(start)&&body.includes(other)&&body.includes('One')&&body.endsWith('Two'));
    assert.equal(save(different,'Three'),'created');
  }
  assert.equal(save('https://arxiv.org/html/2401.12345v1#S1','HTML'),'appended');
  assert.equal(f.db.notes.length,10);
});

test('continues the newest recognizable legacy Study note without changing older copies or Reading pages',()=>{
  const legacy={type:'note',tags:['study'],content:'[Paper]('+clip.url+')\n\nOriginal',title:'Original',updatedAt:'2026-04-01'};
  const notes=[{...legacy,id:'old',updatedAt:'2026-01-01'},{...legacy,id:'current'},
    {...legacy,id:'trash',deletedAt:'2026-05-01'}, {...legacy,id:'plain',tags:[]},
    {...legacy,id:'reading',type:'page',sourceUrl:clip.url},
    {...legacy,id:'copy',title:'Original (Copy)',updatedAt:'2026-05-01'}];
  const f=fixture({notes});
  const save=studyWriter(f);
  assert.equal(save(clip.url,'Next'),'appended');
  assert.equal(f.db.notes[1].studyUrl,clip.url);
  assert.ok(f.db.notes[1].content.endsWith('Next'));
  assert.deepEqual(f.db.notes.filter(n=>n.id!=='current'),notes.filter(n=>n.id!=='current'));
  f.db.notes[1].content='Rewritten';
  assert.equal(save(clip.url,'Later'),'appended');
  assert.match(f.db.notes[1].content,/^Rewritten[\s\S]*Later$/);
});

test('trash stays deleted and plain clipboard captures without a source stay independent',()=>{
  const f=fixture({});
  const save=studyWriter(f);
  save(clip.url,'Old');
  f.db.notes[0].deletedAt='2026-01-01';
  assert.equal(save(clip.url,'New'),'created');
  assert.ok(f.db.notes[0].content.endsWith('Old'));
  for(const id of ['e','f']) f.save({requestId:id.repeat(32),dest:'note',text:'First line\n'+clip.url});
  assert.equal(f.db.notes.length,4);
  assert.ok(f.db.notes.slice(2).every(n=>!n.studyUrl&&n.content==='First line\n'+clip.url));
});

test('daily clipboard highlights append by local date and keep their identity after renaming',()=>{
  const f=fixture({});
  const input={dest:'study',day:'2026-12-16',text:'First highlight\nMore text'};
  assert.equal(f.save(input).body.study,'created');
  const old=f.db.notes[0];
  assert.equal(old.title,'Study highlights · 2026-12-16');
  assert.deepEqual(old.tags,['study']);
  old.title='My highlights';
  const second={...input,text:'Second highlight',requestId:'b'.repeat(32)};
  assert.equal(f.save(second).body.study,'appended');
  assert.equal(f.save(second).body.study,'appended');
  assert.equal(f.db.notes.length,1);
  assert.equal(f.db.notes[0].title,'My highlights');
  assert.equal(f.db.notes[0].content,input.text+'\n\n---\n\n'+second.text);
  assert.equal(f.save({...second,studyId:old.id}).status,409);
  assert.equal(f.save({...input,day:'2026-12-17',requestId:'c'.repeat(32)}).body.study,'created');
  assert.equal(f.db.notes.length,2);
  assert.equal(f.jobs.length,0);
});

test('explicit desktop targets are limited to live Study notes and leave source grouping intact',()=>{
  const f=fixture({notes:[{id:'other',type:'note',tags:[]},{id:'gone',type:'note',tags:['study'],deletedAt:'yesterday'}]});
  const input={dest:'study',day:'2026-12-16',text:'From PDF reader'};
  for(const studyId of ['other','gone','missing']) assert.equal(f.save({...input,studyId}).status,409);
  for(const fields of [{studyId:''},{day:'2026-02-31'},{split:true},{clip}])
    assert.equal(f.save({...input,...fields}).status,400);
  assert.equal(f.writes,0);
  f.save({dest:'note',clip});
  const target=f.db.notes.at(-1);
  f.save({...input,studyId:target.id,requestId:'b'.repeat(32)});
  f.save({dest:'note',clip:{...clip,note:'From the web again'},requestId:'c'.repeat(32)});
  assert.equal(f.db.notes.length,3);
  assert.equal(f.db.notes.at(-1).studyUrl,clip.url);
  assert.equal(f.db.notes.at(-1).content,target.content+'\n\n---\n\nFrom PDF reader\n\n---\n\nFrom the web again');
});

test('named clipboard destinations are created once and return their ID on retry',()=>{
  const f=fixture({});
  const input={dest:'study',day:'2026-12-16',studyTitle:'  Paper notes  ',text:'First'};
  for(const studyTitle of ['  ','name\nnotes','n'.repeat(201)]){
    assert.equal(f.save({...input,studyTitle}).status,400);
  }
  assert.equal(f.save({...input,studyId:'also-existing'}).status,400);
  const result=f.save(input).body;
  assert.equal(result.studyId,f.db.notes[0].id);
  assert.equal(f.db.notes[0].title,'Paper notes');
  assert.deepEqual(f.save(input).body,result);
  assert.equal(f.save({...input,studyTitle:'Changed'}).status,409);
  assert.equal(f.writes,1);
});
