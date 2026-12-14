const Ask = (() => {
  const names={studio:'LM Studio · local',llama:'llama.cpp · local',ollama:'Ollama · local',openai:'OpenAI · cloud'};
  async function draw(seed=[]) {
    content.innerHTML=`<section class="studio" id="assistant">
      <div class="work-row"><h2>Ask UltraNote</h2><select aria-label="Model provider" id="provider" disabled></select></div>
      <p>Search your saved notes, tasks and projects. Review the excerpts before asking a model.</p>
      <form class="work-row"><input id="question" placeholder="What decisions did we make on the project?" aria-label="Question" maxlength="2000" required>
      <button class="btn">Find sources</button></form>
      <div id="aiStatus" role="status"></div><div id="answer" aria-live="polite"></div>
      <div class="work-row"><h3>Sources</h3><button class="btn acc" id="sendQuestion" disabled>Ask</button></div>
      <div id="excerpts"></div></section>`;
    const panel=document.getElementById('assistant');
    const get=id=>panel.querySelector('#'+id);
    const sources=workspaceSources(db);
    const status=msg=>get('aiStatus').textContent=msg;
    const provider=get('provider'), send=get('sendQuestion');
    let found=[], busy=false;
    function update() {
      const count=panel.querySelectorAll('input:checked').length;
      send.disabled=busy || !provider.value || !count || count>6;
      send.textContent=(provider.value==='openai'?'Review & send to OpenAI':'Ask locally')+' ('+count+'/6)';
    }
    function preview(list) {
      found=list;
      get('excerpts').innerHTML=list.map((x,i)=>`<article class="work-task">
        <label><input type="checkbox" value="${i}" ${i<6?'checked':''}> ${htmlesc(x.title)}</label>
        <details><summary>${x.id.split(':')[0]} · Preview excerpt</summary><pre>${htmlesc(x.text)}</pre></details>
        </article>`).join('') || '<p>No matches. Try a note title or keyword.</p>';
      update();
    }
    get('excerpts').onchange=update;
    provider.onchange=update;
    panel.querySelector('form').onsubmit=ev=>{
      ev.preventDefault();
      preview(searchSources(sources,get('question').value));
    };
    if(seed.length) preview(searchSources(sources.filter(s=>seed.includes(s.id)),'',seed.length));
    send.onclick=async()=>{
      const question=get('question').value.trim();
      if(!question) return get('question').reportValidity();
      const excerpts=[...panel.querySelectorAll('input:checked')].map(el=>found[Number(el.value)]);
      const cloud=provider.value==='openai';
      if(cloud && !confirm('Send your question and '+excerpts.length+' selected titles and excerpts to the OpenAI API? API charges may apply.')) return;
      busy=true;update();status('Reading selected sources…');
      get('answer').replaceChildren();
      try {
        const r=await fetch('/api/ai/ask',{method:'POST',headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},
          body:JSON.stringify({question,provider:provider.value,excerpts,consent:cloud})});
        const data=await r.json();
        if(!r.ok) throw Error(data.error);
        const pre=document.createElement('pre');
        pre.textContent=data.answer;
        get('answer').append(pre);
        excerpts.forEach((s,i)=>{
          const b=document.createElement('button');
          b.className='btn';b.textContent='['+(i+1)+'] '+s.title;
          const k=s.id.indexOf(':'), id=s.id.slice(k+1);
          b.onclick=()=>({tasks:openTaskModal,notes:openNote,projects:openProjectContext})[s.id.slice(0,k)](id);
          get('answer').append(b);
        });
        if (panel.isConnected) window.scrollTo({top:0,behavior:"instant"});
        status('Check the answer against these sources.');
      } catch(err) {status(err.message);}
      finally {busy=false;update();}
    };
    try {
      const available=await (await fetch('/api/ai/providers')).json();
      available.forEach(k=>provider.add(new Option(names[k],k)));
      provider.disabled=!available.length;
      if(!available.length) status('No model configured. Set LM_STUDIO_MODEL, LLAMA_CPP_MODEL, OLLAMA_MODEL or OPENAI_API_KEY on your server and restart.');
      update();
    } catch {status('Could not load model settings. Check the server.');}
  }
  return {draw};
})();
