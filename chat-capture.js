'use strict';
const {createHash}=require('node:crypto');

function schema(z){
  return {
    requestId:z.string().regex(/^[a-f0-9]{32}$/).describe('Generate a fresh lowercase 32-hex id. Reuse only for an identical retry.'),
    destination:z.enum(['note','study','idea','paper','task','project','person','page']),
    title:z.string().trim().min(1).max(500),
    text:z.string().min(1).max(500000).regex(/\S/).describe('Only the user-approved excerpt, transcript or summary as Markdown.'),
    provider:z.enum(['ChatGPT','Claude','Gemini','Other','UltraNote']).default('Other'),
    source:z.string().max(2048).optional().describe('Optional conversation URL. Include only when explicitly requested.'),
    notebookId:z.string().min(1).max(512).optional().describe('Required for page.'),
    projectId:z.string().min(1).max(512).optional(),
    tags:z.array(z.string().trim().min(1).max(100)).max(30).optional()
  };
}
function capture(input,db,dependencies,create,check){
  const {requestId,destination,title,text,source,provider,notebookId,projectId}=input;
  const signature=createHash('sha256').update(JSON.stringify([destination,title,text,source,provider,notebookId,projectId,input.tags])).digest('hex');
  const receipts=db.chatReceipts||[];
  const prior=receipts.find(r=>r.requestId===requestId);
  if(prior){
    check(prior.signature===signature,'Choose a fresh request ID for different content.',409);
    return {...prior.result,replayed:true};
  }
  let reference='';
  if(source){
    let url;
    try{url=new URL(source);}catch{}
    check(url && url.protocol==='https:'&&!url.username&&!url.password&&
      ['chatgpt.com','chat.openai.com','claude.ai','gemini.google.com'].includes(url.hostname),
      'Only a supported HTTPS chat link can be attached.');
    reference='\n\n[Conversation]('+url.origin+url.pathname.replace(/[()]/g,c=>c==='('? '%28':'%29')+')';
  }
  check(destination!=='page'||notebookId,'Choose a notebook.');
  check(!notebookId||destination==='page','Notebook IDs apply to pages only.');
  check(!projectId||destination!=='project','A new project cannot be filed in another project.');
  const tags=[...new Set([...(input.tags||[]),provider!=='UltraNote'&&'chat',provider!=='UltraNote'&&provider?.toLowerCase(),destination==='study'?'study':null].filter(Boolean))];
  const content=text+reference;
  const base={title,tags,...(projectId?{projectId}:{})};
  let action='notes_create', data={...base,type:destination==='study'?'note':destination,content,...(notebookId?{notebookId}:{})};
  if(destination==='task'){action='tasks_create';data={...base,description:content};}
  if(destination==='project'){action='projects_create';data={name:title,description:content,tags};}
  // Store the receipt and new row in one normal atomic workspace write.
  let result;
  create(action,data,{...dependencies,read:()=>db,write(next){
    const rows=next[action.split('_')[0]];
    result={ok:true,id:rows[rows.length-1].id,destination};
    next.chatReceipts=[...receipts.slice(-499),{requestId,signature,result}];
    return dependencies.write(next);
  }});
  return result;
}
module.exports={schema,capture};
