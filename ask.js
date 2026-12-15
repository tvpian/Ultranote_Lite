const Ask=(()=>{
  const names={studio:'LM Studio · local',llama:'llama.cpp · local',ollama:'Ollama · local',openai:'OpenAI · cloud'};
  const scopes={all:'All sources',work:'Work Log',lab:'Research Lab',papers:'Papers & PDFs',links:'Reading',notes:'Notes',tasks:'Tasks',projects:'Projects'};
  const e=htmlesc;
  function label(s){
    const type=s.id.split(':')[0];
    if(type==='lab') return 'Lab · '+(LabSchema.kinds[s.kind]?.noun||'record');
    if(type==='pdf') return 'PDF';
    return s.paper?'Paper':scopes[type];
  }
  function open(s){
    const k=s.id.indexOf(':'),type=s.id.slice(0,k),id=s.id.slice(k+1);
    if(type==='pdf'){
      const [note,file,page]=id.split(':');
      return Library.openPage(decodeURIComponent(note),file,Number(page));
    }
    if(type==='work') return WorkHistory.openEntry(id);
    if(type==='notes'){
      const page=db.notes.find(n=>n.id===id && !n.deletedAt && n.type==='page');
      if(page && db.notebooks.some(b=>b.id===page.notebookId && Notebooks.regular(b))) return Notebooks.visit(page);
    }
    if(type==='lab') return ResearchLab.visit('paper',id);
    if(type==='links'){
      _navPush();route='links';render();
      const target=[...content.querySelectorAll('[data-reading]')].find(n=>n.dataset.reading===id);
      if(!target) return showQuickToast('Reload to see this reading entry.');
      CompactLists.reveal(target);
      target.scrollIntoView({block:'center'});target.classList.add('ask-target');
      return;
    }
    ({tasks:openTaskModal,notes:openNote,projects:openProjectContext})[type]?.(id);
  }
  async function post(url,body,signal){
    const r=await fetch('/api/ai/'+url,{method:'POST',headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},
      body:JSON.stringify(body),signal});
    const data=await r.json();
    if(!r.ok) throw Error(data.error||'Request failed.');
    return data;
  }
  function start(seed,question=''){
    window.askSources=seed;window.askQuestion=question;_navPush();route='ask';render();
  }
  async function draw(seed=[]){
    const initial=window.askQuestion||'';window.askQuestion='';
    content.innerHTML=`<section class="studio" id="assistant">
      <div class="work-row"><h2>Ask UltraNote</h2><select aria-label="Model provider" id="provider" disabled></select></div>
      <div class="work-task ask-search">
        <p id="askHelp"></p>
        <form class="work-row"><input id="question" placeholder="Which papers support my latest experiment?" aria-label="Question" maxlength="2000" required>
          <select id="askScope" aria-label="Search in"></select><button class="btn" disabled>Find sources</button></form>
        <div class="work-row"><button class="btn acc" id="sendQuestion" disabled>Ask locally</button>
        <button class="btn" id="askCancel" hidden>Stop</button>
        <span id="aiStatus" role="status"></span></div></div>
      <div id="answer" aria-live="polite"></div>
      <div class="work-row"><h3 id="sourceCount">Sources</h3><button class="btn" id="askClear" hidden>Clear selection</button>
      <button class="btn" id="askReset" hidden>Search everywhere</button></div>
      <small id="askInfo"></small><div id="excerpts"></div></section>`;
    const panel=document.getElementById('assistant'),get=id=>panel.querySelector('#'+id);
    const status=msg=>get('aiStatus').textContent=msg;
    const provider=get('provider'),send=get('sendQuestion'),scope=get('askScope'),field=get('question'),find=panel.querySelector('form button');
    field.value=initial;
    const cloud=()=>provider.value==='openai';
    let found=[],busy=false,controller,ready=false;
    const checked=()=>[...get('excerpts').querySelectorAll('input:checked')].map(el=>found[Number(el.value)]);
    function update(){
      const count=checked().length;
      send.disabled=busy||!provider.value||count>6||(!count&&(found.length>0||cloud()));
      send.textContent=(cloud()?'Review & send to OpenAI':'Ask locally')+(found.length?' ('+count+'/6)':'');
      get('askCancel').hidden=!busy;
      get('askClear').hidden=!found.length;
      get('askReset').hidden=!seed.length;
      get('askInfo').textContent=count>6?'Choose up to six excerpts.':'';
      provider.disabled=busy||!provider.value;
      find.disabled=scope.disabled=busy||!ready;
      field.readOnly=busy;
      get('askClear').disabled=get('askReset').disabled=busy;
      get('excerpts').querySelectorAll('input').forEach(c=>c.disabled=busy);
    }
    function preview(list,skipped=0){
      found=list;
      get('sourceCount').textContent=found.length?'Sources · '+found.length:'Sources';
      get('excerpts').innerHTML=(skipped?`<p>${skipped} PDF(s) unavailable. Check for selectable text and Poppler on the server.</p>`:'')+
        list.map((x,i)=>`<article class="work-task ask-row">
        <input aria-label="Select ${e(x.title)}" type="checkbox" value="${i}" ${i<6?'checked':''}>
        <details><summary><span>${e(label(x))}</span> ${e(x.title)}</summary><pre>${e(x.text)}</pre></details>
        <button class="btn" data-source-index="${i}">Open</button></article>`).join('');
      CompactLists.attach(get('excerpts'),'sources',{items:'.ask-row',key:list.map(x=>x.id),mobile:4});
      update();
    }
    function reset(){
      get('answer').replaceChildren();preview([]);
      status(provider.value?'':'Configure a model on the server to ask questions.');
    }
    function configure(){
      scope.replaceChildren();
      for(const [key,name] of Object.entries(scopes)){
        if(!cloud()||!['work','lab','links','papers'].includes(key)) scope.add(new Option(name,key));
      }
      get('askHelp').textContent=cloud()?'Cloud mode includes notes, tasks and projects. Find and review excerpts before sending.':
        'Search work logs, notes, tasks, projects, Research Lab, saved links and PDF pages. Ask locally uses up to six matches. Use Find sources to choose them yourself.';
      reset();
    }
    async function search(initialSeed){
      const {matches,skipped}=await post('search',{query:initialSeed?'':field.value.trim(),scope:scope.value,seed,provider:provider.value},controller.signal);
      preview(matches,skipped);
      status(!matches.length?'No matching sources. Try a title or a more specific keyword.':provider.value?'Review the selected excerpts or ask your question.':'Configure a local model to ask.');
    }
    async function run(ask,initialSeed=false){
      if(busy) return;
      if(ask&&!field.reportValidity()) return;
      busy=true;controller=new AbortController();update();
      get('answer').replaceChildren();
      try{
        if(!ask||!found.length){
          status('Searching saved records and available papers…');await search(initialSeed);
        }
        if(!ask||!panel.isConnected) return;
        const excerpts=checked();
        if(!excerpts.length) return;
        const question=field.value.trim(), providerId=provider.value, consent=cloud();
        if(consent&&!await showConfirm('Send your question and '+excerpts.length+' selected excerpts to OpenAI? API charges may apply.','Send to OpenAI')) return;
        if(!panel.isConnected || controller.signal.aborted) return;
        status('Reading selected excerpts…');
        const data=await post('ask',{question,provider:providerId,excerpts,consent},controller.signal);
        const answer=get('answer');
        const pre=document.createElement('pre');pre.textContent=data.answer;answer.append(pre);
        excerpts.forEach((s,i)=>{
          const b=document.createElement('button');
          b.className='btn';b.textContent='['+(i+1)+'] '+label(s)+' · '+s.title;
          b.onclick=()=>open(s);answer.append(b);
        });
        if(panel.isConnected) window.scrollTo({top:0,behavior:'instant'});
        status('Check the answer against the sources below.');
      }catch(err){status(err.name==='AbortError'?'Stopped.':err.message);}
      finally{busy=false;update();}
    }
    get('excerpts').onchange=update;
    get('excerpts').onclick=ev=>{
      const i=ev.target.dataset.sourceIndex;
      if(i!==undefined) open(found[i]);
    };
    get('askClear').onclick=()=>{get('excerpts').querySelectorAll('input').forEach(c=>c.checked=false);update();};
    get('askReset').onclick=()=>{seed=[];scope.value='all';reset();};
    get('askCancel').onclick=()=>controller?.abort();
    scope.onchange=()=>{seed=[];reset();};
    provider.onchange=()=>{seed=[];configure();};
    field.oninput=()=>{if(!seed.length&&found.length) reset();};
    panel.querySelector('form').onsubmit=ev=>{ev.preventDefault();run(false);};
    send.onclick=()=>run(true);
    try{
      const available=await (await fetch('/api/ai/providers')).json();
      available.forEach(k=>provider.add(new Option(names[k],k)));
      if(!available.length) provider.add(new Option('Local model offline',''));
      ready=true;configure();
      if(seed.length){
        if(cloud()&&seed.some(s=>s.startsWith('lab:')||s.startsWith('links:'))) return status('Configure a local model for research sources.');
        await run(false,true);
      }
    }catch{status('Could not load model settings. Check the server.');}
  }
  return {draw,start,openSource:open};
})();
