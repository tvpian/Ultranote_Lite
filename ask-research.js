// Local Ask only. The MCP and optional cloud projections stay unchanged.
const fs=require('node:fs/promises');
const {workspaceSources,searchSources}=require('./sources');
const {kinds}=require('./lab-schema');
const labels=require('./link-labels');
const {pdfPages}=require('./lab-service');
const join=list=>list.filter(Boolean).join('\n').replace(/data:[^\s,]+;base64,[a-z0-9+/=]+/gi,'[attachment]');
const live=rows=>(rows||[]).filter(x=>!x.deletedAt);
const trimURL=s=>String(s||'').replace(/https?:\/\/[^\s]+/gi,raw=>{
  try {const u=new URL(raw);return u.origin+u.pathname;}catch{return '[link]';}
});
function records(db,local){
  const list=workspaceSources(db);
  if(!local) return list;
  const work=live(db.workLog?.entries);
  const byId=new Map(work.map(row=>[row.id,row]));
  for(const row of work){
    const solution=byId.get(row.resolvedBy);
    const status=row.kind==='Blocker'?(solution?'Resolved':'Open'):'';
    list.push({id:'work:'+row.id,title:[row.day,row.time,row.project,status,row.kind].filter(Boolean).join(' · '),
      text:join([row.text,solution&&'Resolution · '+solution.day+' · '+solution.text])});
  }
  const notes=new Map(live(db.notes).map(n=>['notes:'+n.id,n]));
  const titles=new Map();
  for(const s of list){
    const n=notes.get(s.id);
    if(!n) continue;
    titles.set('note:'+n.id,s.title);
    const files=(n.attachments||[]).filter(a=>a.type==='application/pdf');
    if(n.doi||files.length||n.tags?.some(t=>String(t).toLowerCase()==='paper')){
      s.paper=true;
      s.text=join(['Paper',n.author,n.year,n.doi,...files.map(a=>a.name),s.text]);
    }
  }
  const taskTitles=labels.taskTitles(db.tasks);
  for(const l of live(db.links)){
    const m=l.metadata||{};
    // Keep the original source title for citation ranking. Include the
    // recovered task caption in the searchable text as an alias.
    const details=labels.readingDetails(l,taskTitles);
    const caption=trimURL(details.title);
    const title=trimURL(details.preview||caption);
    titles.set('link:'+l.id,title);
    list.push({id:'links:'+l.id,title,text:join(['Reading · '+({READ:'Finished',READING:'Reading'}[l.status]||'Unread'),
      trimURL(labels.cleanTitle(details.item?.host,l.title)),trimURL(l.url),caption!==title&&caption!==l.title&&caption,m.authors,l.description,m.summary&&((m.ai?'AI summary · ':'Excerpt · ')+m.summary),
      ...(l.tags||[]),...(m.suggestions||[])])});
  }
  const lab=live(db.researchLab);
  for(const r of lab) titles.set(r.id,r.title);
  for(const r of lab){
    const kind=kinds[r.kind];
    if(!kind) continue;
    const links=[r.source,...(r.refs||[])].map(id=>titles.get(id)).filter(Boolean);
    list.push({id:'lab:'+r.id,title:r.title,kind:r.kind,paper:r.kind==='paper',text:join([
      'Research Lab · '+kind.label+' · '+r.stage,r.priority,r.due&&'Due '+r.due,
      ...Object.entries(kind.fields).map(([key,label])=>r[key]&&label+' · '+r[key]),
      ...links.map(title=>'Linked · '+title),
      ...(r.log||[]).slice().reverse().map(x=>x.at+' · '+x.text)])});
  }
  return list;
}

