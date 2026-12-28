// Present structured passages without changing the underlying Markdown lines.
// Click a preview to edit its source. Move out of the range to render it again.
import {Plugin,TextSelection} from 'prosemirror-state';
import {Decoration,DecorationSet} from 'prosemirror-view';
import MarkdownIt from 'markdown-it';
import katex from 'katex';

const tables=new MarkdownIt('zero',{html:false}).enable(['table','emphasis','strikethrough','backticks','link','balance_pairs','escape']);
// If the app's primary preview libraries aren't available, use the bundled
// parser with HTML and remote images disabled instead of losing table structure.
const backup=new MarkdownIt('zero',{html:false,breaks:true}).enable([
  'table','emphasis','strikethrough','backticks','link','balance_pairs','escape',
  'fence','heading','blockquote','list','newline','hr'
]);
export function previewMarkdown(source){return backup.render(source);}
const formulas=/(?<![\\$])\$(?![\s$])([^$\n]+?)(?<![\\\s])\$(?![\d$])|\\\((.+?)\\\)/g;
function math(tex,displayMode){
  const span=document.createElement('span');
  // Native MathML needs no downloaded fonts or third-party scripts.
  try{
    katex.render(tex,span,{output:'mathml',displayMode,trust:false,maxSize:20,maxExpand:500,throwOnError:true,strict:'ignore'});
    if(/^\s*\\boxed\{/.test(tex)&&span.querySelector('menclose[notation="box"]'))span.classList.add('ub-boxed');
    return span;
  }catch{return null;}
}
function table(source){
  // HTML, images and autolinks are disabled in this parser.
  const wrap=document.createElement('div');
  wrap.innerHTML=tables.render(source);
  const node=wrap.firstElementChild;
  if(node?.localName!=='table'||node.nextElementSibling)return null;
  for(const link of node.querySelectorAll('a')){
    if(!/^https?:\/\//i.test(link.getAttribute('href')))link.removeAttribute('href');
    else {link.target='_blank';link.rel='noopener noreferrer';}
  }
  const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
  const texts=[];
  while(walker.nextNode())if(!walker.currentNode.parentElement.closest('code'))texts.push(walker.currentNode);
  for(const text of texts){
    const parts=text.data.split(/(<br\s*\/?>|\$[^$]+\$)/ig);
    if(parts.length>1)text.replaceWith(...parts.map((part,i)=>i%2===0?part:
      part.startsWith('<')?document.createElement('br'):math(part.slice(1,-1),false)||part));
  }
  prepareTable(node);
  return node;
}
// Share column labels and narrow layouts with both main app previews.
export function prepareTable(node){
  const labels=Array.from(node.querySelectorAll(':scope > thead > tr > th'),cell=>cell.textContent.trim());
  const cells=Array.from(node.querySelectorAll(':scope > tbody > tr > td'));
  if(labels.length>=3&&labels.every(Boolean)&&cells.every(c=>c.cellIndex<labels.length)&&
    (labels.join(' ').length>30||cells.some(cell=>cell.textContent.length>24))){
    node.classList.add('ub-comparison');
    for(const cell of cells)cell.dataset.column=labels[cell.cellIndex];
  }
}
function scan(doc,sourceOf){
  const rows=[],groups=[];
  doc.forEach((node,pos)=>rows.push({node,pos,text:sourceOf(node)}));
  const lines=rows.map(row=>row.text);
  const displays=typeof StudyClipboard==='undefined'?new Map():StudyClipboard.displayLines(lines);
  const repaired=typeof StudyClipboard==='undefined'?new Map():StudyClipboard.chatBlocks(lines);
  const divider=/^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
  for(let i=0;i<rows.length;i++){
    const {node,text,pos}=rows[i],line=text.trim();
    let end=i,kind='',render;
    const marker=line.match(/^(`{3,}|~{3,})/)?.[1];
    if(marker){
      while(++end<rows.length&&!new RegExp('^'+marker[0]+'{'+marker.length+',}$').test(rows[end].text.trim())){}
      if(end>=rows.length)break;
      kind='code';
      const source=rows.slice(i+1,end).map(r=>r.text).join('\n');
      render=()=>{
        const pre=document.createElement('pre');
        pre.textContent=source;
        return pre;
      };
    }else if(repaired.has(i)){
      const block=repaired.get(i);
      end=block.end;kind=block.kind;
      render=()=>kind==='table'?table(block.source):document.createElement('hr');
    }else if(displays.has(i)){
      const group=displays.get(i);
      end=group.end;kind='equation';render=()=>math(group.tex,true);
    }else if(line==='$$'||line==='\\['){
      const close=line==='$$'?'$$':'\\]';
      while(++end<rows.length&&rows[end].text.trim()!==close){}
      if(end>=rows.length)continue;
      kind='equation';
      const tex=rows.slice(i+1,end).map(r=>r.text).join('\n');
      render=()=>math(tex,true);
    }else if(line.startsWith('$$')&&line.endsWith('$$')&&line.length>4){
      kind='equation';render=()=>math(line.slice(2,-2),true);
    }else if(line.includes('|')&&rows[i+1]?.text.includes('|')&&divider.test(rows[i+1].text)){
      end++;
      while(rows[end+1]?.text.includes('|')&&!rows[end+1].node.attrs.prefix)end++;
      kind='table';
      const source=rows.slice(i,end+1).map(r=>r.text).join('\n');
      render=()=>table(source);
    }else if(/^(?:-{3,}|\*{3,}|_{3,})$/.test(line)){
      kind='divider';render=()=>document.createElement('hr');
    }else{
      if(/[\\$]/.test(text))node.forEach((child,offset)=>{
        if(!child.isText||child.marks.some(m=>m.type.name==='code'))return;
        for(const match of child.text.matchAll(formulas)){
          const from=pos+1+offset+match.index;
          groups.push({from,to:from+match[0].length,kind:'inline',render:()=>math(match[1]||match[2],false)});
        }
      });
      continue;
    }
    const last=rows[end];
    groups.push({kind,render,start:i,end:end+1,from:pos+1,to:last.pos+last.node.nodeSize-1,lines:rows.slice(i,end+1)});
    i=end;
  }
  return groups;
}
const ranges=new WeakMap();
export function groupAt(doc,index){
  return ranges.get(doc)?.get(index);
}
export function reading(sourceOf){
  let last,groups=[],editing;
  return new Plugin({
    props:{
      decorations({doc,selection}){
        if(doc!==last){
          const previous=new Map(groups.filter(g=>g.lines).map(g=>[g.lines[0].node,g]));
          groups=scan(doc,sourceOf);
          const map=new Map();
          for(const g of groups)if(g.lines){
            const old=previous.get(g.lines[0].node);
            if(old?.lines.length===g.lines.length&&g.lines.every((line,i)=>line.node===old.lines[i].node))g.preview=old.preview;
            for(let i=g.start;i<g.end;i++)map.set(i,g);
          }
          ranges.set(doc,map);
          last=doc;
        }
        if(editing!=null&&!groups.some(g=>g.from===editing&&selection.from>=g.from&&selection.to<=g.to))editing=null;
        const result=[];
        for(const group of groups){
          const {from,to,kind,lines}=group;
          if(editing===from||selection.from>from&&selection.from<to||selection.to>from&&selection.to<to)continue;
          const preview=group.preview??=group.render();
          if(!preview)continue;
          if(lines){
            for(const [i,{node,pos}] of lines.entries()){
              result.push(Decoration.node(pos,pos+node.nodeSize,{class:i?'ub-covered':'ub-presented'}));
              if(!i&&node.content.size)result.push(Decoration.inline(from,from+node.content.size,{class:'ub-covered'}));
            }
          }else result.push(Decoration.inline(from,to,{class:'ub-covered'}));
          if(!group.widget)group.widget=view=>{
            const el=document.createElement(kind==='inline'?'span':'div');
            el.className='ub-render ub-render-'+kind;
            el.title='Click to edit Markdown';
            el.append(preview.cloneNode(true));
            el.onmousedown=e=>{
              if(e.target.closest('a[href]')||!view.editable)return;
              e.preventDefault();
              editing=from;
              view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc,from)));
              view.focus();
            };
            return el;
          };
          result.push(Decoration.widget(from,group.widget,{side:-1,stopEvent:()=>true}));
        }
        return DecorationSet.create(doc,result);
      }
    }
  });
}
