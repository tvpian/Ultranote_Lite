// Only explicitly enabled sources are queried. The server owns the radar
// field, so posting a stale workspace cannot replace a newer watchlist.
const {randomUUID,createHash}=require('node:crypto');
const {createBriefing}=require('./daily-brief');
const {parseFeed}=require('htmlparser2');
const {downloadFeed,publicPage}=require('./reading-metadata');
const names={arxiv:'arXiv',crossref:'Crossref',github:'GitHub',hf:'Hugging Face',rss:'RSS / Atom',x:'X'};
const tidy=(value,size=200)=>String(value||'').replace(/\s+/g,' ').trim().slice(0,size);
const fingerprint=url=>createHash('sha256').update(url).digest('hex').slice(0,24);
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function validate(input,hasX){
  const {kind}=input;
  const name=tidy(input.name,100);
  if(!['topic','person','lab'].includes(kind)||!name) throw Error('Choose a type and enter a name.');
  if(!Array.isArray(input.sources)) throw Error('Select sources or save an empty selection.');
  const sources=Object.keys(names).filter(k=>input.sources.includes(k));
  const watch={kind,name,sources};
  for(const field of ['github','hf','x']){
    const value=tidy(input[field],80).replace(/^@/,'');
    if(value && !/^[\w.-]+$/.test(value)) throw Error('Use a handle for '+names[field]+', without the full URL.');
    if(value) watch[field]=value;
    if(kind!=='topic' && sources.includes(field) && !value) throw Error('Add the exact '+names[field]+' account name.');
  }
  if(sources.includes('x')&&!hasX) throw Error('Configure X_BEARER_TOKEN on the server first.');
  if(sources.includes('rss')){
    try {watch.rss=publicPage(input.rss).href;} catch {throw Error('Enter a public HTTPS RSS or Atom feed.');}
  }
  for(const key of ['linkedin','website']){
    if(!input[key]?.trim()) continue;
    let url;
    try {url=publicPage(input[key]);} catch {throw Error('Use a public HTTPS address for '+key+'.');}
    if(key==='linkedin' && !/(^|\.)linkedin\.com$/i.test(url.hostname)) throw Error('Enter a LinkedIn profile or company URL.');
    watch[key]=url.href;
  }
  if(kind==='lab' && sources.includes('arxiv')) throw Error('Use Crossref for lab affiliations.');
  return watch;
}

