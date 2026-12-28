'use strict';
// Shared by /clip and the extension. Keep HTML in an inert template. Emit
// only Markdown and a local raster, never inject clipboard HTML into the UI.
// Chrome can run this self-contained function in the active tab when a
// toolbar or context-menu capture requests the current selection.
function studyClipboard(inPage=false){
  const limit=100000;
  const imageTypes=['image/png','image/jpeg','image/webp'];
  const block=body=>'\n\n'+body+'\n\n';
  function fence(value,language=''){
    const marker='`'.repeat(Math.max(3,...(value.match(/`+/g)||[]).map(s=>s.length+1)));
    return marker+language+'\n'+value.replace(/^\n|\n+$/g,'')+'\n'+marker;
  }
  function codeType(text){
    if(/^(?:(?:async )?def \w+\s*\(.*\).*:|from [\w.]+ import |import [\w.]+\s*(?:as \w+)?$|class \w+.*:|print\s*\(.+\)$)/m.test(text)) return 'python';
    if(/^(?:#include\s*[<"]|(?:int|void|double|auto|float) \w+\s*[(=;]|std::\w+|using namespace )/m.test(text)) return 'cpp';
    if(/^(?:(?:export |async )?function \w+\s*\(|(?:const|let|var) \w+\s*=|console\.log\()/m.test(text)) return 'javascript';
    if(/^SELECT\s+[\s\S]+?\s+FROM\s+\w+/i.test(text)) return 'sql';
    if(/^(?:public (?:static |final )?(?:class|interface|void) |System\.out\.print)/m.test(text)) return 'java';
    if(/^(?:(?:pub )?fn \w+\(|use (?:std|crate)::)/m.test(text)) return 'rust';
    if(/^(?:\{\s*"|\[\s*\{)/.test(text)){
      try{JSON.parse(text);return 'json';}catch{}
    }
    if(/^(?:#!.*\b(?:bash|sh)\b|(?:ros2|colcon|sudo|pip3?|npm|git) [\w-]+)/.test(text)) return 'bash';
    return '';
  }
  function table(rows){
    if(!rows.length) return '';
    const size=Math.max(...rows.map(row=>row.length));
    if(!size) return '';
    if(size*rows.length>10000) throw RangeError('Copy a smaller table.');
    const line=row=>'| '+Array.from({length:size},(_,i)=>(row[i]||'').trim()
      .replace(/\|/g,'\\|').replace(/\n+/g,'<br>')).join(' | ')+' |';
    return [line(rows[0]),line(Array(size).fill('---')),...rows.slice(1).map(line)].join('\n');
  }
  // Chat copy buttons often supply only Markdown. Normalize TeX delimiters
  // outside code without wrapping a whole answer as its embedded language.
  // Some chat clients strip the backslashes from display delimiters or
  // escape Markdown again on export. Require positive evidence of math
  // before treating a bare bracket pair as a display, never just an array.
  function displayLines(lines){
    const result=new Map();
    let fence='',open=-1,explicit=false;
    for(let i=0;i<lines.length;i++){
      const line=lines[i].trim(),marker=line.match(/^(`{3,}|~{3,})/)?.[1];
      if(fence){
        if(marker?.startsWith(fence)&&line===marker)fence='';
        continue;
      }
      if(marker){fence=marker;open=-1;continue;}
      if(/^\\?\[\\?$/.test(line)){
        open=i;explicit=line.startsWith('\\');continue;
      }
      if(open<0||!/^\\?\]\\?$/.test(line))continue;
      const start=open;open=-1;
      const body=lines.slice(start+1,i).join('\n').trim();
      if(!body||(!explicit&&!/\\(?:[a-zA-Z]{2,})\b|^\\?=\s*[-+(.\d]|^[\w^{}]+\s*=\s*[\w(]/m.test(body)))continue;
      if(!explicit){
        try{JSON.parse('[\n'+body+'\n]');continue;}catch{}
      }
      const damaged=/(?<!\\)\\$|^\s*\\=|^\s*={3,}\s*$/m.test(body)||lines[start].trim().endsWith('\\');
      const tex=body.split('\n').map(row=>{
        if(!damaged)return row;
        return row.replace(/(?<!\\)\\\s*$/,'').replace(/^\s*={3,}\s*$/,'=')
          .replace(/\\([=_])/g,'$1');
      }).filter(row=>row.trim()).join('\n');
      result.set(start,{end:i,tex});
    }
    return result;
  }
  // Chat exports can escape the first pipe and wrap each row in its own
  // paragraph. Only join rows after confirming a matching delimiter row.
  function chatBlocks(lines){
    const blocks=new Map();
    const next=i=>{do{i++;}while(i<lines.length&&!lines[i].trim());return i;};
    function row(i){
      const value=lines[i];
      if(!value||!/^ {0,3}\\?\|.*\|\s*\\?\s*$/.test(value))return;
      const source=value.trim().replace(/^\\\|/,'|').replace(/\|\s*\\$/,'|');
      const cells=source.slice(1,-1).split(/(?<!\\)\|/);
      return {source,cells};
    }
    let fence='';
    for(let i=0;i<lines.length;i++){
      const line=lines[i].trim(),marker=line.match(/^(`{3,}|~{3,})/)?.[1];
      if(fence){
        if(marker?.startsWith(fence)&&line===marker)fence='';
        continue;
      }
      if(marker){fence=marker;continue;}
      if(/^ {0,3}\\-{3,}\s*$/.test(lines[i])){
        blocks.set(i,{kind:'divider',source:line.slice(1),end:i});
        continue;
      }
      // Browser text-only copies of rendered tables use tabs. A table
      // can be just one part of a longer answer. Avoid tab-indented code.
      if(/^[^\s].*\t/.test(lines[i])){
        const data=[lines[i].split('\t')];
        let end=i;
        while(end+1<lines.length&&/^[^\s].*\t/.test(lines[end+1])){
          const cells=lines[end+1].split('\t');
          if(cells.length!==data[0].length)break;
          data.push(cells);end++;
        }
        if(data.length>=2&&data[0].every(c=>c.trim())&&data.length*data[0].length<=10000){
          blocks.set(i,{kind:'table',source:table(data),end});
          i=end;continue;
        }
      }
      const head=row(i);
      if(!head)continue;
      const sep=next(i),rule=row(sep);
      if(!rule||rule.cells.length!==head.cells.length||
          !rule.cells.every(c=>/^\s*:?-+:?\s*$/.test(c)))continue;
      const parts=[head.source,rule.source];
      let end=sep;
      while(end<lines.length){
        const j=next(end),body=row(j);
        if(!body||body.cells.length!==head.cells.length)break;
        if(j>end+1&&row(next(j))?.cells.every(c=>/^\s*:?-+:?\s*$/.test(c)))break;
        parts.push(body.source);
        end=j;
      }
      const source=parts.join('\n');
      // Isolate the table from adjacent prose. GFM can otherwise consume
      // every following sentence as a one-cell row until the next blank line.
      if(lines[i-1]?.trim()||lines[end+1]?.trim()||source!==lines.slice(i,end+1).join('\n'))
        blocks.set(i,{kind:'table',source,end});
      i=end;
    }
    return blocks;
  }
  // Recognize a double-escaped Markdown export by independent signals.
  // Keep one output line per input line so older notes can be displayed
  // without changing the source used for saving, sync and revision checks.
  function decodeExport(value){
    if(!value.includes('\\'))return value;
    const lines=value.split('\n');
    const strong=/\\\*\\\*.+?\\\*\\\*/;
    const structural=/^(?:[ \t]|&#(?:x20|32);)*\\(?:#{1,6}\s|[-+]\s|\||\x60\\\x60\\\x60)/i;
    let emphasis=0,blocks=0,breaks=0,fence='';
    const protectedLines=new Set();
    for(const [i,line] of lines.entries()){
      const marker=line.trimStart().match(/^(\x60{3,}|~{3,})/)?.[1];
      if(marker||fence){
        protectedLines.add(i);
        if(!fence)fence=marker;
        else if(marker?.startsWith(fence)&&line.trim()===marker)fence='';
        continue;
      }
      if(strong.test(line))emphasis++;
      if(structural.test(line))blocks++;
      if(/(?<!\\)\\$/.test(line))breaks++;
    }
    const wrapped=breaks>=2;
    if(!(emphasis>=2||emphasis&&(blocks||wrapped)||blocks>=2&&wrapped))return value;
    let escapedFence=false;
    return lines.map((line,i)=>{
      if(protectedLines.has(i))return line;
      if(wrapped)line=line.replace(/(?<!\\)\\$/,'');
      line=line.replace(/^(?:&#(?:x20|32);)+/i,spaces=>spaces.replace(/&#(?:x20|32);/gi,' '));
      if(/^\s*(?:\\\x60){3,}[\w+.-]*\s*$/.test(line)){
        escapedFence=!escapedFence;
        return line.replace(/\\\x60/g,'\x60');
      }
      if(escapedFence)return line;
      const text=line.replace(/^(\s*)\\(?=#{1,6}\s|[-+]\s)/,'$1')
        .replace(/\[([^\]\n]+)\]\\\((https?\\?:\/\/[^\s()]+)\\\)/gi,(_,label,url)=>
          '['+label.replace(/^https?\\:/i,s=>s.replace('\\',''))+']('+url.replace('\\:',':')+')');
      // Protect literal inline code while repairing paired formatting.
      return text.replace(/(\x60+).*?\1|\\\x60([^\x60]+?)\\\x60|\\\*\\\*/g,(token,code,body)=>
        code?token:body?'\x60'+body+'\x60':'**');
    }).join('\n');
  }
  function normalize(value){
    const lines=decodeExport(value.replace(/\r\n?/g,'\n')).split('\n');
    const displays=displayLines(lines),blocks=chatBlocks(lines);
    const normalized=[];
    for(let i=0;i<lines.length;i++){
      const block=blocks.get(i);
      if(block){
        if(normalized.at(-1)?.trim())normalized.push('');
        normalized.push(block.source);
        i=block.end;
        if(lines[i+1]?.trim())normalized.push('');
        continue;
      }
      const group=displays.get(i);
      if(!group){normalized.push(lines[i]);continue;}
      while(normalized.length&&!normalized.at(-1).trim())normalized.pop();
      if(normalized.length&&normalized.at(-1)!=='$$'&&i>0&&!lines[i-1].trim())normalized.push('');
      normalized.push('$$',group.tex,'$$');
      i=group.end;
      while(i+2<lines.length&&!lines[i+1].trim()&&!lines[i+2].trim())i++;
    }
    let fence='';
    return normalized.map((line,i)=>{
      if(!fence&&blocks.size&&!line.trim()&&i>0&&!normalized[i-1].trim())return null;
      const marker=line.match(/^\s*(`{3,}|~{3,})/)?.[1];
      if(fence){
        if(marker?.startsWith(fence)&&line.trim()===marker)fence='';
        return line;
      }
      if(marker){fence=marker;return line;}
      const display=line.match(/^\s*(?:\\\[(.+?)\\\]|\$\$(.+?)\$\$)\s*$/);
      if(display)return '$$\n'+(display[1]||display[2]).trim()+'\n$$';
      return line.replace(/(`+)(.*?)\1|\\\((.+?)\\\)/g,(all,_,code,expr)=>expr?'$'+expr.trim()+'$':all);
    }).filter(line=>line!==null).join('\n');
  }
  function plain(value){
    const text=value.trim();
    if(!text)return text;
    if(/^\s*\\?\[\\?\s*$/m.test(text)||/^(```|~~~)/.test(text))return normalize(text);
    const display=/^(?:\$\$([\s\S]+)\$\$|\\\[([\s\S]+)\\\])$/.exec(text);
    if(display&&!text.slice(2,-2).includes('$$')) return '$$\n'+(display[1]||display[2]).trim()+'\n$$';
    if(/^(?:[a-zA-Z][\w^_{}()+\- ]{0,40}=\s*)?\\(?:frac|sqrt|sum|int|prod|lim|begin|partial|nabla|left|math\w+)\b/.test(text))
      return '$$\n'+text+'\n$$';
    if(/^\s*(?:#{1,6} |```|~~~|\|.+\||\\\[|\$\$)/m.test(text))return normalize(value);
    const language=codeType(text);
    if(language) return fence(value.replace(/\r\n?/g,'\n'),language);
    if(text.includes('\t')&&text.includes('\n')){
      const rows=value.replace(/\r/g,'').replace(/\n+$/,'').split('\n').map(line=>line.split('\t'));
      if(rows.every(r=>r.length===rows[0].length&&r.length>1)) return table(rows);
    }
    return normalize(text);
  }

  function rich(html,fallback,base){
    const raw=fallback.replace(/\r\n?/g,'\n');
    const decoded=decodeExport(raw);
    if(decoded!==raw)return normalize(decoded);
    if(!html||html.length>1500000) return plain(fallback);
    const template=document.createElement('template');
    template.innerHTML=html;
    const root=template.content;
    root.querySelectorAll('script,style,button,[role="button"],[hidden],.katex-html,.copy-button,textarea,iframe,object,embed,noscript').forEach(n=>n.remove());
    const selector='[role="heading"],hr,h1,h2,h3,h4,h5,h6,strong,b,em,i,del,s,a[href],ul,ol,li,table,pre,code,blockquote,math,[data-latex],.katex,[style*="font-weight"],[style*="font-style"]';
    if(!root.querySelector(selector)&&fallback.trim()) return plain(fallback);
    // Some code editors export only styled spans. Preserve indentation from
    // their plain-text representation when no semantic block is available.
    if(!root.querySelector('table,pre,ul,ol,h1,h2,h3,math')&&codeType(fallback.trim())) return plain(fallback);
    const children=el=>Array.from(el.childNodes,visit).join('');
    function childrenCode(el){
      const copy=el.cloneNode(true);
      copy.querySelectorAll('br').forEach(br=>br.replaceWith('\n'));
      return copy.textContent;
    }
    function visit(el){
      if(el.nodeType===3) return el.data.replace(/\s+/g,' ').replace(/</g,'&lt;').replace(/!\[/g,'!\\[');
      if(el.nodeType!==1||el.hidden||el.style?.display==='none'||el.style?.visibility==='hidden') return '';
      const tag=el.localName;
      if(/^(script|style|svg|form|iframe|noscript|object|embed|template|link|img|video|audio|button|input|textarea|meta)$/.test(tag)) return '';
      if(tag==='hr')return block('---');
      if(tag==='br') return '\n';
      if(tag==='pre'){
        const code=el.querySelector('code')||el;
        const lang=/\blang(?:uage)?-([\w+-]+)/.exec(code.className)?.[1]||codeType(code.textContent.trim());
        const value=code.innerHTML.includes('<br')?childrenCode(code):code.textContent;
        return block(fence(value,lang));
      }
      if(tag==='table'){
        const rows=Array.from(el.rows,row=>Array.from(row.cells,children));
        return block(table(rows));
      }
      if(tag==='math'||el.classList.contains('katex')||el.hasAttribute('data-latex')){
        const tex=el.getAttribute('data-latex')||el.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
        if(tex) return el.getAttribute('display')==='block'||el.closest('.katex-display')?
          block('$$\n'+tex.trim()+'\n$$'):'$'+tex.trim()+'$';
        if(tag==='math') return el.textContent;
      }
      if(tag==='code'){
        const text=el.textContent;
        return text.includes('\n')?block(fence(text,codeType(text))):'`'+text.replace(/`/g,'\\`')+'`';
      }
      if(tag==='ul'||tag==='ol'){
        const lines=Array.from(el.children).filter(n=>n.localName==='li').map((li,i)=>{
          const check=li.querySelector(':scope > input[type=checkbox], :scope > p > input[type=checkbox]');
          const marker=check?(check.checked?'- [x] ':'- [ ] '):tag==='ol'?(i+el.start)+'. ':'- ';
          return marker+children(li).trim().replace(/\n+/g,'\n'+' '.repeat(tag==='ol'?marker.length:2));
        });
        return block(lines.join('\n'));
      }
      let body=children(el);
      const value=body.trim();
      if(!value) return body;
      if(el.getAttribute('role')==='heading'){
        const level=el.getAttribute('aria-level');
        return block('#'.repeat(/^[1-6]$/.test(level)?Number(level):2)+' '+value);
      }
      if(/^h[1-6]$/.test(tag)) return block('#'.repeat(+tag[1])+' '+value);
      if(tag==='blockquote') return block(value.replace(/^/gm,'> '));
      if(tag==='a'){
        try{
          const url=new URL(el.getAttribute('href'),base);
          if(/^https?:$/.test(url.protocol)&&!url.username&&!url.password){
            return '['+value.replace(/[[\]]/g,'\\$&')+']('+url.href.replace(/\(/g,'%28').replace(/\)/g,'%29')+')';
          }
        }catch{}
      }
      let wrap='';
      if(tag==='em'||tag==='i'||el.style?.fontStyle==='italic') wrap='*';
      if(tag==='strong'||(tag==='b'&&el.style.fontWeight!=='normal')||/^(bold|[6-9]00)$/.test(el.style?.fontWeight)) wrap+='**';
      if(tag==='s'||tag==='del') wrap='~~';
      if(wrap) body=body.replace(value,()=>wrap+value+wrap);
      return /^(p|div|section|article|li|header|footer)$/.test(tag)?block(body.trim()):body;
    }
    // Adjacent wrappers each add spacing. Collapse only outside fenced code.
    let marker='';
    const result=children(root).trim().split('\n').filter((line,i,lines)=>{
      const f=line.match(/^\s*(`{3,}|~{3,})/)?.[1];
      if(marker){if(line.trim()===marker)marker='';return true;}
      if(f)marker=f;
      return line.trim()||!i||lines[i-1].trim();
    }).join('\n');
    // A browser may offer a flattened HTML wrapper alongside structured
    // plain text. Keep the table when the HTML lost the row boundaries.
    if(!root.querySelector('table,pre')&&/[|\t]/.test(fallback)){
      const hasTable=text=>[...chatBlocks(text.split(/\r?\n/)).values()].some(b=>b.kind==='table')||
        /^ *\|.*\|\s*\n *\|\s*:?-+:?\s*\|/m.test(text);
      if(hasTable(fallback)&&!hasTable(result))return normalize(fallback);
    }
    return result?normalize(result):plain(fallback);
  }

  async function convert(raw,html,file){
    if(raw.trim().length>limit) throw RangeError('Copy up to 100,000 characters at a time.');
    // Spreadsheet copies often offer a bitmap of the very same table.
    const text=rich(html,raw);
    if(text.length>limit) throw RangeError('Formatted passage exceeds 100,000 characters. Copy a smaller section.');
    let image;
    if(file&&!/<table[\s>]/i.test(html)){
      if(!imageTypes.includes(file.type)) throw Error('Use a PNG, JPEG or WebP image.');
      if(file.size>10*1024*1024) throw RangeError('Copy an image up to 10 MB.');
      image=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(reader.result);
        reader.onerror=()=>reject(Error('Could not read the image.'));
        reader.readAsDataURL(file);
      });
    }
    return {text,image,raw:raw.trim()};
  }
  // Read event data synchronously, before the browser clears its DataTransfer.
  function fromPaste(data){
    const images=Array.from(data.files||[]).filter(f=>f.type.startsWith('image/'));
    if(images.length>1) return Promise.reject(Error('Paste one image at a time.'));
    return convert(data.getData('text/plain'),data.getData('text/html'),images[0]);
  }
  async function read(){
    if(!navigator.clipboard?.read) return convert(await navigator.clipboard.readText(),'');
    const [item]=await navigator.clipboard.read();
    if(!item) return {text:'',raw:''};
    const get=async type=>item.types.includes(type)?(await item.getType(type)).text():'';
    const type=imageTypes.find(t=>item.types.includes(t));
    return convert(await get('text/plain'),await get('text/html'),type?await item.getType(type):null);
  }
  function result(ocr){
    return {read:' · Image text indexed',unavailable:' · Image saved without OCR',empty:' · No text detected',off:' · Image saved'}[ocr]||'';
  }
  if(inPage){
    const selection=window.getSelection();
    const page={url:location.href,title:document.title,selection:String(selection||''),
      seconds:Math.floor(document.querySelector('video')?.currentTime||0)};
    if(selection?.rangeCount&&!selection.isCollapsed&&page.selection.length<=limit){
      try{
        const template=document.createElement('template');
        template.content.append(selection.getRangeAt(0).cloneContents());
        page.markdown=rich(template.innerHTML,page.selection,location.href);
      }catch{} // Keep the original selection on restricted pages.
    }
    return page;
  }
  function editor(data,literal=false){
    const raw=data.getData('text/plain');
    if(literal)return raw;
    const html=data.getData('text/html');
    try{
      if(/^\s*\\?\[\\?\s*$/m.test(raw)&&displayLines(raw.split(/\r?\n/)).size&&!/<(?:table|pre|math)\b|data-latex/i.test(html))return normalize(raw);
      if(html&&html.length<=1500000){
        const formatted=rich(html,raw);
        if(formatted&&formatted!==raw.trim())return normalize(formatted);
        if(!raw)return formatted;
      }
      if(raw.includes('\t')&&raw.includes('\n')&&!/^\s*(?:```|~~~)/m.test(raw)){
        const rows=raw.trimEnd().split(/\r?\n/).map(row=>row.split('\t'));
        if(rows.length>1&&rows[0].length>1&&rows.every(row=>row.length===rows[0].length))return table(rows);
      }
      return normalize(raw);
    }catch{return raw;}
  }
  return {read,fromPaste,rich,plain,result,editor,normalize,displayLines,chatBlocks,decodeExport};
}
const StudyClipboard=studyClipboard();
