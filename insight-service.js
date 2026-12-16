// A capture appends to the latest server copy in one synchronous transaction.
// Destination preferences and retry receipts belong to the server, independent
// of the monthly completion checkboxes and workspace settings merge.
const {randomUUID,createHash}=require('node:crypto');
const {suggestion,routeKey}=require('./insights');
const hash=value=>createHash('sha256').update(value).digest('hex');
const personal=b=>b&&!b.deletedAt&&!b.system&&b.name!=='People'&&b.title;
const clean=value=>typeof value==='string'?value.trim():'';
const same=(a,b)=>clean(a).toLowerCase()===clean(b).toLowerCase();

function capture(input,read,write){
  const {requestId,day,kind,taskId='',pageId='',bookId=''}=input||{};
  const text=clean(input?.text),source=clean(input?.source),title=clean(input?.title);
  const fail=(error,status=400)=>({status,body:{error}});
  if(typeof requestId!=='string'||!/^[a-f0-9]{32}$/.test(requestId)||
     !['Insight','Quote','Reflection'].includes(kind)||!text||text.length>12000||
     source.length>500||title.length>160||[source,title].some(v=>/[\r\n]/.test(v))||
     ![day,taskId,pageId,bookId].every(v=>typeof v==='string'&&v.length<=200)||
     !/^\d{4}-\d\d-\d\d$/.test(day)||!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day)
    return fail('Check the date, entry and destination.');
  const db=read();
  if(!db) return fail('Open your workspace and try again.',409);
  const receipts=db.insightReceipts||[];
  const signature=hash(JSON.stringify([day,taskId,kind,text,source,bookId,pageId,title]));
  const prior=receipts.find(r=>r.requestId===requestId);
  const books=db.notebooks??=[],notes=db.notes??=[];
  const answer=(book,page)=>({body:{book,page,routes:db.insightRoutes||[],ok:true}});
  if(prior){
    if(prior.signature!==signature) return fail('This capture has already been saved. Close and start another.',409);
    const page=notes.find(n=>n.id===prior.id&&!n.deletedAt);
    const book=page&&books.find(b=>b.id===page.notebookId&&personal(b));
    return book?answer(book,page):fail('Already saved. Its destination is no longer available.',409);
  }
  const task=taskId&&(db.monthly||[]).find(t=>!t.deletedAt&&t.id===taskId&&t.month===day.slice(0,7));
  if(taskId&&!task) return fail('This recurring task changed. Sync and try again.',409);
  const name=clean(task?.title).replace(/\s+/g,' ');
  const key=routeKey(name,kind);
  const now=new Date().toISOString();
  const stamp=()=>({id:randomUUID(),createdAt:now,updatedAt:now});
  let book,page;
  if(pageId){
    page=notes.find(n=>n.id===pageId&&!n.deletedAt&&n.type==='page');
    book=page&&books.find(b=>b.id===page.notebookId&&personal(b));
    if(!book) return fail('This page is unavailable. Choose another destination.',409);
  }else{
    book=books.find(b=>personal(b)&&(bookId?b.id===bookId:same(b.title,'Commonplace Book')));
    if(!book&&bookId) return fail('This notebook is unavailable. Choose another destination.',409);
    if(!book){
      book={...stamp(),title:'Commonplace Book',description:'Lessons, quotes and reflections'};
      books.push(book);
    }
    const pageTitle=title||suggestion(name,kind);
    const pages=notes.filter(n=>n.notebookId===book.id&&n.type==='page'&&!n.deletedAt);
    page=pages.find(n=>same(n.title,pageTitle));
    if(!page){
      page={...stamp(),title:pageTitle,type:'page',notebookId:book.id,content:'',parentPageId:null,
        pinned:false,attachments:[],tags:['commonplace'],links:[],dateIndex:null,projectId:null,
        sortOrder:pages.reduce((max,p)=>Math.max(max,Number(p.sortOrder)||0),-1)+1};
      notes.push(page);
    }
  }
  const body=kind==='Quote'?text.split(/\r?\n/).map(line=>'> '+line).join('\n'):text;
  const entry=['## '+[day,name,kind].filter(Boolean).join(' · '),body,source?'— '+source:''].filter(Boolean).join('\n\n');
  const receipt=appendEntry(page,entry,now);
  db.insightRoutes=[...(db.insightRoutes||[]).filter(r=>r.key!==key),{key,pageId:page.id}];
  db.insightReceipts=[...receipts.slice(-255),{requestId,signature,...receipt}];
  if(!write(db)) return fail('Save failed. Your entry is still here. Try again.',500);
  return answer(book,page);
}

// Both notebook insights and browser highlights can arrive during an edit.
function appendEntry(page,entry,now){
  const from=page.content?.length||0;
  page.content=(page.content||'')+(from?'\n\n':'')+entry;
  page.updatedAt=new Date(Math.max(Date.parse(now),(Date.parse(page.updatedAt)||0)+1)).toISOString();
  page.insightRev=(page.insightRev||0)+1;
  return {id:page.id,revision:page.insightRev,from,digest:hash(page.content)};
}

// A page editor on another device may still have the pre-capture text.
// Reapply only the unseen, verified suffix. Never guess after other edits.
function preserveAppends(server,client,receipts){
  if(!server.insightRev||server.insightRev===(client.insightRev||0)) return true;
  const missing=(receipts||[]).filter(r=>r.id===server.id&&r.revision>(client.insightRev||0)).sort((a,b)=>a.revision-b.revision);
  if(!missing.length||missing.length!==server.insightRev-(client.insightRev||0)) return false;
  const content=server.content||'';
  for(const [i,r] of missing.entries()){
    if(hash(content.slice(0,missing[i+1]?.from))!==r.digest) return false;
  }
  const suffix=content.slice(missing[0].from);
  if(!String(client.content||'').endsWith(suffix)){
    client.content=(client.content||'')+(client.content&&!missing[0].from?'\n\n':'')+suffix;
  }
  client.insightRev=server.insightRev;
  return true;
}

function install(app,read,write){
  app.post('/api/insights',(req,res)=>{
    const {status=200,body}=capture(req.body,read,write);
    res.set('Cache-Control','no-store').status(status).json(body);
  });
}
function conflictCopy(page){
  const id='conflict-'+hash(JSON.stringify([page.id,page.title,page.content,page.tags]));
  const {sourceUrl,studyUrl,studyDay,reader,...copy}=page;
  return {...copy,id,title:page.title+' (conflict copy)',insightRev:0};
}
module.exports={capture,install,appendEntry,preserveAppends,conflictCopy};
