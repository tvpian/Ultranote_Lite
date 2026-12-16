const test=require('node:test');
const assert=require('node:assert/strict');
const {allowed,publicPage,enrich,install}=require('../reading-metadata');
const fixture='<title>Example</title><meta property="og:title" content="Rivers &amp; Lakes"><meta name="citation_author" content="Ada"><meta name="citation_author" content="Pat"><meta name="description" content="Water study"><meta name="keywords" content="Water, Rivers"><script>hidden()</script>';

test('only public HTTPS pages qualify and fragments stay private',()=>{
  for(const raw of ['http://example.org','https://localhost','https://user:pass@example.org','https://example.org:8080','https://100.102.61.7','https://[::1]']) assert.throws(()=>publicPage(raw));
  for(const ip of ['127.0.0.1','100.102.61.7','10.0.0.1','192.168.0.1','169.254.169.254','0.0.0.0']) assert.equal(allowed(ip),false);
  assert.equal(publicPage('https://example.org/#private').href,'https://example.org/');
});
test('paper metadata, local summary and offline model fallback',async()=>{
  const info=await enrich('https://arxiv.org/pdf/2301.00001.pdf',async url=>{
    assert.equal(url,'https://arxiv.org/abs/2301.00001');return fixture;
  },async page=>{
    assert.equal(page.body,'');
    return {summary:'A survey.',tags:['Earth sciences','Water']};
  });
  assert.equal(info.authors,'Ada, Pat');
  assert.equal(info.title,'Rivers & Lakes');
  assert.equal(info.ai,true);
  assert.deepEqual(info.suggestions.slice(0,2),['earth-sciences','water']);
  const fallback=await enrich('https://example.org',async()=>fixture,async()=>{throw Error();});
  assert.equal(fallback.summary,'Water study');
  assert.equal(fallback.ai,false);
  const doi=await enrich('https://doi.org/10.1000/test',async url=>{
    assert.equal(url,'https://api.crossref.org/works/10.1000/test');
    return JSON.stringify({message:{title:['Water'],author:[{given:'A',family:'B'}]}});
  },async()=>null);
  assert.equal(doi.authors,'A B');
});
test('background completion preserves current edits and discards obsolete results',async()=>{
  const link={id:'one',url:'https://example.org',title:'My title'};
  let refresh;
  const jobs=install({get(){},post(path,fn){refresh=fn;}},()=>({links:[link]}),()=>{},async()=>{
    link.description='My note';
    if(link.metadata) link.url='https://example.net';
    return {title:link.url};
  });
  const run=async()=>{refresh({body:{id:'one'}},{status(){return this;},json(){}});await jobs.idle();};
  await run();
  assert.equal(link.title,'My title');
  assert.equal(link.description,'My note');
  assert.equal(link.metadata.title,'https://example.org');
  await run();
  assert.equal(link.metadata.title,'https://example.org');
});

test('YouTube lookups use the video ID without playlist, timestamp or tracking values',async()=>{
  for(const raw of ['https://youtu.be/dgs9UzfB6Ao?si=private','https://www.youtube.com/watch?v=dgs9UzfB6Ao&t=75s&list=private','https://youtube.com/shorts/dgs9UzfB6Ao']){
    const info=await enrich(raw,async address=>{
      const api=new URL(address);
      assert.equal(api.origin+api.pathname,'https://www.youtube.com/oembed');
      assert.equal(api.searchParams.get('url'),'https://www.youtube.com/watch?v=dgs9UzfB6Ao');
      assert.ok(!address.includes('private'));
      return JSON.stringify({title:'A useful talk',author_name:'Lecturer'});
    });
    assert.equal(info.title,'A useful talk');
    assert.equal(info.authors,'Lecturer');
  }
});

test('title lookup visits only selected, unchanged bookmarks, preserves notes and never invokes the summary worker',async()=>{
  const links=['old','named','changed','deleted','failed','edited'].map(id=>({
    id,url:'https://example.org/'+id,title:id==='named'?'My own caption':'',
    metadata:{summary:'Keep this'},status:'READING',description:'Own note',updatedAt:'before'
  }));
  links[3].deletedAt='today';
  const routes={},calls=[];
  const jobs=install({get(){},post(path,fn){routes[path]=fn;}},()=>({links}),()=>true,
    ()=>{calls.push('unexpected summary');},async url=>{
      calls.push(url);
      if(url.endsWith('failed')) throw Error('Offline');
      if(url.endsWith('edited')) links[5].title='Edited in another window';
      return {title:'Full paper title'};
    });
  const targets=links.map(({id,url})=>({id,url}));
  links[2].url='https://example.org/new';
  const response={status(code){this.code=code;return this;},json(data){this.data=data;}};
  const post=links=>routes['/api/reading/titles']({body:{links}},response);
  post(Array(26).fill(targets[0]));
  assert.equal(response.code,400);
  post(targets);
  assert.equal(response.data.queued,3);
  await jobs.idle();
  assert.deepEqual(calls,[links[0].url,links[4].url,links[5].url]);
  assert.deepEqual(links[0].metadata,{summary:'Keep this',title:'Full paper title'});
  assert.equal(links[4].metadata.titleUnavailable,true);
  assert.equal(links[5].title,'Edited in another window');
  assert.ok(!links[5].metadata.title);
  assert.ok(links.every(l=>l.status==='READING' && l.description==='Own note' && l.updatedAt==='before'));
});