function requestFor(w,source){
  const topic=w.kind==='topic';
  const name=w.name.replace(/["\r\n]/g,'');
  const phrase='"'+name+'"';
  const build=(base,params)=>base+'?'+new URLSearchParams(params);
  switch(source){
    case 'arxiv':return build('https://export.arxiv.org/api/query',{search_query:(topic?'all:':'au:')+phrase,sortBy:'submittedDate',sortOrder:'descending',max_results:8});
    case 'crossref':return build('https://api.crossref.org/works',{
      ['query.'+({topic:'title',person:'author',lab:'affiliation'})[w.kind]]:name,
      filter:'from-pub-date:'+new Date(Date.now()-90*86400000).toISOString().slice(0,10)+',until-pub-date:'+new Date().toISOString().slice(0,10),
      rows:8,select:'title,DOI,author,published,URL'});
    case 'github':return build('https://api.github.com/search/repositories',{q:topic?phrase+' in:name,description':'user:'+w.github,sort:'updated',order:'desc',per_page:8});
    case 'hf':return build('https://huggingface.co/api/models',{[topic?'search':'author']:topic?name:w.hf,sort:'lastModified',direction:-1,limit:8});
    case 'rss':return w.rss;
    case 'x':return build('https://api.x.com/2/tweets/search/recent',{query:(topic?phrase:'from:'+w.x)+' -is:retweet','tweet.fields':'created_at',max_results:10});
  }
}

async function retrieve(w,source){
  const url=requestFor(w,source);
  if(source==='rss') return downloadFeed(url);
  const headers={'User-Agent':'UltraNote-Research-Radar/1.0'};
  if(source==='x') headers.Authorization='Bearer '+process.env.X_BEARER_TOKEN;
  const response=await fetch(url,{headers,redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!response.ok) throw Error('HTTP '+response.status);
  return response.text();
}

function parse(source,text){
  let items;
  if(source==='arxiv'||source==='rss'){
    const feed=parseFeed(text,{xmlMode:true});
    if(!feed || feed.items.some(i=>i.title==='Error' && source==='arxiv')) throw Error('Invalid feed');
    items=feed.items.map(i=>[i.title,(source==='arxiv'?i.id:i.link)||i.link||i.id,i.pubDate,i.description?.replace(/<[^>]*>/g,' ')]);
  } else {
    const data=JSON.parse(text);
    if(source==='crossref') items=data.message.items.map(i=>[i.title?.[0],'https://doi.org/'+i.DOI,
      i.published?.['date-parts']?.[0]?.map(n=>String(n).padStart(2,'0')).join('-'),
      i.author?.slice(0,4).map(a=>a.name||[a.given,a.family].join(' ')).join(', ')]);
    if(source==='github') items=data.items.map(i=>[i.full_name,i.html_url,i.pushed_at,i.description]);
    if(source==='hf') items=data.map(i=>[i.id,'https://huggingface.co/'+i.id,i.lastModified,i.pipeline_tag]);
    if(source==='x'){
      if(data.errors?.length && !data.data) throw Error('X API error');
      items=(data.data||[]).map(i=>[i.text,'https://x.com/i/web/status/'+i.id,i.created_at]);
    }
  }
  const results=[];
  for(const [title,raw,date,description] of items){
    if(!title||!raw) continue;
    let url;
    try {url=new URL(raw);} catch {continue;}
    if(url.protocol==='http:' && url.hostname==='arxiv.org') url.protocol='https:';
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.href.length>2000) continue;
    const canonical=new URL(url);
    canonical.hash='';
    for(const k of [...canonical.searchParams.keys()]) if(/^utm_/i.test(k)) canonical.searchParams.delete(k);
    if(canonical.hostname==='arxiv.org') canonical.pathname=canonical.pathname.replace(/v\d+$/,'');
    const published=new Date(date||NaN);
    results.push({id:fingerprint(canonical.href),url:url.href,title:tidy(title,230),detail:tidy(description,260),
      date:Number.isFinite(+published)?published.toISOString():null});
    if(results.length===8) break;
  }
  return results;
}

function combine(radar,w,source,items){
  const timestamp=new Date().toISOString();
  const all=new Map(radar.items.map(i=>[i.id,i]));
  for(const item of items){
    const old=all.get(item.id);
    const matches=(old?.matches||[]).filter(m=>m.watch!==w.id || m.source!==source);
    matches.push({watch:w.id,source});
    all.set(item.id,{...old,...item,matches,found:old?.found||timestamp});
  }
  radar.items=[...all.values()].sort((a,b)=>b.found.localeCompare(a.found) || (b.date||'').localeCompare(a.date||'')).slice(0,300);
}
function removeMatches(radar,id){
  for(const i of radar.items) i.matches=i.matches.filter(m=>m.watch!==id);
  radar.items=radar.items.filter(i=>i.matches.length);
}
function install(app,read,write,load=retrieve){
  let running=false, nextArxiv=0;
  const briefing=createBriefing(read,write,names);
  function startBrief(manual=false){
    briefing.run(manual).catch(()=>console.warn('Unable to read briefing data'));
  }
  const get=db=>db.radar??={watches:[],items:[],interval:24};
  const hasX=()=>!!process.env.X_BEARER_TOKEN;
  const send=(res,r)=>res.set('Cache-Control','no-store').json({...r,running,briefing:briefing.status(r),hasX:hasX(),names});
  const automatic=w=>!w.paused && w.sources.length;
  async function scan(){
    if(running) return;
    running=true;
    try {
      const watches=get(read()).watches.filter(automatic);
      const outcomes=[];
      for(const w of watches){
        for(const source of w.sources){
          if(source==='arxiv') await sleep(Math.max(0,nextArxiv-Date.now()));
          const current=get(read()).watches.find(v=>v.id===w.id);
          if(!current || current.version!==w.version || current.paused) break;
          const result={w,source};
          try {
            if(source==='x'&&!hasX()) throw Error('Missing X token');
            result.items=parse(source,await load(w,source));
          } catch(err){
            result.error=/^HTTP \d{3}$/.test(err.message)?err.message:'Unavailable';
          }
          if(source==='arxiv') nextArxiv=Date.now()+3100;
          outcomes.push(result);
        }
      }
      // Re-read after network I/O so edits, dismissals and other saves survive.
      const db=read(),r=get(db);
      for(const {w,source,items,error} of outcomes){
        const live=r.watches.find(v=>v.id===w.id && v.version===w.version);
        if(!live || live.paused) continue;
        live.results??={};
        live.results[source]=error||String(items.length);
        if(items) combine(r,live,source,items);
      }
      r.checked=new Date().toISOString();
      if(!write(db)) throw Error('Storage unavailable');
      startBrief();
    } catch {console.warn('Radar refresh failed');}
    finally {running=false;}
  }
  function scheduled(){
    try {
      const r=get(read());
      if(r.interval && r.watches.some(automatic) && (!r.checked || Date.now()-Date.parse(r.checked)>=r.interval*3600000)) scan();
      else if(!running && r.watches.some(automatic)) startBrief();
    } catch {console.warn('Cannot read radar settings');}
  }
  setInterval(scheduled,300000).unref();
  setTimeout(scheduled,15000).unref();
  app.get('/api/radar',(_req,res)=>send(res,get(read())));
  app.post('/api/radar',(req,res)=>{
    const db=read(),r=get(db),body=req.body||{},id=body.id;
    const w=r.watches.find(v=>v.id===id);
    const fail=error=>res.status(400).json({error});
    switch(body.action){
      case 'briefHour':
        if(!Number.isInteger(body.hour)||body.hour< -1||body.hour>23) return fail('Invalid briefing hour.');
        r.briefHour=body.hour;
        break;
      case 'brief':
        if(running) return fail('Wait for Radar to finish checking sources.');
        if(!briefing.status().model) return fail('Configure a local model first.');
        startBrief(true);
        return send(res,r);
      case 'scan':
        if(!r.watches.some(automatic)) return fail('Enable an automatic source first.');
        scan();
        return send(res,r);
      case 'configure':{
        let input;
        try {input=validate(body,hasX());} catch(err){return fail(err.message);}
        if(id && !w) return fail('Watch no longer exists.');
        if(!w && r.watches.length>=40) return fail('You can follow up to 40 entries.');
        if(r.watches.some(v=>v!==w && v.kind===input.kind && v.name.toLowerCase()===input.name.toLowerCase())) return fail('Already following this name. Edit it to add sources.');
        const record={...input,id:w?.id||randomUUID(),version:randomUUID(),paused:!!w?.paused};
        if(w){
          if(w.kind!==input.kind || w.name!==input.name) removeMatches(r,id);
          else {
            for(const item of r.items){
              item.matches=item.matches.filter(m=>m.watch!==id ||
                (input.sources.includes(m.source) && requestFor(input,m.source)===requestFor(w,m.source)));
            }
            r.items=r.items.filter(item=>item.matches.length);
          }
          r.watches[r.watches.indexOf(w)]=record;
        } else r.watches.push(record);
        break;
      }
      case 'remove':
      case 'pause':
        if(!w) return fail('Watch no longer exists.');
        if(body.action==='remove'){r.watches=r.watches.filter(v=>v!==w);removeMatches(r,id);}
        else {w.paused=!w.paused;w.version=randomUUID();}
        break;
      case 'interval':
        if(![0,6,24,168].includes(body.hours)) return fail('Invalid schedule.');
        r.interval=body.hours;
        break;
      case 'dismiss':{
        const item=r.items.find(i=>i.id===id);
        if(!item) return fail('Item no longer exists.');
        item.dismissed=!!body.value;
        break;
      }
      default:return fail('Unknown radar action.');
    }
    if(!write(db)) return res.status(500).json({error:'Could not save changes.'});
    send(res,r);
  });
}
module.exports={install,validate,requestFor,parse,combine};
