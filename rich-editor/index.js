import {Schema, Fragment, Slice} from 'prosemirror-model';
import {EditorState,TextSelection} from 'prosemirror-state';
import {EditorView} from 'prosemirror-view';
import {keymap} from 'prosemirror-keymap';
import {history,undo,redo,closeHistory} from 'prosemirror-history';
import {baseKeymap,toggleMark} from 'prosemirror-commands';
import MarkdownIt from 'markdown-it';

const md=new MarkdownIt('zero').enable(['emphasis','strikethrough','backticks','link','image','balance_pairs']);
export const local=/^\/api\/attachments\/[\w-]{4,128}$/;
function safe(url){
  try{const u=new URL(url);return /^https?:$/.test(u.protocol)&&!u.username&&!u.password;}catch{return false;}
}
const mark=tag=>({toDOM:()=>[tag,0],parseDOM:[{tag}]});
const schema=new Schema({
  nodes:{
    doc:{content:'block+'},
    block:{content:'inline*',group:'block',attrs:{prefix:{default:''}},parseDOM:[{tag:'div'},{tag:'p'}],toDOM:()=>['p',0]},
    text:{group:'inline'},
    image:{inline:true,group:'inline',atom:true,draggable:false,attrs:{src:{},alt:{}},
      toDOM:n=>['img',{src:n.attrs.src,alt:n.attrs.alt}]}
  },
  marks:{
    link:{attrs:{href:{}},inclusive:false,toDOM:m=>['a',{href:m.attrs.href,rel:'noopener noreferrer'},0]},
    strong:mark('strong'),em:mark('em'),s:mark('s'),code:{...mark('code'),excludes:'_'}
  }
});
const {nodes,marks}=schema;
const limits={strong:'**',em:'*',s:'~~',code:'`',link:'['};
const original=new WeakMap();
function lineText(block){
  let out=block.attrs.prefix,open=[];
  function sync(next){
    next=[...open.filter(m=>m.isInSet(next)),...next.filter(m=>!m.isInSet(open))];
    let keep=0;
    while(keep<open.length&&keep<next.length&&open[keep].eq(next[keep]))keep++;
    for(let i=open.length-1;i>=keep;i--){
      const m=open[i];
      out+=m.type===marks.link?']('+m.attrs.href+')':limits[m.type.name];
    }
    for(const m of next.slice(keep))out+=limits[m.type.name];
    open=next;
  }
  block.forEach(n=>{
    sync(n.marks);
    out+=n.isText?n.text:'!['+n.attrs.alt+']('+n.attrs.src+')';
  });
  sync([]);
  return out;
}
function read(doc){
  const lines=[];
  doc.forEach(block=>lines.push(original.get(block)??lineText(block)));
  return lines.join('\n');
}
export function complex(s){return /^(?:\s*(?:```|~~~|\|.*\||\$\$|<\w+|---$))/m.test(s)||s.length>150000;}
function parseLine(raw,literal){
  const prefix=literal?'':raw.match(/^(?:#{1,6} |>|\s*(?:[-+*] (?:\[[ xX]\] )?|\d+\. ))/)?.[0]||'';
  const value=raw.slice(prefix.length),parts=[];
  let stack=[];
  const text=(s,styles=stack)=>{if(s)parts.push(schema.text(s,styles));};
  if(literal||!/[\[*~_`]/.test(value))text(value);
  else for(const token of md.parseInline(value,{})[0].children){
    const kind=token.type.replace(/_(open|close)$/,'');
    const href=token.attrGet('href');
    if(token.type==='text')text(token.content);
    else if(token.type==='code_inline')text(token.content,[marks.code.create()]);
    else if(token.type==='image'&&local.test(token.attrGet('src'))){
      parts.push(nodes.image.create({src:token.attrGet('src'),alt:token.content}));
    }else if(token.nesting===1&&marks[kind]&&(kind!=='link'||safe(href))){
      stack=marks[kind].create({href}).addToSet(stack);
    }else if(token.nesting===-1)stack=stack.filter(m=>m.type!==marks[kind]);
  }
  let block=nodes.block.create({prefix},parts);
  // An unfamiliar construct is editable literal text. Do not normalize a
  // user's syntax just because another paragraph changed.
  if(lineText(block)!==raw)block=nodes.block.create({prefix},value?schema.text(value):null);
  original.set(block,raw);
  return block;
}
function parse(value){
  let fence='';
  return nodes.doc.create(null,value.split('\n').map(line=>{
    const start=line.trimStart().match(/^(`{3,}|~{3,}|\$\$)/)?.[0];
    const literal=!!(fence||start);
    if(start&&!fence)fence=start;
    else if(fence&&line.trim()===fence)fence='';
    return parseLine(line,literal);
  }));
}
function el(tag,cls){const e=document.createElement(tag);e.className=cls;return e;}
function prefixChange(view,tag){
  const {doc,selection,tr}=view.state;
  const first=selection.$from.index(0),last=selection.$to.index(0);
  const remove=doc.child(first).attrs.prefix.trim()===tag.trim();
  doc.forEach((node,pos,i)=>{
    if(i<first||i>last)return;
    const prefix=remove?'':tag==='1. '?(i-first+1)+'. ':tag;
    tr.setNodeMarkup(pos,null,{prefix});
  });
  view.dispatch(tr);view.focus();
}
function move(view,from,to){
  const {doc,tr}=view.state;
  if(from===to||to<0||to>=doc.childCount||from<0||from>=doc.childCount)return false;
  const items=Array.from({length:doc.childCount},(_,i)=>doc.child(i));
  items.splice(to,0,...items.splice(from,1));
  const start=items.slice(0,to).reduce((sum,n)=>sum+n.nodeSize,0);
  closeHistory(tr).replaceWith(0,doc.content.size,Fragment.fromArray(items));
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc,start+1)).scrollIntoView());
  view.focus();return true;
}
function blockView(node,view,pos){
  const prefix=node.attrs.prefix.trim(),heading=/^#{1,6}$/.test(prefix);
  const dom=el('div','ub-block'),contentDOM=el(heading?'h'+prefix.length:'div','ub-body');
  const grip=el('button','ub-grip');
  grip.type='button';grip.contentEditable='false';grip.title='Drag to move · Alt + ↑ or ↓';
  grip.setAttribute('aria-label','Move block');grip.tabIndex=-1;
  dom.append(grip);
  if(prefix&&!heading){
    const task=/\[[ xX]\]/.test(prefix);
    const bullet=el(task?'button':'span','ub-bullet');
    bullet.contentEditable='false';
    if(task){
      const done=/\[x\]/i.test(prefix);
      bullet.type='button';bullet.setAttribute('role','checkbox');bullet.setAttribute('aria-checked',String(done));
      bullet.setAttribute('aria-label','Complete task');
      bullet.onclick=()=>{if(view.editable)view.dispatch(view.state.tr.setNodeMarkup(pos(),null,{prefix:node.attrs.prefix.replace(/\[.\]/,done?'[ ]':'[x]')}));};
    }else if(prefix==='>')dom.classList.add('ub-quote');
    else bullet.dataset.label=/^\d/.test(prefix)?prefix:'•';
    dom.append(bullet);
  }
  dom.append(contentDOM);
  grip.onpointerdown=e=>{
    if(!view.editable||e.button!==0)return;
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    const doc=view.state.doc,from=doc.resolve(pos()).index(0);
    let target,to=from;
    const reset=()=>{target?.classList.remove('ub-above','ub-below');dom.classList.remove('ub-moving');};
    grip.onpointermove=ev=>{
      reset();
      const rect=view.dom.getBoundingClientRect();
      if(ev.clientY<rect.top+24)view.dom.scrollTop-=14;
      if(ev.clientY>rect.bottom-24)view.dom.scrollTop+=14;
      const blocks=Array.from(view.dom.children);
      let slot=blocks.findIndex(b=>{const r=b.getBoundingClientRect();return ev.clientY<r.top+r.height/2;});
      if(slot<0)slot=blocks.length;
      to=slot>from?slot-1:slot;
      target=blocks[slot]||blocks.at(-1);
      target.classList.add(slot===blocks.length?'ub-below':'ub-above');
      dom.classList.add('ub-moving');
    };
    const stop=()=>{reset();grip.onpointermove=grip.onpointerup=grip.onlostpointercapture=null;};
    grip.onlostpointercapture=stop;
    grip.onpointerup=()=>{stop();if(view.state.doc===doc)move(view,from,to);};
  };
  return {dom,contentDOM,stopEvent:e=>!contentDOM.contains(e.target),ignoreMutation:m=>m.type!=='selection'&&!contentDOM.contains(m.target)};
}
export function create(root,options){
  let busy=false;
  const observer=new MutationObserver(()=>{
    if(!root.isConnected){observer.disconnect();view.destroy();}
  });
  observer.observe(document.body,{childList:true,subtree:true});
  const actions={bold:'strong',italic:'em',strike:'s',code:'code'};
  const prefixes={heading:'## ',bullet:'- ',number:'1. ',task:'- [ ] ',quote:'> '};
  const keys={
    'Mod-z':undo,'Mod-y':redo,'Shift-Mod-z':redo,
    'Mod-b':toggleMark(marks.strong),'Mod-i':toggleMark(marks.em),
    'Alt-ArrowUp':s=>move(view,s.selection.$from.index(0),s.selection.$from.index(0)-1),
    'Alt-ArrowDown':s=>move(view,s.selection.$from.index(0),s.selection.$from.index(0)+1),
    Enter:(state,dispatch)=>{
      const {$from,empty}=state.selection,p=$from.parent.attrs.prefix;
      if(!empty||!p)return false;
      if(!$from.parent.content.size){
        dispatch(state.tr.setNodeMarkup($from.before(),null,{prefix:''}));return true;
      }
      const prefix=/^#/.test(p)?'':p.replace(/\[x\]/i,'[ ]').replace(/\d+\./,v=>(parseInt(v)+1)+'.');
      dispatch(state.tr.split($from.pos,1,[{type:nodes.block,attrs:{prefix}}]).scrollIntoView());
      return true;
    }
  };
  for(const [k,p] of Object.entries({'Mod-Shift-7':'1. ','Mod-Shift-8':'- ','Mod-Shift-9':'- [ ] ','Mod-Alt-1':'# ','Mod-Alt-2':'## ','Mod-Alt-3':'### '})){
    keys[k]=()=>{prefixChange(view,p);return true;};
  }
  function state(value){return EditorState.create({doc:parse(value),plugins:[history(),keymap(keys),keymap(baseKeymap)]});}
  const view=new EditorView({mount:root},{
    state:state(options.value||''),editable:()=>!busy,
    attributes:{class:'ub-doc',role:'textbox','aria-multiline':'true','aria-label':options.label||'Note body'},
    nodeViews:{block:blockView,image:node=>{
      const img=options.figure?options.figure(node.attrs.src,node.attrs.alt):document.createElement('img');
      if(!options.figure){img.alt=node.attrs.alt;img.src=node.attrs.src;}
      img.draggable=false;
      return {dom:img};
    }},
    dispatchTransaction(tr){
      view.updateState(view.state.apply(tr));
      if(tr.docChanged)options.change(read(view.state.doc));
      refresh();
    },
    handleDOMEvents:{
      // Dictation and mobile keyboards may send several lines in one
      // beforeinput. Letting Chrome split a nested node view drops its tail.
      beforeinput(_,e){
        if(!e.cancelable||e.isComposing||busy)return false;
        if(e.inputType==='insertText'&&/[\n\r]/.test(e.data)){
          e.preventDefault();insert(e.data);return true;
        }
        if(e.inputType==='insertParagraph'||e.inputType==='insertLineBreak'){
          e.preventDefault();
          if(!keys.Enter(view.state,view.dispatch))baseKeymap.Enter(view.state,view.dispatch,view);
          return true;
        }
        return false;
      },
      paste(_,e){
        e.preventDefault();
        if(e.clipboardData.files.length)options.files([...e.clipboardData.files]);
        else{
          const text=e.clipboardData.getData('text/plain');
          if(text&&safe(text)&&!view.state.selection.empty&&!/\s/.test(text)&&!plain)link(text);
          else if(text)insert(text);
        }
        return true;
      },
      keydown(_,e){if(e.shiftKey&&e.key.toLowerCase()==='v'){plain=true;setTimeout(()=>plain=false,0);}return false;},
      dragstart(_,e){e.preventDefault();return true;},
      dragover(_,e){e.preventDefault();return true;},
      drop(_,e){
        e.preventDefault();
        const at=view.posAtCoords({left:e.clientX,top:e.clientY});
        if(at)view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(at.pos))));
        if(e.dataTransfer.files.length)options.files([...e.dataTransfer.files]);
        else if(e.dataTransfer.getData('text/plain'))insert(e.dataTransfer.getData('text/plain'));
        return true;
      }
    }
  });
  let plain=false;
  function refresh(){
    const {selection,storedMarks,doc}=view.state;
    const active=storedMarks||selection.$from.marks();
    for(const [name,type] of Object.entries(actions)){
      const m=marks[type];
      options.pressed?.(name,selection.empty?!!m.isInSet(active):doc.rangeHasMark(selection.from,selection.to,m));
    }
    root.classList.toggle('ub-empty',doc.childCount===1&&!doc.firstChild.content.size&&!doc.firstChild.attrs.prefix);
  }
  function insert(text){
    const doc=parse(text.replace(/\r\n?/g,'\n'));
    const depth=doc.firstChild.attrs.prefix?0:1;
    view.dispatch(view.state.tr.replaceSelection(new Slice(doc.content,depth,depth)).scrollIntoView());
    view.focus();
  }
  function link(url){
    const {selection:{from,to},tr}=view.state;
    if(!url){view.dispatch(tr.removeMark(from,to,marks.link));}
    else{
      if(!safe(url))return false;
      const href=new URL(url).href.replace(/\(/g,'%28').replace(/\)/g,'%29');
      const m=marks.link.create({href});
      if(from===to)tr.replaceSelectionWith(schema.text(new URL(url).hostname,[m]),false);
      else tr.addMark(from,to,m);
      view.dispatch(tr);
    }
    view.focus();return true;
  }
  refresh();
  return {
    get value(){return read(view.state.doc);},
    selected(){
      const {doc,selection:{from,to}}=view.state;
      return doc.textBetween(from,to,'\n');
    },
    goto(offset){
      let start=0,remaining=offset;
      const {doc,tr}=view.state;
      for(let i=0;i<doc.childCount;i++){
        const b=doc.child(i),size=lineText(b).length;
        if(remaining<=size||i===doc.childCount-1){
          const inner=Math.max(0,Math.min(b.content.size,remaining-b.attrs.prefix.length));
          view.dispatch(tr.setSelection(TextSelection.create(doc,start+1+inner)).scrollIntoView());
          view.focus();return;
        }
        start+=b.nodeSize;remaining-=size+1;
      }
    },
    set value(v){view.updateState(state(v));refresh();},
    focus:()=>view.focus(),destroy:()=>{observer.disconnect();view.destroy();},
    freeze(on){busy=on;view.setProps({editable:()=>!busy});},
    insert,link,
    image(src,alt='Image'){
      if(!local.test(src))throw Error('Invalid image reference');
      const node=nodes.image.create({src,alt:alt.replace(/[\[\]\r\n]/g,' ')});
      // A file picker can leave a stale selection spanning the entire note.
      // Insert after it. Never replace existing prose with an image.
      const at=view.state.selection.to;
      const tr=view.state.tr.insert(at,node);
      view.dispatch(tr.setSelection(TextSelection.create(tr.doc,at+1)).scrollIntoView());
      view.focus();
    },
    command(name){
      if(busy)return;
      if(actions[name])toggleMark(marks[actions[name]])(view.state,view.dispatch);
      if(prefixes[name])prefixChange(view,prefixes[name]);
      if(name==='undo')undo(view.state,view.dispatch);
      if(name==='redo')redo(view.state,view.dispatch);
      view.focus();
    }
  };
}
