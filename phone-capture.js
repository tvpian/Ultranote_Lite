// A capture is a single synchronous read-modify-write on the server. Only
// the new text and its destination cross the network, even for a large vault.
const {randomUUID,createHash}=require('node:crypto');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const labels=require('./link-labels');

function isCapture(req){
  return req.method==='GET' && /^\/+(?:index\.html)?$/.test(req.path) &&
    (req.query.dest==='ask' || typeof req.query.capture==='string');
}

function invalid(error,status=400){return {status,body:{error}};}

function saveCapture(input,read,write,readingJobs){
  const {requestId,dest,day,split=false}=input||{};
  const text=typeof input?.text==='string'?input.text.trim():'';
  if(!text || text.length>100000 || typeof requestId!=='string' || !/^[a-f0-9]{32}$/.test(requestId)
      || !['today','reading','note','research'].includes(dest) || typeof split!=='boolean')
    return invalid('Check the shared content. Share up to 100,000 characters at once.');
  if(dest==='today' && (typeof day!=='string' || !/^\d{4}-\d\d-\d\d$/.test(day)
      || !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0,10)!==day))
    return invalid('Check the date on this device.');

  const db=read() || JSON.parse(readFileSync(path.join(__dirname,'data.template.json'),'utf8'));
  const now=new Date().toISOString();
  // Remember recent requests with the write itself. A lost response, retry
  // or process restart must not append a second task or batch of inbox lines.
  const signature=createHash('sha256').update(JSON.stringify([dest,day,split,text])).digest('hex');
  const receipts=db.captureReceipts||[];
  const prior=receipts.find(r=>r.requestId===requestId);
  if(prior) return prior.signature===signature ? {body:{ok:true}} : invalid('This request has already been used.',409);

  const stamp=()=>({id:randomUUID(),createdAt:now,updatedAt:now});
  function log(type,row,detail){
    (db.activity??=[]).push({id:randomUUID(),ts:now,type:type+':create',entityType:type,entityId:row.id,detail});
  }
  function note(title,content,fields){
    const n={...stamp(),title,content,tags:[],projectId:null,dateIndex:null,type:'note',pinned:false,attachments:[],links:[],...fields};
    (db.notes??=[]).push(n);
    log('note',n,{title,type:n.type,projectId:null});
    return n;
  }
  let link;
  if(dest==='reading'){
    const item=labels.readingCapture(text);
    if(!item) return invalid('Reading needs one link, DOI or arXiv ID.');
    const links=db.links??=[];
    if(links.some(l=>!l.deletedAt && labels.readingItem(l.url||'')?.key===item.key))
      return {body:{ok:true,duplicate:true}};
    link={...stamp(),title:item.title,url:item.href,description:item.description,tags:[],pinned:false,status:'NEW'};
    links.push(link);
  }else if(dest==='today'){
    // Use the phone's local calendar day, which can differ from the server's.
    const daily=db.notes?.find(n=>!n.deletedAt && n.type==='daily' && n.dateIndex===day)
      || note(day+' — Daily',db.settings?.dailyTemplate||'# Top 3\n- [ ] \n- [ ] \n- [ ] \n\n## Tasks\n\n## Journal\n\n## Wins\n',{type:'daily',dateIndex:day});
    const titles=split?text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean):[text];
    if(titles.length>500) return invalid('Share up to 500 tasks at once.');
    for(const title of titles){
      const t={...stamp(),title,status:'TODO',due:null,noteId:daily.id,projectId:null,priority:'medium',
        description:'',subtasks:[],tags:[],completedAt:null,deletedAt:null};
      (db.tasks??=[]).push(t);
      log('task',t,{title,projectId:null,priority:t.priority,due:null});
    }
  }else if(dest==='note'){
    note(labels.plain(text.split('\n')[0]).slice(0,90),text,{tags:['study']});
  }else{
    let inbox=db.notes?.find(n=>!n.deletedAt && n.title==='📥 Inbox');
    if(!inbox){
      if(db.settings?.researchSeededAt || db.notes?.some(n=>n.title==='📥 Inbox'))
        return invalid('Restore the inbox in Research or select another destination.',409);
      // A shortcut can be the first visit to a new installation.
      const books=db.notebooks??=[];
      let book=books.find(b=>!b.deletedAt && b.title==='🔬 Research');
      if(!book){
        book={...stamp(),title:'🔬 Research',description:'',system:true};
        books.push(book);
      }
      inbox=note('📥 Inbox','# 📥 Research Inbox\n\n## Captures\n',
        {type:'page',notebookId:book.id,sortOrder:0,tags:['research','inbox','system']});
    }
    inbox.content=labels.insertCaptures(inbox.content,text,now);
    inbox.updatedAt=now;
  }
  if(db.activity?.length>2000) db.activity=db.activity.slice(-2000);
  db.captureReceipts=[...receipts.slice(-127),{requestId,signature}];
  if(!write(db)) return invalid('Save failed. Please retry.',500);
  if(link) readingJobs.auto(link);
  return {body:{ok:true}};
}

function install(app,read,write,readingJobs){
  // Inline only static, first-party code. Never interpolate shared text.
  const file=name=>readFileSync(path.join(__dirname,name),'utf8');
  const page=file('capture.html')
    .replace('/* THEME_CACHE */',()=>file('theme-cache.js'))
    .replace('/* LINK_LABELS */',()=>file('link-labels.js'));
  app.use((req,res,next)=>{
    if(!isCapture(req)) return next();
    res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'}).send(page);
  });
  app.post('/api/capture',(req,res)=>{
    const {status=200,body}=saveCapture(req.body,read,write,readingJobs);
    res.set('Cache-Control','no-store').status(status).json(body);
  });
}
module.exports={isCapture,saveCapture,install};
