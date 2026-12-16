// Shared by the phone chooser and the extension. Dates use the reader's
// timezone, including when the UltraNote server is on a different day.
function studyPicker(select,title){
  const day=(date=new Date())=>new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,10);
  const entry=n=>new Option(n.title||'Untitled',n.id);
  const hint=document.getElementById('latest');
  const update=()=>{
    hint.hidden=!select.selectedOptions[0]?.dataset.latest;
    title.hidden=select.value!=='@new';
    title.required=!title.hidden;
  };
  select.onchange=()=>{
    update();
    if(!title.hidden) title.focus();
  };
  return {
    load(notes){
      const today=day();
      const latest=notes.find(n=>Number.isFinite(Date.parse(n.updatedAt))&&day(new Date(n.updatedAt))===today);
      const daily=notes.find(n=>n.studyDay===today);
      const suggested=latest||daily;
      const first=suggested?entry(suggested):new Option('Today’s study highlights','');
      if(latest) first.dataset.latest='1';
      select.replaceChildren(first,new Option('＋ New Study note…','@new'));
      if(latest&&!daily) select.add(new Option('Today’s study highlights',''));
      const recent=document.createElement('optgroup');
      recent.label='Recent Study notes';
      for(const n of notes) if(n.id!==suggested?.id) recent.append(entry(n));
      if(recent.children.length) select.append(recent);
      select.selectedIndex=0;
      title.value='';
      update();
    },
    fields(){
      if(select.value==='@new'){
        if(!title.value.trim()){
          title.focus();
          throw Error('Enter a title for the new Study note.');
        }
        return {studyTitle:title.value.trim()};
      }
      return select.value?{studyId:select.value}:{};
    },
    created(id,name){
      // The first successful save establishes the destination for the rest
      // of this session, including after a retry or a pause.
      if(!id||!name) return;
      select.add(new Option(name,id),0);
      select.value=id;
      title.value='';
      update();
    }
  };
}
