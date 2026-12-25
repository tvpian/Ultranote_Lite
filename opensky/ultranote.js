// Copied to the pinned Opensky checkout. Runs in Electron's main process only.
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const {randomUUID}=require('node:crypto');
const home=path.join(require('node:os').homedir(),'.config','ultranote-opensky');

function send(body,signal,dir=home){
  return new Promise((resolve,reject)=>{
    const {key}=JSON.parse(fs.readFileSync(path.join(dir,'pair.json'),'utf8'));
    const file=fs.readFileSync(path.join(dir,'active'),'utf8');
    if(!/^[a-f0-9-]{36}\.sock$/.test(file)||!/^[a-f0-9]{64}$/.test(key)) return reject(Error('Pairing invalid'));
    const req=http.request({socketPath:path.join(dir,file),path:'/',method:'POST',
      agent:false,signal,headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'}},res=>{
      let data='';
      res.setEncoding('utf8');
      res.on('data',chunk=>{data+=chunk;if(data.length>(body.action==='workspace'?16000000:100000)) res.destroy(Error('Response too large'));});
      res.on('error',reject);
      res.on('end',()=>{
        try{resolve(JSON.parse(data));}catch{reject(Error('Invalid response'));}
      });
    });
    req.on('error',reject);
    req.setTimeout(body.action==='workspace'?195000:95000,()=>req.destroy(Error('Timed out')));
    req.end(JSON.stringify(body));
  });
}
const prefix=/^(?:hey[ ,]+)?ultra\s*note\b[,:.!?\s-]*/i;
const matches=text=>prefix.test(text.trim());
const help='Study <title> or Study for recent notes · Source <URL> · Note <text> · Screenshot · Paste · Today · Reading · Research · Project · Log · Blocker · Result · Experiment · Find · Ask · Clear';
const stamp=date=>{
  const local=new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString();
  return {day:local.slice(0,10),time:local.slice(11,16)};
};
async function paste(clipboard){
  const items=await clipboard.read();
  for(const type of ['image/png','image/jpeg','image/webp','text/plain']){
    const row=items.find(x=>x.types.includes(type));
    if(!row) continue;
    const blob=await row.getType(type);
    if(type==='text/plain') return {text:await blob.text()};
    if(blob.size>10485760) return {};
    return {image:'data:'+type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64')};
  }
  return {};
}

function controller(call=send){
  let target,project,busy=false;
  return async function run(input,{signal,dialog,clipboard,screenshot,nativeImage}){
    if(busy) return 'Finish the open UltraNote prompt first.';
    busy=true;
    const check=()=>signal.throwIfAborted();
    const prompt=async(message,detail,choices=[],image)=>{
      check();
      const icon=image?nativeImage.createFromDataURL(image).resize({width:320}):undefined;
      const result=await dialog.showMessageBox({title:'UltraNote',message,detail:detail.slice(0,3000),
        buttons:choices.length?['Cancel',...choices]:['Close'],defaultId:0,cancelId:0,
        ...(icon?{icon}:{}),noLink:true,signal});
      check();
      return result.response;
    };
    const request=async body=>{
      check();
      const data=await call(body,signal);
      check();
      return data;
    };
    try{
      const clean=input.trim().replace(prefix,'');
      const [,word='',rest='']=clean.match(/^([a-z]+)[,:.!?]*(?:\s+([\s\S]*))?$/i)||[];
      const action=word.toLowerCase(),text=rest.trim();
      if(action==='clear'){target=project=undefined;return 'UltraNote destinations cleared.';}
      if(action==='status'){
        const status=await request({action});
        return status.error||'Connected · '+(target?.title||'No study note')+' · '+(project?.title||'No project')+' · '+(status.model||'No local model');
      }
      if(action==='study'||action==='project'){
        const study=action==='study';
        const data=await request({action,text});
        if(data.error) return data.error;
        const choices=data.items.map(x=>x.title.slice(0,55)+' · '+x.id.slice(-5));
        if(study&&text&&text.length<=200&&!data.items.some(n=>n.title.toLowerCase()===text.toLowerCase()))
          choices.push('New · '+text.slice(0,55));
        if(!choices.length) return study?'Say UltraNote study followed by a new title.':'No matching project.';
        const pick=await prompt(study?'Choose a Study note':'Choose a Work Log project',
          'This selection lasts until Clear or restart. New notes start with the first save.',choices);
        if(!pick) return 'Cancelled.';
        const row=data.items[pick-1];
        if(study) target=row?{title:row.title,studyId:row.id}:{title:text,studyTitle:text};
        else project=row;
        return 'Selected · '+(row?.title||text);
      }
      if(action==='source'){
        let url;
        try{url=new URL(text);}catch{return 'Paste the full source URL after UltraNote source.';}
        if(!/^https?:$/.test(url.protocol)||url.username||url.password||text.length>2000) return 'Use an HTTP(S) URL without credentials.';
        if(!await prompt('Use this source for Study captures?',url.href,['Use source'])) return 'Cancelled.';
        target={url:url.href,title:url.href};
        return 'Study source · '+url.hostname;
      }
      if(['find','ask'].includes(action)){
        if(!text) return 'Enter search terms or a question.';
        const asking=action==='ask';
        if(!await prompt(asking?'Ask the configured local model?':'Search your private workspace?',text,[asking?'Ask':'Find'])) return 'Cancelled.';
        const data=await request({action,text});
        if(data.error) return data.error;
        if(!data.hits.length) return 'No matches in UltraNote.';
        await prompt(asking?'Ask UltraNote · check citations':'UltraNote · search results',
          [data.answer,...data.hits.map((h,i)=>'['+(i+1)+'] '+h.title.slice(0,110)+'\n'+h.text.slice(0,asking?130:340))].filter(Boolean).join('\n\n'));
        return 'UltraNote · '+data.hits.length+' sources';
      }
      const study=['note','paste','screenshot'].includes(action);
      const work=['log','blocker','experiment','result'].includes(action);
      if(!study&&!work&&!['task','today','reading','research'].includes(action)){
        await prompt('UltraNote commands',help);
        return 'Start with UltraNote study.';
      }
      const payload={action:study?'append':action==='task'?'today':action,text,...stamp(new Date()),
        requestId:randomUUID().replaceAll('-','')};
      let destination=action==='task'?'Today':action;
      if(study){
        if(!target) return 'Choose UltraNote study or UltraNote source first.';
        const {title,...fields}=target;
        destination=title;
        Object.assign(payload,fields);
        if(action==='paste'){
          const clip=await paste(clipboard);
          if(!clip.text&&!clip.image) return 'Copy text or a supported image up to 10 MB first.';
          if(clip.image) payload.image=clip.image;
          else payload.text=[clip.text,text].filter(Boolean).join('\n\n');
        }
        if(action==='screenshot') payload.image=await screenshot();
      }
      if(work){
        payload.projectId=project?.id||'';
        destination='Work Log · '+action+' · '+(project?.title||'No project');
      }
      if(!payload.text.trim()&&!payload.image) return 'Include text after the command.';
      if(payload.image?.length>13981048) return 'Image too large. Copy a smaller region and use UltraNote paste.';
      const warning=action==='screenshot'?'Entire shared display, including visible private information.':
        payload.image?'Clipboard image.':'';
      const summary=[warning,payload.text.slice(0,900)+(payload.text.length>900?'… ('+payload.text.length+' characters)':'')].filter(Boolean).join('\n\n');
      if(!await prompt('Save to '+destination+'?',summary,['Save'],payload.image)) return 'Cancelled. Nothing saved.';
      const result=await request(payload);
      if(result.error) return result.error;
      if(!result.ok) return 'Save unconfirmed. Check UltraNote.';
      if(result.studyId) target={title:destination,studyId:result.studyId};
      return (result.duplicate?'Already saved · ':'Saved · ')+destination.slice(0,90);
    }catch{
      return signal.aborted?'Cancelled.':'UltraNote unavailable. Check the last save before retrying.';
    }finally{busy=false;}
  };
}
module.exports={matches,controller,send,stamp,run:controller()};
