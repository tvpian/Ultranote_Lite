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
  function plain(value){
    const text=value.trim();
    if(!text||/^(```|~~~)/.test(text)) return text;
    const display=/^(?:\$\$([\s\S]+)\$\$|\\\[([\s\S]+)\\\])$/.exec(text);
    if(display&&!text.slice(2,-2).includes('$$')) return '$$\n'+(display[1]||display[2]).trim()+'\n$$';
    if(/^(?:[a-zA-Z][\w^_{}()+\- ]{0,40}=\s*)?\\(?:frac|sqrt|sum|int|prod|lim|begin|partial|nabla|left|math\w+)\b/.test(text))
      return '$$\n'+text+'\n$$';
    const language=codeType(text);
    if(language) return fence(value.replace(/\r\n?/g,'\n'),language);
    if(text.includes('\t')&&text.includes('\n')){
      const rows=value.replace(/\r/g,'').replace(/\n+$/,'').split('\n').map(line=>line.split('\t'));
      if(rows.every(r=>r.length===rows[0].length&&r.length>1)) return table(rows);
    }
    return text.replace(/\\\((.+?)\\\)/g,(_,expr)=>'$'+expr+'$');
  }

  function rich(html,fallback,base){
    if(!html||html.length>1500000) return plain(fallback);
    const template=document.createElement('template');
    template.innerHTML=html;
    const root=template.content;
    const selector='h1,h2,h3,h4,h5,h6,strong,b,em,i,del,s,a[href],ul,ol,li,table,pre,code,blockquote,math,[data-latex],.katex,[style*="font-weight"],[style*="font-style"]';
    if(!root.querySelector(selector)&&fallback.trim()) return plain(fallback);
    // Some code editors export only styled spans. Preserve indentation from
    // their plain-text representation when no semantic block is available.
    if(!root.querySelector('table,pre,ul,ol,h1,h2,h3,math')&&codeType(fallback.trim())) return plain(fallback);
    const children=el=>Array.from(el.childNodes,visit).join('');
    function visit(el){
      if(el.nodeType===3) return el.data.replace(/\s+/g,' ').replace(/</g,'&lt;').replace(/!\[/g,'!\\[');
      if(el.nodeType!==1||el.hidden||el.style?.display==='none'||el.style?.visibility==='hidden') return '';
      const tag=el.localName;
      if(/^(script|style|svg|form|iframe|noscript|object|embed|template|link|img|video|audio|button|input|textarea|meta)$/.test(tag)) return '';
      if(tag==='br') return '\n';
      if(tag==='pre'){
        const code=el.querySelector('code')||el;
        const lang=/\blang(?:uage)?-([\w+-]+)/.exec(code.className)?.[1]||codeType(el.textContent.trim());
        return block(fence(el.textContent,lang));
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
        const lines=Array.from(el.children).filter(n=>n.localName==='li').map((li,i)=>
          (tag==='ol'?(i+el.start)+'. ':'- ')+children(li).trim().replace(/\n+/g,'\n  '));
        return block(lines.join('\n'));
      }
      let body=children(el);
      const value=body.trim();
      if(!value) return body;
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
    const result=children(root).trim();
    return result||plain(fallback);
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
  return {read,fromPaste,rich,plain,result};
}
const StudyClipboard=studyClipboard();
