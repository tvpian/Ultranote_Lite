const test=require('node:test');
const assert=require('node:assert/strict');
const links=require('../link-labels');

test('summaries keep query strings and fragments only in the destination',()=>{
  const url='https://www.example.org/articles/a-better-way.html?utm_source=private&k=1#read';
  assert.equal(links.plain(url),'A better way · example.org');
  assert.ok(links.html(url).includes('href="'+url.replace('&','&amp;')+'"'));
  assert.equal(links.plain('Read [paper]('+url+').'),'Read paper · example.org.');
  assert.equal(links.plain('Two (https://en.wikipedia.org/wiki/Java_(language)), https://arxiv.org/pdf/2301.00001.pdf.'),
    'Two (Java (language) · en.wikipedia.org), arXiv 2301.00001 · arxiv.org.');
  assert.equal(links.plain('https://github.com/user/repo/issues/23?q=a'),'user / repo #23 · github.com');
  assert.equal(links.plain('https://youtu.be/ABC123?list=unrelated'),'Video · ABC123 · youtu.be');
});
test('escaped text, named bookmarks and restricted protocols',()=>{
  assert.equal(links.html('<b>Fish & chips</b>'),'&lt;b&gt;Fish &amp; chips&lt;/b&gt;');
  assert.equal(links.bookmark({url:'javascript:alert(1)',title:'no'}),'no');
  assert.ok(links.bookmark({url:'example.org',title:'My list'}).includes('My list'));
  assert.ok(!links.html('https://example.org/%3Cimg%3E').includes('<img>'));
  assert.ok(!links.html('https://login:secret@example.org').includes('<a '));
  assert.equal(links.plain('https://example.com/'),'example.com');
});

test('reading list resolves paper IDs and matches alternate URLs without merging versions',()=>{
  const item=links.readingItem;
  const paper=item('arXiv:2301.00001v2');
  assert.equal(paper.href,'https://arxiv.org/abs/2301.00001v2');
  assert.equal(paper.key,item('https://arxiv.org/pdf/2301.00001v2.pdf').key);
  assert.notEqual(paper.key,item('2301.00001').key);
  assert.equal(item('doi: 10.1000/ABC').key,item('https://doi.org/10.1000/abc').key);
  assert.equal(item('https://example.org/File.PDF?view=1').kind,'PDF');
  assert.notEqual(item('example.org/File').key,item('example.org/file').key);
  assert.equal(item('javascript:alert(1)'),null);
  assert.equal(item('not a link'),null);
});

test('task bookmarks keep full named and shared titles while compact captions remain escaped',()=>{
  const url='https://youtu.be/dgs9UzfB6Ao?t=220&list=demo';
  const title='Policy transfer in simulation, with a very long title that ends with "robot training"';
  for(const text of [title+' — '+url,title+'\n'+url,'['+title+']('+url+')']){
    const item=links.readingCapture(text);
    assert.equal(item.title,title);
    assert.equal(item.href,url);
    assert.match(links.html(text),/data-reading-title="[^"]+&quot;robot training&quot;"/);
  }
  assert.equal(links.readingCapture('Compare '+url+' and https://example.org'),null);
  assert.match(links.html('[one](https://a.example) [two](https://b.example)'),/data-reading-title="one".*data-reading-title="two"/s);
});

test('older bookmarks can use matching task names without rewriting saved fields or losing a manual name',()=>{
  const url='https://arxiv.org/pdf/2301.00001.pdf';
  const title='Estimating short horizon task efficiency for imitation learning on a new platform';
  const tasks=links.taskTitles([
    {title:'Earlier https://arxiv.org/abs/2301.00001',updatedAt:'2026-01-01'},
    {title:'['+title+']('+url+')',updatedAt:'2026-02-12'},
    {title:'Ignore '+url,deletedAt:'today'},
    {title:'Another version https://arxiv.org/abs/2301.00001v2'}
  ]);
  for(const label of [url,'','arxiv.org','arXiv 2301.00001',title.slice(0,59).trimEnd()+'…']){
    const row=Object.freeze({url,title:label,metadata:{title:'Public caption'}});
    const result=links.readingDetails(row,tasks);
    assert.equal(result.title,title);
    assert.equal(result.needsTitle,false);
    assert.ok(links.bookmark(row,result).includes(title));
  }
  assert.equal(links.readingDetails({url,title:'My own title'},tasks).title,'My own title');
  assert.equal(links.readingDetails({url,title:url,metadata:{title:'From source'}}).title,'From source');
  assert.ok(links.readingDetails({url,title:url}).needsTitle);
});
