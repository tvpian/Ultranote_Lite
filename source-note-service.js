// A source note is an ordinary notebook page. The URL on the page is
// independent of the lifetime of a task or Reading entry. No capture hooks.
const {randomUUID}=require('node:crypto');
const {key}=require('./source-notes');
const personal=b=>b&&!b.deletedAt&&!b.system&&b.name!=='People'&&b.title;
const fail=(status,error)=>({status,body:{error}});

function change(input,read,write){
  const {action,url,pageId='',base='',bookId='',title='',content=''}=input||{};
  const identity=key(url);
  if(!identity || !['open','save'].includes(action)) return fail(400,'Choose a valid web link.');
  if(![pageId,base,bookId,title,content].every(v=>typeof v==='string')||
      title.length>500 || content.length>1000000) return fail(400,'Check the page title and text.');
  const db=read();
  if(!db) return fail(503,'Workspace unavailable.');
  const notes=db.notes??=[],books=db.notebooks??=[];
  let page=notes.find(n=>!n.deletedAt&&n.type==='page'&&n.sourceUrl&&key(n.sourceUrl)===identity);
  let book=page&&books.find(b=>b.id===page.notebookId&&personal(b));
  if(page&&!book) return fail(409,'Restore the notebook to access these notes.');
  const result=(status=200,error)=>({status,body:{ok:status===200,error,page:page||null,book:book||null}});
  if(action==='open') return result();
  if(page && page.content===content) return result(); // lost acknowledgement
  if(page ? page.id!==pageId || page.updatedAt!==base : pageId || base){
    if(!page) return fail(409,'This page was removed. Keep a copy of your draft and check Review.');
    return result(409,'These notes changed elsewhere. Compare both versions before saving.');
  }
  const now=new Date().toISOString();
  if(!page){
    if(!content.trim()) return fail(400,'Write something before saving.');
    book=books.find(b=>personal(b)&&(bookId?b.id===bookId:b.title.trim().toLowerCase()==='source notes'));
    if(!book && bookId) return fail(409,'Choose an available notebook.');
    if(!book){
      book={id:randomUUID(),title:'Source notes',description:'Notes on links, papers and videos',createdAt:now,updatedAt:now};
      books.push(book);
    }
    const order=notes.reduce((max,n)=>n.notebookId===book.id?Math.max(max,Number(n.sortOrder)||0):max,-1);
    page={id:randomUUID(),createdAt:now,title:title.trim().replace(/\s+/g,' ')||new URL(url).hostname,
      type:'page',notebookId:book.id,sourceUrl:url,parentPageId:null,sortOrder:order+1,
      tags:['study'],links:[],attachments:[],dateIndex:null,projectId:null,pinned:false};
    // Restoring an older deleted page should recover its text without
    // assigning two live pages to the same address.
    for(const n of notes){
      if(n.deletedAt && n.type==='page' && n.sourceUrl && key(n.sourceUrl)===identity) delete n.sourceUrl;
    }
    notes.push(page);
  }else if(input.confirmShrink!==true && (!content.trim() || (page.content.length>=500 && content.length<page.content.length/2))){
    return fail(422,'This removes most of your saved notes. Save the shorter version?');
  }
  // Share the notebook editor's revision guard. This edit is not an
  // append, so older editors must keep a conflict copy instead of rebasing.
  page.insightRev=(page.insightRev||0)+1;
  page.content=content;
  page.updatedAt=new Date(Math.max(Date.parse(now),(Date.parse(page.updatedAt)||0)+1)).toISOString();
  if(!write(db)) return fail(500,'Save failed. Your draft is still here.');
  return result();
}

function install(app,read,write){
  app.post('/api/source-notes',(req,res)=>{
    const {status,body}=change(req.body,read,write);
    res.set('Cache-Control','no-store').status(status).json(body);
  });
}
module.exports={change,install};
