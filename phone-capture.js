// A capture is a single synchronous read-modify-write on the server. Only
// the new text and its destination cross the network, even for a large vault.
const {randomUUID,createHash}=require('node:crypto');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const labels=require('./link-labels');
const sources=require('./source-notes');
const {appendEntry}=require('./insight-service');

function isCapture(req){
  return req.method==='GET' && /^\/+(?:index\.html)?$/.test(req.path) &&
    (['ask','study'].includes(req.query.dest) || typeof req.query.capture==='string');
}

function invalid(error,status=400){return {status,body:{error}};}

// A web clip is always one source. Keep selected text (which may itself
// contain URLs and line breaks) separate from the link and its display name.
function webClip(clip){
  if(!clip || typeof clip.url!=='string' || !/^https?:\/\//i.test(clip.url) ||
      typeof clip.title!=='string' || typeof clip.note!=='string' ||
      clip.url.length>16000 || clip.title.length>500 || clip.note.length>100000 ||
      /[\s<>"\x00-\x1f]/.test(clip.url)) return null;
  const item=labels.readingItem(clip.url);
  if(!item) return null;
  const title=labels.cleanTitle(item.host,clip.title.replace(/\s+/g,' ')) || item.label;
  const note=clip.note.trim();
  const ref='['+title.replace(/[[\]\\]/g,' ')+']('+item.href+')';
  return {title,note,ref,item};
}

// Keep ordinary section anchors together, but don't merge distinct documents
// in apps that use hash routing. Keep the original address in the note.
function studyKey(raw){
  if(typeof raw!=='string'||!/^https?:\/\//i.test(raw)) return '';
  let url;
  try{url=new URL(raw);}catch{return '';}
  if(!/^#(?:!|\/)|^#.*[=?]/.test(url.hash)||url.hash.startsWith('#:~:text=')) url.hash='';
  if(url.hostname==='arxiv.org') url.pathname=url.pathname.replace(/^\/html\//,'/abs/');
  return sources.key(url.href);
}

function findStudy(notes,url){
  const key=studyKey(url);
  if(!key) return;
  let legacy;
  for(const n of notes){
    if(n.deletedAt||n.type!=='note'||n.studyDay) continue;
    if(n.studyUrl){
      if(studyKey(n.studyUrl)===key) return n;
      continue;
    }
    // Older bookmarklets wrote a single Markdown source link on line one.
    // Never sweep up unrelated notes that merely mention the URL.
    if(!n.tags?.includes('study')||n.id?.startsWith('conflict-')||n.title?.endsWith(' (Copy)')) continue;
    const ref=/^\[[^\]\r\n]*\]\((https?:\/\/[^\s]+)\)(?:\r?\n|$)/i.exec(n.content||'');
    if(ref && studyKey(ref[1])===key && (!legacy||(n.updatedAt||'')>(legacy.updatedAt||''))) legacy=n;
  }
  return legacy;
}

const isStudy=n=>n.type==='note'&&!n.deletedAt&&Array.isArray(n.tags)&&n.tags.includes('study');

function saveCapture(input,read,write,readingJobs,image){
  const {requestId,dest,day,split=false,studyId,studyTitle}=input||{};
  const clip=webClip(input?.clip);
  if(input?.clip!==undefined && (!clip || split)) return invalid('Check the page address, title and selection.');
  const text=clip?clip.item.href:typeof input?.text==='string'?input.text.trim():'';
  if((!text&&!image) || text.length>100000 || typeof requestId!=='string' || !/^[a-f0-9]{32}$/.test(requestId)
      || !['today','reading','note','research','study'].includes(dest) || typeof split!=='boolean')
    return invalid('Check the shared content. Share up to 100,000 characters at once.');
  if(dest==='study' && (clip||split||(studyId!==undefined && (typeof studyId!=='string'||!studyId))))
    return invalid('Choose a Study note or use today’s highlights.');
  if(dest==='study' && studyTitle!==undefined &&
     (studyId||typeof studyTitle!=='string'||studyTitle.length>200||/[\r\n]/.test(studyTitle)||!studyTitle.trim()))
    return invalid('Enter a new title of up to 200 characters.');
  if((dest==='today'||dest==='study') && (typeof day!=='string' || !/^\d{4}-\d\d-\d\d$/.test(day)
      || !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0,10)!==day))
    return invalid('Check the date on this device.');

  const db=read() || JSON.parse(readFileSync(path.join(__dirname,'data.template.json'),'utf8'));
  const now=new Date().toISOString();
  // Remember recent requests with the write itself. A lost response, retry
  // or process restart must not append a second task or batch of inbox lines.
  const identity=[dest,day,split,clip?[text,clip.title,clip.note]:text];
  if(dest==='study') identity.push(studyId,studyTitle);
  if(image) identity.push(image.digest);
  const signature=createHash('sha256').update(JSON.stringify(identity)).digest('hex');
  const receipts=db.captureReceipts||[];
  const prior=receipts.find(r=>r.requestId===requestId);
  const answer=r=>({body:{ok:true,...(r.ocr && {ocr:r.ocr}),...(r.study && {study:r.study}),...(r.studyId && {studyId:r.studyId})}});
  if(prior) return prior.signature===signature ? answer(prior) : invalid('This request has already been used.',409);
  const receipt={requestId,signature};

  const entryText=image?[clip?clip.note:text,image.markdown].filter(Boolean).join('\n\n'):text;
  if(image){
    receipt.ocr=image.ocr;
    if(clip) clip.note=entryText;
  }
  const stamp=()=>({id:randomUUID(),createdAt:now,updatedAt:now});
  function log(type,row,detail,action='create'){
    (db.activity??=[]).push({id:randomUUID(),ts:now,type:type+':'+action,entityType:type,entityId:row.id,detail});
  }
  function note(title,content,fields){
    const n={...stamp(),title,content,tags:[],projectId:null,dateIndex:null,type:'note',pinned:false,attachments:[],links:[],...fields};
    (db.notes??=[]).push(n);
    log('note',n,{title,type:n.type,projectId:null});
    return n;
  }
  function addHighlight(target,entry){
    Object.assign(receipt,appendEntry(target,(target.content?'---\n\n':'')+entry,now));
    receipt.study='appended';
    log('note',target,{title:target.title,type:'note',action:'highlight'},'update');
  }
  let link;
  if(dest==='reading'){
    const item=clip?.item || labels.readingCapture(text);
    if(!item) return invalid('Reading needs one link, DOI or arXiv ID.');
    const links=db.links??=[];
    if(links.some(l=>!l.deletedAt && labels.readingItem(l.url||'')?.key===item.key))
      return {body:{ok:true,duplicate:true}};
    link={...stamp(),title:clip?.title||item.title,url:item.href,description:clip?.note??item.description,tags:[],pinned:false,status:'NEW'};
    links.push(link);
  }else if(dest==='today'){
    // Use the phone's local calendar day, which can differ from the server's.
    const daily=db.notes?.find(n=>!n.deletedAt && n.type==='daily' && n.dateIndex===day)
      || note(day+' — Daily',db.settings?.dailyTemplate||'# Top 3\n- [ ] \n- [ ] \n- [ ] \n\n## Tasks\n\n## Journal\n\n## Wins\n',{type:'daily',dateIndex:day});
    const titles=clip?[clip.ref]:split?text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean):[text];
    if(titles.length>500) return invalid('Share up to 500 tasks at once.');
    for(const raw of titles){
      const title=labels.taskTitle(raw);
      const t={...stamp(),title,status:'TODO',due:null,noteId:daily.id,projectId:null,priority:'medium',
        description:clip?.note||'',subtasks:[],tags:[],completedAt:null,deletedAt:null};
      (db.tasks??=[]).push(t);
      log('task',t,{title,projectId:null,priority:t.priority,due:null});
    }
  }else if(dest==='study'){
    // Plain clipboard text has no reliable source. Never guess from an open
    // browser tab or the last link saved. A chosen note must still exist.
    const target=!studyTitle&&db.notes?.find(n=>isStudy(n)&&(studyId?n.id===studyId:n.studyDay===day));
    if(target){
      addHighlight(target,entryText);
      receipt.studyId=target.id;
    }
    else if(studyId) return invalid('Study note unavailable. Refresh and choose another note.',409);
    else{
      const created=note(studyTitle?.trim()||'Study highlights · '+day,entryText,
        studyTitle?{tags:['study']}:{tags:['study'],studyDay:day});
      receipt.studyId=created.id;
      receipt.study='created';
    }
  }else if(dest==='note'){
    if(!clip) note(labels.plain(text.split('\n')[0]).slice(0,90),text,{tags:['study']});
    else{
      const target=findStudy(db.notes||[],text);
      if(!target){
        note(clip.title,[clip.ref,clip.note].filter(Boolean).join('\n\n'),{tags:['study'],studyUrl:text});
        receipt.study='created';
      }else{
        // A second link alone is useful when it points at another timestamp
        // or PDF page. Keep a plain repeat from inserting an empty section.
        const link=target.content?.includes(']('+text+')')?'':clip.ref;
        const entry=[link,clip.note].filter(Boolean).join('\n\n');
        if(!entry) return {body:{ok:true,study:'existing'}};
        target.studyUrl??=text;
        addHighlight(target,entry);
      }
    }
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
    const entry=clip?[clip.title,clip.note.replace(/\s+/g,' '),text].filter(Boolean).join(' — '):text;
    inbox.content=labels.insertCaptures(inbox.content,entry,now);
    inbox.updatedAt=now;
  }
  if(db.activity?.length>2000) db.activity=db.activity.slice(-2000);
  db.captureReceipts=[...receipts.slice(-127),receipt];
  image?.store();
  if(!write(db)) return invalid('Save failed. Please retry.',500);
  if(link) readingJobs.auto(link);
  return answer(receipt);
}

function install(app,read,write,readingJobs){
  // Inline only static, first-party code. Never interpolate shared text.
  const file=name=>readFileSync(path.join(__dirname,name),'utf8');
  const page=file('capture.html')
    .replace('/* THEME_CACHE */',()=>file('theme-cache.js'))
    .replace('/* STUDY_PICKER */',()=>file('chrome-extension-agent-capture/study-picker.js'))
    .replace('/* LINK_LABELS */',()=>file('link-labels.js'));
  // The bookmarklet renders the very same popup as the Chrome extension.
  // Load lazily so phone captures never have to load the extension bundle.
  let popup;
  app.get('/clip',(_req,res)=>{
    const asset=name=>file('chrome-extension-agent-capture/'+name);
    popup??=asset('popup.html')
      .replace('<link rel="stylesheet" href="capture.css">',()=>'<script>'+file('theme-cache.js')+'</script><style>'+asset('capture.css')+'</style>')
      .replace('<script src="study-clipboard.js"></script>',()=>'<script>'+asset('study-clipboard.js')+'</script>')
      .replace('<script src="popup.js"></script>',()=>'<script>'+asset('study-picker.js')+'\n'+file('paste-session.js')+'\n'+asset('popup.js')+'</script>');
    res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'}).send(popup);
  });
  app.use((req,res,next)=>{
    if(!isCapture(req)) return next();
    res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'}).send(page);
  });
  app.get('/api/study-notes',(_req,res)=>{
    const notes=(read()?.notes||[]).filter(isStudy)
      .sort((a,b)=>String(b.updatedAt||'').localeCompare(a.updatedAt||''))
      .map(({id,title,updatedAt,createdAt,studyDay})=>({id,title,updatedAt:updatedAt||createdAt,studyDay}));
    res.set('Cache-Control','no-store').json({notes});
  });
  app.post('/api/capture',async(req,res)=>{
    const commit=image=>saveCapture(req.body,read,write,readingJobs,image);
    const {status=200,body}=req.body?.image===undefined?commit():
      await require('./study-image').captureImage(req.body,commit,path.join(__dirname,'attachments'));
    res.set('Cache-Control','no-store').status(status).json(body);
  });
}
module.exports={isCapture,saveCapture,install};
