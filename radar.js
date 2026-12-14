// Mounted only on the Research overview. All network queries run on the server.
const ResearchRadar=(()=>{
  const e=htmlesc;
  const types={topic:'Interest',person:'Person',lab:'Lab'};
  const date=iso=>new Date(iso).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
  const options=(entries,selected)=>Object.entries(entries).map(([key,value])=>
    `<option value="${e(key)}" ${String(selected)===key?'selected':''}>${e(value)}</option>`).join('');
  const link=(url,name)=>`<a href="${e(url)}" target="_blank" rel="noopener noreferrer">${e(name)} <svg aria-hidden="true" viewBox="0 0 16 16"><path d="M4 12l8-8M5 4h7v7"/></svg></a>`;
  function socialSaves(){
    const posts=[];
    for(const l of db.links){
      if(l.deletedAt || !l.url) continue;
      const info=LinkLabels.readingItem(l.url);
      if(!info || !/(^|\.)(linkedin\.com|x\.com|twitter\.com|lnkd\.in)$/i.test(info.host)) continue;
      const title=l.title && l.title!==l.url && l.title!==info.label?l.title:l.metadata?.title||info.label;
      posts.push({title,info,created:l.createdAt||''});
    }
    if(!posts.length) return '';
    posts.sort((a,b)=>b.created.localeCompare(a.created));
    return `<details class="radar-social"><summary>Saved from LinkedIn and X (${posts.length})</summary>
      <div>${posts.map(p=>`<p>${link(p.info.href,p.title)} · ${e(p.info.host)}</p>`).join('')}</div>
    </details>`;
  }

  function profiles(w){
    const query=encodeURIComponent(w.name);
    return [
      link(w.linkedin||'https://www.linkedin.com/search/results/all/?keywords='+query,w.linkedin?'LinkedIn':'Search LinkedIn'),
      link(w.x?'https://x.com/'+w.x:'https://x.com/search?q='+query,w.x?'X profile':'Search X'),
      link('https://scholar.google.com/scholar?q='+query,'Scholar'),
      w.github && link('https://github.com/'+w.github,'GitHub'),
      w.hf && link('https://huggingface.co/'+w.hf,'Hugging Face'),
      w.website && link(w.website,'Website')
    ].filter(Boolean).join('');
  }

  async function api(body){
    const response=await fetch('/api/radar',body?{method:'POST',
      headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},body:JSON.stringify(body)}:{});
    const result=await response.json();
    if(!response.ok) throw Error(result.error||'Radar unavailable');
    return result;
  }

  function editor(data,watch,submit){
    const dialog=document.createElement('dialog');
    dialog.className='radar-dialog';
    dialog.setAttribute('aria-labelledby','radar-heading');
    const w=watch||{kind:'topic',sources:['arxiv']};
    const field=(key,label,placeholder)=>`<label>${label}<input type="text" name="${key}" value="${e(w[key]||'')}" placeholder="${placeholder}" autocomplete="off"></label>`;
    dialog.innerHTML=`<form>
      <div class="radar-line"><h2 id="radar-heading">${watch?'Edit watch':'Follow a new source'}</h2>
        <button type="button" class="btn" data-close>Cancel</button></div>
      <div class="radar-fields">
        <label>Follow<select name="kind" data-no-fancy>${options(types,w.kind)}</select></label>
        ${field('name','Name or phrase','e.g. vision transformers')}
      </div>
      <fieldset><legend>Automatic checks</legend>
        <div class="radar-line">${Object.entries(data.names).map(([id,label])=>
          `<label class="radar-choice"><input type="checkbox" name="sources" value="${id}" ${w.sources.includes(id)?'checked':''} ${id==='x'&&!data.hasX?'disabled':''}>${e(label)}</label>`).join('')}</div>
        <p data-hint></p>
        <div data-rss>${field('rss','Public feed address','https://…/feed.xml')}</div>
      </fieldset>
      <details ${watch||w.kind!=='topic'?'open':''}><summary>Accounts and profile links</summary>
        <div class="radar-fields">
          ${field('github','GitHub account','User or organization')}
          ${field('hf','Hugging Face account','User or organization')}
          ${field('x','X handle','@handle')}
          ${field('linkedin','LinkedIn profile or lab','https://www.linkedin.com/…')}
        </div>
        ${field('website','Lab or personal website','https://…')}
      </details>
      <p>LinkedIn opens manually. ${data.hasX?'Selecting X enables API searches that may incur charges.':'X opens manually unless the server has an X API token.'}</p>
      <p>Only selected providers receive your search or handle. Leave all unchecked for shortcuts only.</p>
      <div role="alert"></div>
      <button class="btn acc" type="submit">${watch?'Save changes':'Follow'}</button>
    </form>`;
    document.body.append(dialog);
    const form=dialog.querySelector('form'), f=form.elements;
    f.namedItem('name').required=true;
    f.namedItem('name').maxLength=100;
    const check=id=>form.querySelector('[value="'+id+'"][name=sources]');
    function hint(){
      const kind=f.namedItem('kind').value;
      const arxiv=check('arxiv');
      arxiv.disabled=kind==='lab';
      if(arxiv.disabled) arxiv.checked=false;
      form.querySelector('[data-rss]').hidden=!check('rss').checked;
      form.querySelector('[data-hint]').textContent={
        topic:'Search by phrase across papers, repositories, models or X. RSS follows a whole feed.',
        person:'Paper searches use the author name. For GitHub, Hugging Face or X, add the exact account below.',
        lab:'Crossref searches affiliations. For exact lab updates add its feed, organization or handle.'
      }[kind];
      f.namedItem('name').placeholder={topic:'e.g. vision transformers',person:'Full author name',lab:'Lab or institution name'}[kind];
      if(kind!=='topic'||check('x').checked) form.querySelector('details').open=true;
    }
    form.onchange=event=>{
      if(event.target===f.namedItem('kind')&&!watch){
        check('crossref').checked=event.target.value==='lab';
        check('arxiv').checked=event.target.value!=='lab';
      }
      hint();
    };
    hint();
    dialog.querySelector('[data-close]').onclick=()=>dialog.close();
    dialog.onclose=()=>dialog.remove();
    form.onsubmit=async event=>{
      event.preventDefault();
      const fields=new FormData(form);
      const button=form.querySelector('[type=submit]');
      button.disabled=true;
      try {
        await submit({...Object.fromEntries(fields),sources:fields.getAll('sources'),action:'configure',id:watch?.id});
        dialog.close();
      } catch(err){form.querySelector('[role=alert]').textContent=err.message;}
      finally{button.disabled=false;}
    };
    dialog.showModal();
    f.namedItem('name').focus();
  }

  function mount(root,stats){
    let data,tab='new',selected='',source='',limit=5,timer,request=0;
    const schedules={0:'Manual only',6:'Every 6 hours',24:'Daily',168:'Weekly'};
    async function update(body){
      const seq=++request;
      clearTimeout(timer);
      const next=await api(body);
      if(!root.isConnected || seq!==request) return;
      data=next;
      draw();
      if(data.running) timer=setTimeout(()=>{if(root.isConnected) update().catch(error);},2200);
    }
    function error(err){
      if(!root.isConnected) return;
      const warning=root.querySelector('[role=alert]');
      warning.textContent=err.message+' ';
      const retry=document.createElement('button');
      retry.className='btn';
      retry.dataset.r='retry';
      retry.textContent='Reload';
      warning.append(retry);
    }
    function watchRow(w){
      const status=w.sources.map(s=>{
        const value=w.results?.[s];
        return data.names[s]+(value?' · '+value+(isNaN(Number(value))?'':' found'):'');
      }).join('   /   ');
      return `<article data-watch="${e(w.id)}">
        <div class="radar-line"><strong>${e(w.name)}</strong><small>${types[w.kind]}${w.paused?' · Paused':''}</small></div>
        <p>${e(status||'Manual shortcuts')}</p>
        <div class="radar-line radar-profiles">${profiles(w)}</div>
        <div class="radar-line"><button class="btn" data-r="edit">Edit</button>
        ${w.sources.length?`<button class="btn" data-r="pause">${w.paused?'Resume':'Pause'}</button>`:''}
        <button class="btn" data-r="remove">Unfollow</button></div></article>`;
    }
    function draw(){
      const watches=new Map(data.watches.map(w=>[w.id,w]));
      if(!watches.has(selected)) selected='';
      const saved=new Set(db.links.filter(l=>!l.deletedAt && l.url).map(l=>LinkLabels.readingItem(l.url)?.key));
      const state=i=>i.dismissed?'hidden':saved.has(LinkLabels.readingItem(i.url)?.key)?'saved':'new';
      const items=data.items.map(item=>({...item,state:state(item)}));
      const filtered=items.filter(i=>i.state===tab && i.matches.some(m=>(!selected||m.watch===selected)&&(!source||m.source===source)));
      filtered.sort((a,b)=>b.matches.length-a.matches.length|| (b.date||b.found).localeCompare(a.date||a.found));
      const failures=data.watches.filter(w=>!w.paused && Object.values(w.results||{}).some(v=>isNaN(Number(v))));
      const result=i=>{
        const reasons=i.matches.map(m=>data.names[m.source]+' · '+watches.get(m.watch)?.name);
        return `<article data-item="${e(i.id)}">
          <div class="radar-line"><small>${e(reasons.join('  /  '))}</small>
          <time>${i.date?e(date(i.date)):'Found '+e(date(i.found))}</time></div>
          <h3>${link(i.url,i.title)}</h3>
          ${i.detail?`<p>${e(i.detail)}</p>`:''}
          <div class="radar-line">
            ${i.state==='new'?'<button class="btn" data-r="read">＋ Reading list</button>':''}
            ${!i.dismissed?'<button class="btn" data-r="task">＋ Today</button>':''}
            <button class="btn" data-r="dismiss">${i.dismissed?'Restore':'Dismiss'}</button>
          </div>
        </article>`;
      };
      const hasAuto=data.watches.some(w=>!w.paused && w.sources.length);
      const status=data.running?'Checking sources…':(data.checked?'Last check '+new Date(data.checked).toLocaleString():'No checks yet');
      const count=key=>items.filter(i=>i.state===key).length;
      root.innerHTML=`<div class="radar-line radar-head">
        <div><h2><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="5"/><path d="M12 12L20 4"/><circle cx="6" cy="15" r="1"/></svg> Research Radar</h2>
        <p>${e(status)} · ${hasAuto?schedules[data.interval]:'No active feeds'}</p></div>
        ${hasAuto?`<button class="btn" data-r="scan" ${data.running?'disabled':''}>Check now</button>`:''}
        <button class="btn acc" data-r="add">＋ Follow</button>
      </div>
      <div class="radar-line radar-stats">
        <button data-r="reading">${db.links.filter(l=>!l.deletedAt && !['READ','READING'].includes(l.status)).length} to read</button>
        <button data-r="inbox">${stats.inbox} in inbox</button>
        <button data-r="followups">${stats.followups} follow-ups</button>
      </div>
      ${socialSaves()}
      <div class="radar-line radar-tabs">${Object.entries({new:'New '+count('new'),saved:'Saved '+count('saved'),hidden:'Dismissed',watch:'Following '+watches.size}).map(([id,label])=>`<button data-tab="${id}" aria-pressed="${tab===id}">${label}</button>`).join('')}</div>
      <div role="alert"></div>
      ${failures.length?`<p>Some sources failed. Open Following for details. Previous results are kept.</p>`:''}
      ${tab==='watch'?`<div class="radar-line radar-schedule"><label>Check sources <select data-no-fancy="1" data-interval>${options(schedules,data.interval)}</select></label>
      <small>${data.hasX?'X API available':'X and LinkedIn open manually'}</small></div>
      ${data.watches.map(watchRow).join('')||'<p>Follow an interest, person or lab to start.</p>'}`:
      !watches.size?'<p>Follow an interest, researcher or lab to discover papers, code, models and technical posts.</p>':
      `<div class="radar-line radar-filter">
        <select data-no-fancy="1" data-filter="watch" aria-label="Filter by watch">${options({'':'All watches',...Object.fromEntries(data.watches.map(w=>[w.id,w.name]))},selected)}</select>
        <select data-no-fancy="1" data-filter="source" aria-label="Filter by source">${options({'':'All sources',...data.names},source)}</select>
      </div>
      ${filtered.slice(0,limit).map(result).join('')||`<p>${!hasAuto?'Open Following for profile links or enable automatic sources.':!data.checked?'Choose Check now to run your first search.':'No matches in this view.'}</p>`}
      ${filtered.length>limit?`<button class="btn" data-r="more">Show more (${filtered.length-limit})</button>`:''}`}`;
    }
    root.onchange=event=>{
      const el=event.target;
      if(el.hasAttribute('data-interval')) return update({action:'interval',hours:Number(el.value)}).catch(error);
      if(el.dataset.filter==='watch') selected=el.value;
      if(el.dataset.filter==='source') source=el.value;
      limit=5;
      draw();
    };
    root.onclick=async event=>{
      const b=event.target.closest('button');
      if(!b) return;
      try{
        if(b.dataset.tab){tab=b.dataset.tab;limit=5;return draw();}
        const action=b.dataset.r;
        if(action==='retry') return await update();
        if(action==='more'){limit+=5;return draw();}
        if(action==='inbox') return stats.triage();
        if(action==='reading') return document.querySelector('#nav [data-route=links]').click();
        if(action==='followups') return stats.follow();
        if(action==='scan'){tab='new';selected=source='';return await update({action});}
        const watch=data.watches.find(w=>w.id===b.closest('[data-watch]')?.dataset.watch);
        if(action==='add'||action==='edit') return editor(data,watch,async body=>{
          tab='watch';
          await update(body);
        });
        if(watch){
          if(action==='remove' && !await showConfirm('Unfollow '+watch.name+'? Saved bookmarks and tasks stay in UltraNote.','Unfollow','Cancel')) return;
          return await update({action,id:watch.id});
        }
        const item=data.items.find(i=>i.id===b.closest('[data-item]')?.dataset.item);
        if(!item) return;
        if(action==='dismiss') return await update({action,id:item.id,value:!item.dismissed});
        const info=LinkLabels.readingItem(item.url);
        if(!info) throw Error('Unsupported URL');
        if(action==='read'){
          if(!duplicateReadingItem(info)) createLink({title:item.title,url:item.url,tags:['radar']});
        } else if(action==='task'){
          const daily=createDailyNoteFor(todayKey());
          const title='['+item.title.replace(/[[\]]/g,'')+']('+item.url+')';
          if(db.tasks.some(t=>!t.deletedAt && t.noteId===daily.id && t.title===title)) return showQuickToast('Already on Today');
          createTask({title,noteId:daily.id,tags:['radar']});
        } else return;
        if(!await persistDB()) throw Error('Save unconfirmed. Check your connection');
        showQuickToast(action==='read'?'Saved to Reading list':'Added to Today');
        draw();
      } catch(err){error(err);}
    };
    root.innerHTML='<div role="alert"></div><button class="btn" data-r="retry">Load Radar</button>';
    update().catch(error);
  }
  return {mount};
})();
