'use strict';
// Preserve untouched Markdown exactly. Never assign note text to innerHTML.
const NoteFormat=(()=>{
  const originals=new WeakMap();
  const local=/^\/api\/attachments\/[a-zA-Z0-9_-]{4,64}$/;
  const token=/!\[([^\]\n]*)\]\((\/api\/attachments\/[\w-]{4,64})\)|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|`([^`\n]+)`/g;
  function inline(parent,source,image){
    let last=0;
    for(const m of source.matchAll(token)){
      parent.append(source.slice(last,m.index));
      let element;
      if(m[2]) element=image(m[2],m[1]);
      else {
        element=document.createElement(m[4]?'a':m[5]?'strong':m[6]?'em':'code');
        element.textContent=m[3]||m[5]||m[6]||m[7];
        if(m[4]) element.setAttribute('href',m[4]);
      }
      parent.append(element);
      last=m.index+m[0].length;
    }
    parent.append(source.slice(last));
  }
  function render(root,source,image){
    root.replaceChildren();
    if(!source) return;
    for(const raw of source.split('\n')){
      const heading=raw.match(/^(#{1,3}) /);
      const line=document.createElement(heading?'h'+heading[1].length:'div');
      if(raw) inline(line,raw.slice(heading?.[0].length||0),image);
      else line.append(document.createElement('br'));
      originals.set(line,{raw,signature:serialize(line)});
      root.append(line);
    }
  }
  function serialize(n){
    if(n.nodeType===3) return n.nodeValue.replace(/\u00a0/g,' ');
    const tag=n.tagName;
    if(tag==='BR') return '\n';
    if(tag==='IMG'){
      const path=n.dataset.path;
      return local.test(path)?'!['+n.alt.replace(/[\[\]]/g,'')+']('+path+')':'';
    }
    const value=children(n);
    if(!value) return '';
    if(tag==='B'||tag==='STRONG') return '**'+value+'**';
    if(tag==='I'||tag==='EM') return '*'+value+'*';
    if(tag==='CODE') return '`'+value+'`';
    if(tag==='A'&&/^https?:\/\//.test(n.getAttribute('href'))) return '['+value+']('+n.getAttribute('href')+')';
    if(/^H[1-6]$/.test(tag)) return '#'.repeat(Number(tag[1]))+' '+value;
    if(tag==='LI') return (n.parentNode.tagName==='OL'?Array.from(n.parentNode.children).indexOf(n)+1+'. ':'- ')+value;
    return value;
  }
  function children(n){
    if(n.childNodes.length===1&&n.firstChild.tagName==='BR') return '';
    let result='',prevBlock=false,i=0;
    for(const node of n.childNodes){
      const block=/^(DIV|P|H[1-6]|OL|UL|LI|BLOCKQUOTE|PRE)$/.test(node.tagName);
      if(i++&&(block||prevBlock)) result+='\n';
      const current=serialize(node),orig=originals.get(node);
      result+=orig&&orig.signature===current?orig.raw:current;
      prevBlock=block;
    }
    return result;
  }
  // Complex Markdown opens in source mode so code and table syntax is visible.
  const complex=s=>/^(?:\s*(?:```|~~~|\|.*\||\$\$|<\w+))/m.test(s);
  return {render,read:children,local,complex};
})();
if(typeof module!=='undefined') module.exports=NoteFormat;
