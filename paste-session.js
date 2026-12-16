// Served only in UltraNote's /clip window. Capture a deliberate paste, never
// poll the desktop clipboard or infer the PDF source from the launching tab.
function setupPasteSession(){
  const select=$('target'), title=$('studyTitle'), field=$('passage');
  const picker=studyPicker(select,title);
  const heading=document.querySelector('h1');
  const direct=!source;
  let target, count=0, loaded=false, loading=false, reading=false;

  async function open(){
    $('quick').hidden=true;
    $('pastes').hidden=false;
    $('backToPage').hidden=direct;
    $('close').textContent=direct?'Done':'Close';
    heading.textContent='Paste session';
    status('');
    if(loaded) return select.focus();
    status('Finding Study notes…');
    if(loading) return;
    loading=true;
    try{
      const response=await fetch('/api/study-notes',{cache:'no-store',signal:AbortSignal.timeout(8000)});
      if(!response.ok) throw Error();
      picker.load((await response.json()).notes);
      if(!$('pastes').hidden) status('');
    }catch{
      picker.load([]);
      if(!$('pastes').hidden) status('Recent notes unavailable. Choose today’s note or a new title.',true);
    }
    if(source) select.add(new Option('This page · '+$('headline').value,'@page'),1);
    loading=false;
    loaded=true;
    select.disabled=$('beginPastes').disabled=false;
    if(!$('pastes').hidden) select.focus();
  }

  function choose(){
    target=null;
    count=0;
    field.value='';
    $('pasteLive').hidden=true;
    $('pickNote').hidden=false;
    status('');
    select.focus();
  }

  function begin(){
    if(!loaded) return;
    try{
      target=select.value==='@page'?{page:true}:picker.fields();
    }catch(error){return status(error.message,true);}
    $('destination').textContent=target.studyTitle||select.selectedOptions[0].text;
    $('pickNote').hidden=true;
    $('pasteLive').hidden=false;
    $('readOnce').hidden=!navigator.clipboard?.readText;
    field.placeholder='Paste a highlight here · '+(/Mac|iPhone|iPad/.test(navigator.platform)?'⌘V':'Ctrl+V');
    status('');
    field.focus();
  }

  function append(value){
    if(!target||busy||pending||reading) return;
    const text=value.trim();
    if(!text) return status('Copy a text passage first.',true);
    if(text.length>100000) return status('Paste up to 100,000 characters at a time.',true);
    field.value=text;
    if(target.page){
      const payload=request('note');
      payload.clip.note=text;
      save(payload);
    }else{
      save({...captureRequest('study'),...target,text});
    }
  }

  function saved(result){
    if(result.studyId){
      picker.created(result.studyId,target.studyTitle);
      // Pin even the daily fallback to the first note across midnight.
      target={studyId:result.studyId};
    }
    field.value='';
    count++;
    status('✓ '+count+(count===1?' highlight saved':' highlights saved'));
  }

  $('pasteSession').hidden=direct;
  $('pasteSession').onclick=open;
  $('backToPage').onclick=()=>{
    $('pastes').hidden=true;
    $('quick').hidden=false;
    $('close').textContent='Cancel';
    heading.textContent='Save to UltraNote';
    status('');
  };
  $('beginPastes').onclick=begin;
  title.oninput=()=>status('');
  select.addEventListener('change',()=>status(''));
  title.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing) begin();};
  $('changeNote').onclick=choose;
  field.onbeforeinput=e=>e.preventDefault();
  field.onpaste=e=>{
    e.preventDefault();
    append(e.clipboardData.getData('text/plain'));
  };
  $('readOnce').onclick=async()=>{
    if(!target||busy||pending||reading) return;
    reading=true;
    $('close').disabled=$('changeNote').disabled=$('readOnce').disabled=true;
    let text;
    try{text=await navigator.clipboard.readText();}
    catch{status('Clipboard unavailable. Paste into the box instead.',true);}
    finally{
      reading=false;
      $('close').disabled=$('changeNote').disabled=$('readOnce').disabled=false;
      field.focus();
    }
    if(text!==undefined) append(text);
  };
  if(direct) $('close').onclick=()=>{
    if(pending){
      pending=null;
      $('login').hidden=$('retry').hidden=true;
      lock(false);
      choose();
      return status('Last save unconfirmed. Check the note in Vault before pasting again.',true);
    }
    if(target) choose();
    else location.assign('/');
  };
  return {open,saved,get active(){return !!target;}};
}
