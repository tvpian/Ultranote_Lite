// A small, read-only projection shared by the question panel and MCP.
// Attachments, private settings, deleted records and credentials are excluded.
function workspaceSources(db) {
  const result=[];
  for (const kind of ['notes','tasks','projects']) {
    for (const item of db[kind]||[]) {
      if (item.deletedAt) continue;
      const text=[item.status, item.due && 'Due '+item.due, item.content, item.description,
        ...(item.tags||[]), ...(item.annotations||[]).map(a=>'Page '+a.page+' '+a.text),
        ...(item.subtasks||[]).map(t=>t.title+' '+t.status)].filter(Boolean).join('\n')
        .replace(/data:[^\s,]+;base64,[a-z0-9+/=]+/gi,'[attachment]');
      result.push({id:kind+':'+item.id,title:item.title||item.name||'Untitled',text});
    }
  }
  return result;
}
function searchSources(sources,query,limit=12) {
  const words=[...new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[])].slice(0,24);
  const stop=new Set('a is of do what did i to my on the are in about for how when can you and'.split(' '));
  const terms=words.filter(w=>!stop.has(w));
  if (!terms.length) terms.push(...words);
  const matches=[];
  for(const item of sources) {
    const title=item.title.toLowerCase(), body=item.text.toLowerCase();
    let score=0, first=-1;
    for(const term of terms) {
      if (title.includes(term)) score+=3;
      const at=body.indexOf(term);
      if (at!==-1) {score++; if(first<0) first=at;}
    }
    if (score || !terms.length) {
      const start=Math.max(0,first-600);
      matches.push({id:item.id,title:item.title.slice(0,250),text:item.text.slice(start,start+3000),score});
    }
  }
  return matches.sort((a,b)=>b.score-a.score).slice(0,limit);
}
if(typeof module!=='undefined') module.exports={workspaceSources,searchSources};
