export {prepareTable,previewMarkdown} from './reading.js';
import {reading,groupAt} from './reading.js';
import {Schema, Slice} from 'prosemirror-model';
import {EditorState,TextSelection} from 'prosemirror-state';
import {EditorView} from 'prosemirror-view';
import {keymap} from 'prosemirror-keymap';
import {history,undo,redo,undoDepth,redoDepth,closeHistory} from 'prosemirror-history';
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
    strong:mark('strong'),em:mark('em'),s:mark('s'),code:mark('code')
  }
});
const {nodes,marks}=schema;
const limits={strong:'**',em:'*',s:'~~',code:'`',link:'['};
const original=new WeakMap(),displaySource=new WeakMap();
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
export function complex(s){return /^\s*<\w+/m.test(s)||s.length>150000;}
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
    else if(token.type==='code_inline')text(token.content,marks.code.create().addToSet(stack));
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
  const decoded=typeof StudyClipboard==='undefined'?value:StudyClipboard.decodeExport(value);
  const source=decoded===value?null:value.split('\n');
  return nodes.doc.create(null,decoded.split('\n').map((line,i)=>{
    const start=line.trimStart().match(/^(`{3,}|~{3,}|\$\$)/)?.[0];
    const literal=!!(fence||start);
    if(start&&!fence&&!(start==='$$'&&line.trim().length>2))fence=start;
    else if(fence&&line.trim()===fence)fence='';
    const block=parseLine(line,literal);
    if(source&&source[i]!==line){
      displaySource.set(block,line);
      original.set(block,source[i]);
    }
    return block;
  }));
}
function el(tag,cls){const e=document.createElement(tag);e.className=cls;return e;}
function kind(prefix){
  return prefix.trim().replace(/^\d+\.$/,'1.').replace(/^[-+*] \[[ xX]\]$/,'- [ ]').replace(/^[-+*]$/,'-');
}
function prefixChange(view,tag){
  const {doc,selection,tr}=view.state;
  const first=selection.$from.index(0),last=Math.min(doc.childCount-1,selection.$to.index(0));
  let remove=true;
  for(let i=first;i<=last;i++)if(kind(doc.child(i).attrs.prefix)!==kind(tag))remove=false;
  doc.forEach((node,pos,i)=>{
    if(i<first||i>last)return;
    if(!remove&&tag==='- [ ] '&&kind(node.attrs.prefix)===kind(tag))return;
    const prefix=remove?'':tag==='1. '?(i-first+1)+'. ':tag;
    tr.setNodeMarkup(pos,null,{prefix});
  });
  view.dispatch(tr);view.focus();
}
// Positions and slots refer to the original document, before any deletion.
// Only parsed heading blocks count. A "# heading" inside a fence is literal.
function levelOf(node){
  const tag=node.attrs.prefix.trim();
  return /^#{1,6}$/.test(tag)?tag.length:0;
}
function movingRange(doc,from){
  const group=groupAt(doc,from);
  if(group)return {from:group.start,end:group.end,level:0};
  const level=levelOf(doc.child(from));
  let end=from+1;
  if(level)while(end<doc.childCount){
    const next=levelOf(doc.child(end));
    if(next&&next<=level)break;
    end++;
  }
  return {from,end,level};
}
function move(view,{from,end},slot){
  const {doc,tr}=view.state;
  if(!view.editable||slot<0||slot>doc.childCount||(slot>=from&&slot<=end))return false;
  const start=doc.content.cutByIndex(0,from).size;
  const content=doc.content.cutByIndex(from,end);
  const dest=doc.content.cutByIndex(0,slot).size-(slot>end?content.size:0);
  closeHistory(tr).delete(start,start+content.size).insert(dest,content);
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc,dest+1)).scrollIntoView());
  view.focus();
  return true;
}
function step(view,dir){
  const {doc,selection}=view.state;
  const range=movingRange(doc,selection.$from.index(0));
  const {from,end,level}=range;
  if(!level){
    const neighbor=groupAt(doc,dir<0?from-1:end);
    return move(view,range,dir<0?(neighbor?.start??from-1):(neighbor?.end??end+1));
  }
  // Keyboard moves swap siblings without crossing the parent heading.
  if(dir>0){
    if(end<doc.childCount&&levelOf(doc.child(end))===level)
      move(view,range,movingRange(doc,end).end);
  }else{
    for(let i=from-1;i>=0;i--){
      const prev=levelOf(doc.child(i));
      if(!prev||prev>level)continue;
      if(prev===level)move(view,range,i);
      break;
    }
  }
  return true;
}
function blockView(node,view,pos){
  const prefix=node.attrs.prefix.trim(),heading=levelOf(node);
  const dom=el('div','ub-block'),contentDOM=el(heading?'h'+prefix.length:'div','ub-body');
  const grip=el('button','ub-grip');
  grip.type='button';grip.contentEditable='false';grip.title=heading?'Move entire section · Alt + ↑ or ↓':'Drag to move · Alt + ↑ or ↓';
  grip.setAttribute('aria-label',heading?'Move section':'Move block');grip.tabIndex=-1;
  dom.append(grip);
  if(prefix)dom.style.marginInlineStart=Math.min(8,node.attrs.prefix.search(/\S/))+'ch';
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
    const range=movingRange(doc,from);
    const blocks=Array.from(view.dom.children);
    const moving=blocks.slice(range.from,range.end);
    // Show only valid drop boundaries. Dropping on a peer heading swaps
    // past its whole section, rather than splitting its body in two.
    const stops=[];
    doc.forEach((child,_,i)=>{
      const depth=levelOf(child);
      const group=groupAt(doc,i);
      if(group&&i!==group.start)return;
      if(!heading||(depth&&depth<=heading))stops.push(i);
    });
    let target,slot=from,frame,y=e.clientY;
    const paint=()=>{
      if(view.isDestroyed||view.state.doc!==doc||!grip.isConnected)return stop();
      const rect=view.dom.getBoundingClientRect();
      const before=view.dom.scrollTop;
      if(y<rect.top+24)view.dom.scrollTop-=12;
      else if(y>rect.bottom-24)view.dom.scrollTop+=12;
      if(before!==view.dom.scrollTop)frame=requestAnimationFrame(paint);
      // Binary search keeps long notes responsive while scrolling.
      let lo=0,hi=stops.length;
      while(lo<hi){
        const mid=(lo+hi)>>1,i=stops[mid],r=blocks[i].getBoundingClientRect();
        const edge=heading?(i<from?blocks[stops[mid+1]].getBoundingClientRect().top:r.top):r.top+r.height/2;
        if(y<edge)hi=mid;else lo=mid+1;
      }
      slot=stops[lo]??blocks.length;
      target?.classList.remove('ub-above','ub-below');
      if(slot>=from&&slot<=range.end)return;
      target=blocks[slot]||blocks.at(-1);
      target.classList.add(slot===blocks.length?'ub-below':'ub-above');
    };
    const stop=()=>{
      cancelAnimationFrame(frame);
      target?.classList.remove('ub-above','ub-below');
      for(const line of moving)line.classList.remove('ub-moving');
      grip.onpointermove=grip.onpointerup=grip.onlostpointercapture=grip.onpointercancel=null;
    };
    grip.onpointermove=ev=>{
      if(!frame)for(const line of moving)line.classList.add('ub-moving');
      y=ev.clientY;
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(paint);
    };
    grip.onlostpointercapture=grip.onpointercancel=stop;
    grip.onpointerup=ev=>{
      cancelAnimationFrame(frame);
      if(frame){y=ev.clientY;paint();}
      stop();
      if(!view.isDestroyed&&view.state.doc===doc)move(view,range,slot);
    };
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
    'Alt-ArrowUp':()=>step(view,-1),
    'Alt-ArrowDown':()=>step(view,1),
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
  function state(value){return EditorState.create({doc:parse(value),plugins:[reading(n=>displaySource.get(n)??original.get(n)??lineText(n)),history(),keymap(keys),keymap(baseKeymap)]});}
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
      if(busy&&tr.docChanged)return;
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
        const data=e.clipboardData;
        const text=typeof StudyClipboard==='undefined'?data.getData('text/plain'):StudyClipboard.editor(data,plain);
        if(data.files.length&&!(text&&/<table[\s>]/i.test(data.getData('text/html'))))options.files([...data.files]);
        else{
          if(text&&safe(text)&&!view.state.selection.empty&&!/\s/.test(text)&&!plain)link(text);
          else if(text){
            const {$from,$to}=view.state.selection;
            const structured=/^(?:#{1,6} |\$\$|```|~~~|\|.+\||[-*] |\d+\. )/.test(text)&&text.includes('\n');
            const before=structured&&$from.parentOffset?'\n':'';
            // Give the caret a visible paragraph after a rendered final block.
            const atEnd=$to.pos===view.state.doc.content.size-1;
            const endsBlock=!plain&&/(?:^|\n)(?:\$\$|`{3,}|~{3,}|---|\|[^\n]+\|)[ \t]*$/.test(text);
            const after=(structured&&$to.parentOffset<$to.parent.content.size)||(endsBlock&&atEnd)?'\n':'';
            view.dispatch(closeHistory(view.state.tr));
            insert(before+text+after);
            view.dispatch(closeHistory(view.state.tr));
          }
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
    for(const [name,tag] of Object.entries(prefixes)){
      options.pressed?.(name,kind(doc.child(selection.$from.index(0)).attrs.prefix)===kind(tag));
    }
    options.pressed?.('link',selection.empty?!!linkRange().href:doc.rangeHasMark(selection.from,selection.to,marks.link));
    options.history?.(undoDepth(view.state)>0,redoDepth(view.state)>0);
    root.classList.toggle('ub-empty',doc.childCount===1&&!doc.firstChild.content.size&&!doc.firstChild.attrs.prefix);
  }
  function insert(text){
    const doc=parse(text.replace(/\r\n?/g,'\n'));
    const depth=doc.firstChild.attrs.prefix?0:1;
    view.dispatch(view.state.tr.replaceSelection(new Slice(doc.content,depth,depth)).scrollIntoView());
    view.focus();
  }
  function linkRange(){
    const {from,to,$from}=view.state.selection;
    if(!$from.parent.inlineContent)return {from,to};
    const ranges=[];
    $from.parent.forEach((node,offset)=>{
      const href=marks.link.isInSet(node.marks)?.attrs.href;
      if(!href)return;
      const start=$from.start()+offset,last=ranges.at(-1);
      if(last?.to===start&&last.href===href)last.to+=node.nodeSize;
      else ranges.push({from:start,to:start+node.nodeSize,href});
    });
    return ranges.find(r=>r.from<=from&&to<=r.to)||{from,to};
  }
  function link(url){
    if(busy)return false;
    const {from,to}=linkRange(),{tr}=view.state;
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
    freeze(on){busy=on;view.setProps({editable:()=>!busy});refresh();},
    applyTemplate(text,append){
      if(busy)return;
      const {doc,tr}=view.state;
      const fragment=parse((append?'\n':'')+text).content;
      closeHistory(tr).replaceWith(append?doc.content.size:0,doc.content.size,fragment);
      view.dispatch(tr.setSelection(TextSelection.atEnd(tr.doc)).scrollIntoView());
      view.dispatch(closeHistory(view.state.tr));
      view.focus();
    },
    get linkHref(){return linkRange().href||'';},
    matches(term){
      const matches=[],{doc}=view.state;
      if(term&&!term.includes('\ufffc'))doc.forEach((block,pos)=>{
        const text=block.textBetween(0,block.content.size,'','\ufffc');
        for(let i=text.indexOf(term);i>=0;i=text.indexOf(term,i+term.length)){
          matches.push({doc,from:pos+1+i,to:pos+1+i+term.length});
        }
      });
      return matches;
    },
    selectMatch({doc,from,to}){
      if(doc!==view.state.doc)return;
      view.dispatch(view.state.tr.setSelection(TextSelection.create(doc,from,to)).scrollIntoView());
      view.focus();
    },
    replaceMatches(matches,text){
      if(busy||!matches.length||matches.some(m=>m.doc!==view.state.doc))return;
      const tr=closeHistory(view.state.tr);
      for(const {from,to} of [...matches].reverse())tr.insertText(text,from,to);
      view.dispatch(tr.scrollIntoView());
      view.dispatch(closeHistory(view.state.tr));
      view.focus();
    },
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
