// Keep the original textarea as the save, search, template and sync boundary.
// No note is rewritten when switching views.
function attachVisualEditor(ta,toolbar){
  if(!ta||ta._visual||!window.UltraBlocks)return;
  const wrap=ta.closest('.editor-pane-wrap');
  const tools=toolbar.previousElementSibling?.classList.contains('writing-tools')?toolbar.previousElementSibling:null;
  const root=document.createElement('div');
  root.hidden=true;
  root.id=ta.id+'Visual';
  ta.after(root);
  const bar=document.createElement('div');
  bar.className='ub-format';
  bar.hidden=true;
  toolbar.before(bar);
  const toggle=document.createElement('button');
  toggle.type='button';toggle.className='btn ub-toggle';
  toggle.textContent='Rich text';toggle.setAttribute('aria-controls',root.id);
  const format=tools?.querySelector('[data-format]');
  if(format)format.before(toggle);
  else bar.before(toggle);
  const buttons={};
  for(const [name,label,title] of [
    ['bold','B','Bold'],['italic','I','Italic'],['heading','H2','Heading'],
    ['bullet','• List','Bullet list'],['number','1.','Numbered list'],['task','Task','Checklist'],
    ['quote','❞','Blockquote'],['code','</>','Inline code'],['strike','S','Strikethrough'],
    ['link','Link','Insert link'],['image','Image','Insert image'],['undo','↶','Undo'],['redo','↷','Redo']
  ]){
    const button=document.createElement('button');
    button.type='button';button.textContent=label;button.title=title;
    button.dataset.ubAction=name;button.setAttribute('aria-label',title);
    button.onmousedown=e=>e.preventDefault();
    button.onclick=()=>{
      if(name==='image')return file.click();
      if(name==='link'){link.hidden=!link.hidden;if(!link.hidden)url.focus();return;}
      engine.command(name);
    };
    buttons[name]=button;bar.append(button);
  }
  const extra=document.createElement('button');
  extra.type='button';extra.className='ub-more';extra.textContent='•••';
  extra.setAttribute('aria-label','More formatting');extra.setAttribute('aria-expanded','false');
  extra.onclick=()=>extra.setAttribute('aria-expanded',String(bar.classList.toggle('expanded')));
  bar.append(extra);
  const file=document.createElement('input');
  file.type='file';file.accept='image/png,image/jpeg,image/webp,image/gif';file.hidden=true;
  file.onchange=()=>{upload([...file.files]);file.value='';};
  const link=document.createElement('div');
  link.className='ub-link';link.hidden=true;
  link.innerHTML='<input type="url" placeholder="https://" aria-label="Link address"><button type="button">Apply</button><button type="button">Remove link</button>';
  const url=link.querySelector('input');
  function applyLink(href){
    if(!engine.link(href)){url.setCustomValidity('Use an HTTP or HTTPS address');url.reportValidity();return;}
    link.hidden=true;url.value='';
  }
  url.oninput=()=>url.setCustomValidity('');
  link.children[1].onclick=()=>applyLink(url.value);
  link.children[2].onclick=()=>applyLink('');
  url.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();applyLink(url.value);}if(e.key==='Escape'){link.hidden=true;engine.focus();}};
  bar.append(file,link);
  const status=document.createElement('span');
  status.setAttribute('aria-live','polite');bar.append(status);
  let engine,enabled=false,writing=false,uploading=false;
  const pref='ultra-visual-'+ta.id;
  const native=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value');
  // Other tools can replace the source without firing input (remote reload,
  // Apply Template, journal timestamps, paper annotations).
  function sync(){
    if(enabled&&!writing&&engine.value!==ta.value)engine.value=ta.value;
  }
  function change(value){
    if(!enabled||!ta.isConnected)return;
    if(autoNew){try{localStorage.setItem(pref,'yes');}catch{}autoNew=false;}
    writing=true;
    try{
      native.set.call(ta,value);
      ta.dispatchEvent(new Event('input',{bubbles:true}));
    }finally{writing=false;}
  }
  async function upload(files){
    if(!files.length||uploading||ta.disabled||ta.readOnly)return;
    const before=ta.value;
    uploading=true;toggle.disabled=true;engine.freeze(true);status.textContent='Uploading…';
    try{
      const refs=[];
      for(const item of files){
        if(!/^image\/(png|jpeg|webp|gif)$/.test(item.type))throw Error('Choose a PNG, JPEG, GIF or WebP.');
        refs.push([attachmentSrc(await uploadAttachmentFile(item)),_mdSafeAlt(item.name)]);
      }
      if(!ta.isConnected||before!==ta.value||ta.disabled||ta.readOnly)throw Error('Note changed. Insert image again.');
      engine.freeze(false);
      for(const args of refs)engine.image(...args);
      status.textContent='';
    }catch(err){status.textContent=err.message||'Image upload failed.';}
    finally{uploading=false;toggle.disabled=false;if(ta.isConnected)engine.freeze(ta.disabled||ta.readOnly);}
  }
  function visibility(){
    const active=enabled&&!ta.hidden&&(!wrap||wrap.dataset.mode==='edit');
    root.hidden=!active;bar.hidden=!active;
    ta.classList.toggle('ub-source',active);
    toggle.hidden=!!wrap&&wrap.dataset.mode!=='edit';
    toggle.textContent=enabled?'Markdown':'Rich text';
    toggle.title=enabled?'Switch to Markdown source':'Edit formatted text and move blocks';
    if(format)format.hidden=active;
    if(active)toolbar.hidden=true;
    if(!tools)toolbar.hidden=active;
    if(engine)engine.freeze(ta.disabled||ta.readOnly||uploading);
  }
  function switchTo(on,remember=false){
    if(uploading)return;
    if(on&&!engine){
      engine=UltraBlocks.create(root,{value:ta.value,change,files:upload,label:ta.getAttribute('aria-label')||'Note body',
        pressed:(key,value)=>buttons[key].setAttribute('aria-pressed',String(value))});
      Object.defineProperty(ta,'value',{configurable:true,get(){return native.get.call(this);},set(v){native.set.call(this,v);sync();}});
    }
    enabled=on;
    if(enabled&&tools)tools.querySelector('[aria-expanded=true]')?.click();
    sync();visibility();
    if(remember){
      autoNew=false;
      try{localStorage.setItem(pref,on?'yes':'no');}catch{}
      if(on)engine.focus();else ta.focus();
    }
  }
  ta._visual={
    get active(){return enabled&&!ta.hidden&&(!wrap||wrap.dataset.mode==='edit');},
    focus(){visibility();if(this.active)engine.focus();else ta.focus();},
    selected(){return engine.selected();},
    goto(pos){visibility();engine.goto(pos);},
    insert(text){visibility();if(!uploading)engine.insert(text);},
    upload
  };
  root.addEventListener('blur',()=>{
    if(ta.isConnected&&enabled)ta.dispatchEvent(new Event('blur'));
  });
  ta.addEventListener('input',sync);
  ta.addEventListener('change',sync);
  toggle.onclick=()=>switchTo(!enabled,true);
  tools?.querySelector('[data-find]')?.addEventListener('click',()=>{if(enabled)switchTo(false);},true);
  const observer=new MutationObserver(visibility);
  observer.observe(ta,{attributes:true,attributeFilter:['hidden','disabled','readonly']});
  if(wrap)observer.observe(wrap,{attributes:true,attributeFilter:['data-mode']});
  let prefer=null;
  try{prefer=localStorage.getItem(pref);}catch{}
  let autoNew=prefer===null&&ta.id==='contentBox'&&!ta.value;
  switchTo(autoNew||(prefer==='yes'&&!UltraBlocks.complex(ta.value)));
}
