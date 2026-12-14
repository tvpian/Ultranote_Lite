(() => {
  const get=id=>document.getElementById(id);
  const keys=()=>Object.keys(localStorage).filter(k=>k.startsWith('ultraDraft:'));
  const message=text=>get('status').textContent=text;
  let key, draft;
  function load(id) {
    key=id || 'ultraDraft:'+crypto.randomUUID();
    draft=JSON.parse(localStorage.getItem(key)||'{}');
    get('list').replaceChildren();
    for (const k of new Set([...keys(),key])) {
      const data=JSON.parse(localStorage.getItem(k)||'{}');
      get('list').add(new Option(data.title||'Untitled',k));
    }
    get('list').value=key;
    get('title').value=draft.title||'';
    get('body').value=draft.text||'';
    message('');
  }
  get('title').oninput=get('body').oninput=()=>{
    draft.title=get('title').value;
    draft.text=get('body').value;
    draft.copy=crypto.randomUUID();
    try {
      localStorage.setItem(key,JSON.stringify(draft));
      get('list').selectedOptions[0].text=draft.title||'Untitled';
      message('Saved on this device');
    } catch {message('Storage full. Copy your text before leaving.');}
  };
  get('list').onchange=ev=>load(ev.target.value);
  get('new').onclick=()=>load();
  get('remove').onclick=async ()=>{
    if(!await showConfirm('Delete this local draft?','Delete')) return;
    localStorage.removeItem(key);load(keys()[0]);
  };
  get('publish').onclick=async ()=>{
    const current={...draft};
    if(!current.text?.trim()) return message('Write something first.');
    get('publish').disabled=true;
    try {
      const r=await fetch('/api/db');
      if(!r.ok) throw Error();
      const db=await r.json();
      const original=db.notes?.find(n=>n.id===current.source && !n.deletedAt);
      if (current.source && (!original || original.updatedAt!==current.base) &&
        !await showConfirm('The original changed or was removed. Keep both by publishing this draft as a separate note?','Publish copy')) return;
      const id=current.copy||key.slice('ultraDraft:'.length);
      if (!db.notes?.some(n=>n.id===id)) {
        const now=new Date().toISOString();
        const note={id,title:(current.title||'Untitled')+' · offline copy',content:current.text,type:'note',
          tags:['offline'],attachments:[],links:[],createdAt:now,updatedAt:now};
        const saved=await fetch('/api/db?noEcho=1',{method:'POST',headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},body:JSON.stringify({notes:[note]})});
        if (!saved.ok || !(await saved.json()).ok) throw Error();
      }
      message('Published as a separate note. Your local copy remains here.');
    } catch {message('Could not publish. Reconnect and sign in to UltraNote, then retry.');}
    finally {get('publish').disabled=false;}
  };
  load(keys()[0]);
})();
