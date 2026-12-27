'use strict';
// Shared by UltraNote and the unpacked Chrome sidebar. No network or storage.
const MD_TOOLBAR_ACTIONS = [
  {label:'B',       before:'**',      after:'**',     ph:'bold text',    title:'Bold'},
  {label:'I',       before:'*',       after:'*',      ph:'italic text',  title:'Italic'},
  {label:'~~',      before:'~~',      after:'~~',     ph:'strikethrough',title:'Strikethrough'},
  {label:'H1',      before:'\n# ',    after:'',       ph:'Heading',      title:'Heading 1'},
  {label:'H2',      before:'\n## ',   after:'',       ph:'Heading',      title:'Heading 2'},
  {label:'H3',      before:'\n### ',  after:'',       ph:'Heading',      title:'Heading 3'},
  {label:'`code`',  before:'`',       after:'`',      ph:'code',         title:'Inline code'},
  {label:'```',     before:'\n```\n', after:'\n```',  ph:'code here',    title:'Code block'},
  {label:'>',       before:'\n> ',    after:'',       ph:'quoted text',  title:'Blockquote'},
  {label:'\u2022 List',before:'\n- ', after:'',       ph:'item',         title:'Bullet list'},
  {label:'1. List', before:'\n1. ',   after:'',       ph:'item',         title:'Numbered list'},
  {label:'[link]',  before:'[',       after:'](url)', ph:'link text',    title:'Link'},
  {label:'[[w]]',   before:'[[',      after:']]',     ph:'Note Title',   title:'Wiki link to another note'},
  {label:'$x$',     before:'$',       after:'$',      ph:'a^2+b^2=c^2',  title:'Inline math (KaTeX)'},
  {label:'$$',      before:'\n$$\n',  after:'\n$$\n', ph:'\\int_0^1 x\\,dx', title:'Block math (KaTeX)'},
  {label:'\u25A6',  before:'\n| Col 1 | Col 2 | Col 3 |\n| :--- | :---: | ---: |\n| a | b | c |\n', after:'', ph:'', title:'Table'},
  {label:'[ ]',     before:'\n- [ ] ', after:'',      ph:'task',         title:'Task list item'},
  {label:'flow',    before:'\n```mermaid\nflowchart LR\n  A --> B\n', after:'\n```\n', ph:'', title:'Mermaid diagram'},
  {label:'\u2014',  before:'\n---\n', after:'',       ph:'',             title:'Horizontal rule'},
];
function insertMd(ta, before, after, ph){
  let s=ta.selectionStart,e=ta.selectionEnd;
  const value=ta.value;
  let text=value.slice(s,e), start=0,end=0;
  if(/^\n(?:#{1,3}|>|-|1\.|- \[ \]) $/.test(before)){
    // Transform whole lines. A trailing newline belongs to the selection,
    // but the next line does not.
    s=value.slice(0,s).lastIndexOf('\n')+1;
    if(e>s && value[e-1]==='\n') e--;
    e=value.indexOf('\n',e);
    if(e<0)e=value.length;
    const mark=before.slice(1), lines=value.slice(s,e).split('\n');
    const prefix=mark==='1. '?/^\d+\. /:mark==='- '?/^- (?!\[[ xX]\] )/:null;
    const remove=lines.every(line=>prefix?prefix.test(line.trimStart()):line.trimStart().startsWith(mark));
    text=lines.map((line,i)=>{
      const body=line.trimStart(), indent=line.slice(0,line.length-body.length);
      if(remove)return indent+(prefix?body.replace(prefix,''):body.slice(mark.length));
      const tag=mark==='1. '?(i+1)+'. ':mark;
      if(!body && lines.length>1)return line;
      const clean=mark==='> '?body:body.replace(/^(?:#{1,6} |[-+*] (?:\[[ xX]\] )?|\d+\. )/,'');
      return indent+tag+(clean||ph);
    }).join('\n');
    end=text.length;
    if(!value.slice(s,e).trim())start=end-ph.length;
  }else if(text && before===after && before && value.slice(0,s).endsWith(before) && value.startsWith(after,e)){
    s-=before.length;e+=after.length;end=text.length;
  }else{
    if(before.startsWith('\n')&&(!s||value[s-1]==='\n'))before=before.slice(1);
    start=before.length;end=start+(text||ph).length;
    if(text&&after==='](url)'){start=end+2;end=start+3;}
    text=before+(text||ph)+after;
  }
  ta.focus({preventScroll:true});
  ta.setSelectionRange(s,e);
  let ok=false;
  try{ok=document.execCommand('insertText',false,text);}catch{}
  if(!ok)ta.setRangeText(text,s,e,'end');
  ta.setSelectionRange(s+start,s+end);
  if(!ok)ta.dispatchEvent(new Event('input',{bubbles:true}));
}


function markdownShortcut(ev){
  if(ev.defaultPrevented||ev.isComposing||!(ev.ctrlKey||ev.metaKey))return;
  const key=ev.code.startsWith('Digit')?ev.code.slice(5):ev.key.toLowerCase();
  const index={b:0,i:1,'1':3,'2':4,'3':5,'7':10,'8':9,'9':16}[key];
  if(index==null||ev.altKey!==(index>=3&&index<=5)||ev.shiftKey!==(index>=9))return;
  return index;
}

// Dialogs intercept key events before the document's editor handler.
function formatEditorKey(event,field){
  if(event.target!==field||field.disabled||field.readOnly)return;
  const index=markdownShortcut(event);
  if(index==null)return;
  event.preventDefault();
  const {before,after,ph}=MD_TOOLBAR_ACTIONS[index];
  insertMd(field,before,after,ph);
}
