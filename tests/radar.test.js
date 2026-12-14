const test=require('node:test');
const assert=require('node:assert/strict');
const {validate,requestFor,parse,combine,install}=require('../radar-service');

test('only selected accounts and appropriate watch types are queried',()=>{
  const w=validate({name:'Ada Example',kind:'person',github:'ada',x:'@ada',hf:'ada-lab',sources:['arxiv','github','hf','x']},true);
  const param=(source,key)=>new URL(requestFor(w,source)).searchParams.get(key);
  assert.equal(param('arxiv','search_query'),'au:"Ada Example"');
  assert.equal(param('github','q'),'user:ada');
  assert.equal(param('hf','author'),'ada-lab');
  assert.equal(param('x','query'),'from:ada -is:retweet');
  assert.throws(()=>validate(w,false),/X_BEARER_TOKEN/);
  assert.throws(()=>validate({...w,kind:'lab'},true),/affiliations/);
  assert.throws(()=>validate({...w,linkedin:'https://notlinkedin.com',sources:[]},true),/LinkedIn/);
  assert.throws(()=>validate({...w,sources:['rss'],rss:'https://127.0.0.1/admin'},false),/HTTPS/);
  assert.equal(new URL(requestFor({...w,kind:'lab'},'crossref')).searchParams.get('query.affiliation'),w.name);
  assert.equal(parse('x',JSON.stringify({data:[{id:'123',text:'A post'}]}))[0].url,'https://x.com/i/web/status/123');
  assert.equal(parse('hf',JSON.stringify([{id:'lab/river'}]))[0].url,'https://huggingface.co/lab/river');
});

test('RSS and Atom merge duplicate papers, retain matches and keep dismissed state',()=>{
  const r={items:[]};
  const rss=parse('rss','<rss><channel><item><title>Discovery</title><link>https://arxiv.org/abs/2312.10001?utm_source=foo</link></item><item><title>Bad</title><link>javascript:alert(1)</link></item></channel></rss>');
  assert.equal(rss.length,1);
  combine(r,{id:'lab'},'rss',rss);
  r.items[0].dismissed=true;
  const paper=parse('arxiv','<feed><entry><title>New paper</title><id>http://arxiv.org/abs/2312.10001v2</id></entry></feed>');
  combine(r,{id:'person'},'arxiv',paper);
  combine(r,{id:'person'},'arxiv',paper);
  assert.equal(r.items.length,1);
  assert.equal(r.items[0].matches.length,2);
  assert.equal(r.items[0].dismissed,true);
});

test('a failed source preserves earlier results and new workspace edits',async()=>{
  let stored={notes:[]}, post,fail=false;
  const app={get(){},post(path,fn){post=fn;}};
  let finish;
  const save=db=>{stored=structuredClone(db);finish?.();return true;};
  install(app,()=>structuredClone(stored),save,async()=>{
    stored.notes.push('Concurrent edit');
    if(fail) throw Error('HTTP 429');
    return JSON.stringify([{id:'models/river'}]);
  });
  const res={json(){},set(){return this;}};
  post({body:{action:'configure',name:'water',kind:'topic',sources:['hf']}},res);
  const scan=async()=>{
    const done=new Promise(resolve=>{finish=resolve;});
    post({body:{action:'scan'}},res);
    await done;
  };
  await scan();
  fail=true;
  await scan();
  assert.equal(stored.radar.items.length,1);
  assert.equal(stored.radar.watches[0].results.hf,'HTTP 429');
  assert.equal(stored.notes.length,2);
});