// Share extraction work across searches. Only live attachments may be looked up.
// Bound memory and detect replacements even when the file id stays the same.
function createSearch(attachmentPath,extract=pdfPages){
  const cache=new Map(),pending=new Map();
  let size=0;
  async function pages(file){
    const path=attachmentPath(file);
    if(!path) throw Error('Missing PDF');
    const info=await fs.stat(path);
    const key=[file,info.size,info.ctimeMs,info.mtimeMs].join('/');
    if(cache.has(key)) return cache.get(key);
    if(!pending.has(key)) pending.set(key,extract(path).then(result=>{
      const length=result.reduce((n,p)=>n+p.length+1,0);
      cache.set(key,result);
      size+=length;
      while(size>24000000||cache.size>150){
        const [first,old]=cache.entries().next().value;
        size-=old.reduce((n,p)=>n+p.length+1,0);
        cache.delete(first);
      }
      return result;
    }).finally(()=>pending.delete(key)));
    return pending.get(key);
  }
  function pdfSource(n,a,i,text){
    return {id:'pdf:'+encodeURIComponent(n.id)+':'+a.id+':'+(i+1),
      title:'p. '+(i+1)+' · '+(n.title||a.name),text:join([text]),paper:true};
  }
  async function search(db,{query,scope='all',seed=[],local=true},cancelled=()=>false){
    const wanted=new Set(seed);
    const rows=records(db,local).filter(s=>
      (!wanted.size||wanted.has(s.id))&&(scope==='all'||(scope==='papers'?s.paper:s.id.startsWith(scope+':'))));
    const lookup=new Map(rows.map(s=>[s.id,s]));
    const matches=searchSources(rows,query,30).map(m=>({...m,kind:lookup.get(m.id).kind,paper:lookup.get(m.id).paper}));
    let skipped=0;
    if(local&&attachmentPath&&['all','papers'].includes(scope)){
      for(const n of live(db.notes)){
        if(!lookup.has('notes:'+n.id)) continue;
        for(const a of n.attachments||[]){
          if(a.type!=='application/pdf'||!a.id) continue;
          if(cancelled()) return;
          let text;
          try{ text=await pages(a.id); }catch{ skipped++;continue; }
          const hits=searchSources(text.map((p,i)=>pdfSource(n,a,i,p)).filter(s=>s.text),query,3);
          matches.push(...hits);
        }
      }
    }
    // Spread the initial selection across documents before adding more pages.
    const seen=new Set(),top=[],extra=[];
    for(const s of matches.sort((a,b)=>b.score-a.score)){
      const key=s.id.startsWith('pdf:')?s.id.slice(0,s.id.lastIndexOf(':')):s.id;
      (seen.has(key)?extra:top).push(s);
      seen.add(key);
    }
    // Reserve at most one slot per matching collection before filling by rank.
    // Suppress incidental single-word hits on more specific multi-term queries.
    const picks=[],other=[],types=new Set();
    for(const hit of top){
      const type=hit.id.split(':')[0];
      if(!wanted.size&&query&&picks.length<6&&!types.has(type)&&hit.score>=Math.max(1,top[0].score/4)){
        picks.push(hit);types.add(type);
      }else other.push(hit);
    }
    return {matches:[...picks,...other,...extra].slice(0,30),skipped};
  }
  async function verify(read,excerpts,local){
    const extracted=new Map();
    if(local&&attachmentPath) for(const x of excerpts){
      if(typeof x?.id!=='string'||!x.id.startsWith('pdf:')) continue;
      const [,nid,file,page]=x.id.split(':');
      const note=live(read().notes).find(n=>encodeURIComponent(n.id)===nid);
      const a=note?.attachments?.find(a=>a.id===file&&a.type==='application/pdf');
      if(!a||!Number.isSafeInteger(+page)||+page<1) return false;
      try{
        const text=(await pages(file))[page-1];
        if(!text) return false;
        const s=pdfSource(note,a,page-1,text);
        extracted.set(s.id,{note,a,s});
      }catch{return false;}
    }
    const db=read(),available=new Map(records(db,local).map(s=>[s.id,s]));
    for(const {note,a,s} of extracted.values()){
      if(!live(db.notes).some(n=>n.id===note.id&&n.title===note.title&&n.attachments?.some(f=>f.id===a.id&&f.type==='application/pdf'))) return false;
      available.set(s.id,s);
    }
    return excerpts.every(x=>{
      const s=available.get(x?.id);
      return !!s&&x.title===s.title.slice(0,250)&&typeof x.text==='string'&&x.text.length<=3000&&s.text.includes(x.text);
    });
  }
  return {search,verify};
}
module.exports={records,createSearch};
