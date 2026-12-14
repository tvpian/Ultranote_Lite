const Recovery = (() => {
  function warning(failed) {
    const b = document.getElementById('retrySave');
    b.hidden = !failed;
    if (failed) b.onclick = ()=>persistDB();
  }

  function editor(n) {
    const history=document.getElementById('noteHistory');
    history.onclick=async ()=>{
      history.disabled=true;
      try {
        const r=await fetch('/api/history/'+encodeURIComponent(n.id));
        if(!r.ok) throw Error('Cannot load history. Check your connection.');
        const versions=await r.json();
        if(!versions.length) return showQuickToast('No previous snapshots yet.');
        const d=document.createElement('dialog');
        d.className='studio reader';
        d.innerHTML=`<div class="work-row"><h2>Version history</h2><button class="btn" data-close>Close</button></div>
          <select aria-label="Version">${versions.map((v,i)=>`<option value="${i}">${htmlesc(v.updatedAt || 'Earlier version')} · ${htmlesc(v.title)}</option>`).join('')}</select>
          <pre></pre><button class="btn acc" data-recover>Restore text as new note</button>`;
        const select=d.querySelector('select');
        select.onchange=()=>d.querySelector('pre').textContent=versions[select.value].content;
        select.onchange();
        d.querySelector('[data-close]').onclick=()=>d.close();
        d.querySelector('[data-recover]').onclick=()=>{
          const v=versions[select.value];
          const copy=createNote({title:v.title+' · recovered',content:v.content,tags:v.tags});
          d.close();openNote(copy.id);
        };
        d.onclose=()=>d.remove();
        document.body.append(d);d.showModal();
      } catch(err) {showQuickToast(err.message);}
      finally {history.disabled=false;}
    };
    document.getElementById('keepOffline').onclick=async ()=>{
      if(!navigator.serviceWorker) return showQuickToast('Offline editing requires localhost or HTTPS.');
      if(!await showConfirm('Keep a plain-text copy in this browser after logout? Use only on a private device. Open Offline drafts to edit or delete it.','Keep offline')) return;
      try {
        await navigator.serviceWorker.register('/sw.js');
        await navigator.serviceWorker.ready;
        const id=crypto.randomUUID();
        localStorage.setItem('ultraDraft:'+id,JSON.stringify({source:n.id,base:n.updatedAt,title:document.getElementById('title').value,text:document.getElementById('contentBox').value}));
        showQuickToast('Saved to Offline drafts. Open it from the sidebar to edit the copy.');
      } catch {showQuickToast('Draft unavailable. Check storage space and browser permissions.');}
    };
  }
  return {editor,warning};
})();
