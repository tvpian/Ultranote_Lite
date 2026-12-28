// Native HTML dialogs live in the app's top layer, including when a Lab
// editor is already open. Escape and dismissal never grant consent.
function showConfirm(message,okText='OK',cancelText='Cancel'){
  return showEditorChoice(message,okText,cancelText).then(value=>value==='ok');
}
function showEditorChoice(message,okText,cancelText,alternative){
  return new Promise(resolve=>{
    const dialog=document.createElement('dialog');
    dialog.className='app-question';
    dialog.setAttribute('aria-labelledby','questionText');
    dialog.innerHTML='<form method="dialog"><p id="questionText"></p><div>'+
      '<button class="btn" id="modalCancel" value="cancel" autofocus></button>'+
      '<button class="btn acc" id="modalOk" value="ok"></button></div></form>';
    dialog.querySelector('p').textContent=message;
    dialog.querySelector('#modalCancel').textContent=cancelText;
    dialog.querySelector('#modalOk').textContent=okText;
    if(alternative){
      const other=document.createElement('button');
      other.className='btn';other.value='other';other.textContent=alternative;
      dialog.querySelector('#modalOk').before(other);
    }
    dialog.onkeydown=ev=>ev.stopPropagation();
    dialog.onclose=()=>{
      dialog.remove();
      resolve(dialog.returnValue);
    };
    document.body.append(dialog);
    dialog.showModal();
  });
}
