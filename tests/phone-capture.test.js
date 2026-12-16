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
