// Display only. Never fetch pasted URLs or rewrite a saved title.
const LinkLabels = (() => {
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const clip = text => text.length > 62 ? text.slice(0,59).trimEnd()+'…' : text;

  // YouTube prepends the unread count to document.title on videos and
  // channels. Keep episode numbers and parenthesized years in real titles.
  const youtube=host=>/^(?:(?:www\.|m\.|music\.)?youtube\.com|youtu\.be)$/i.test(host);
  const counter=/^\((?!(?:19|20)\d{2}\))\d+(?:,\d{3})*\+?\)\s+(?=\S)/;
  function cleanTitle(host,title){
    const text=String(title||'').trim();
    return youtube(host)?text.replace(counter,'').replace(/ - YouTube$/i,'').trim():text;
  }

  // Also recognize older clipboard shares such as "(556) Title — URL".
  // Never rewrite free text, multiple unrelated links or the URL itself.
  function taskTitle(text){
    if(!text || !/^\[?\(\d/.test(text)) return text;
    const item=readingCapture(text);
    if(!item || !youtube(item.host) || item.description) return text;
    if(text.startsWith('[')) return '['+text.slice(1).replace(counter,'');
    return text.replace(counter,'');
  }

  function describe(raw, title='') {
    let href=raw.trim();
    if (/^[\w.-]+\.[a-z]{2,}(?:[/?#]|$)/i.test(href)) href='https://'+href;
    if (!/^https?:\/\//i.test(href)) return null;
    let url;
    try { url=new URL(href); } catch { return null; }
    if (url.username || url.password) return null;
    const host=url.host.replace(/^www\./,'');
    const parts=url.pathname.split('/').filter(Boolean);
    let label=cleanTitle(host,title);
    if (!label || label===raw || label===href) {
      let tail=parts.at(-1)||'';
      try {tail=decodeURIComponent(tail);} catch { /* Keep malformed escapes literal. */ }
      if (youtube(host)) {
        const video=host==='youtu.be'?parts[0]:url.searchParams.get('v')||(['shorts','live','embed'].includes(parts[0])?parts[1]:null);
        label=video?'Video · '+video:'YouTube';
      } else if (host==='github.com' && parts.length>=2) {
        label=parts.slice(0,2).join(' / ');
        if (['issues','pull'].includes(parts[2]) && parts[3]) label+=' #'+parts[3];
        else if (parts.length>2) label+=' · '+tail;
      } else if (host==='arxiv.org' && ['abs','pdf'].includes(parts[0])) {
        label='arXiv '+parts.slice(1).join('/').replace(/\.pdf$/i,'');
      } else if (host==='doi.org') {
        label='DOI '+parts.join('/');
      } else if (/^[a-z0-9_-]{24,}$/i.test(tail) && !tail.includes('-')) {
        label='Link · '+tail.slice(-7);
      } else {
        label=tail.replace(/\.html?$/i,'').replace(/[-_]+/g,' ').trim();
        label=label.charAt(0).toUpperCase()+label.slice(1);
      }
    }
    return {href,host,label:clip(label || host)};
  }

  function readingItem(input) {
    let raw=input.trim();
    const doi=raw.match(/^(?:doi:\s*)?(10\.\d{4,9}\/\S+)$/i);
    const paper=raw.match(/^(?:arxiv:\s*)?((?:\d{4}\.\d{4,5}|[a-z-]+\/\d{7})(?:v\d+)?)$/i);
    if(doi) raw='https://doi.org/'+doi[1];
    if(paper) raw='https://arxiv.org/abs/'+paper[1];
    if(/\s/.test(raw)) return null;
    const info=describe(raw);
    if(!info) return null;
    const url=new URL(info.href);
    const id=info.host==='arxiv.org' && url.pathname.match(/^\/(?:abs|pdf)\/((?:\d{4}\.\d{4,5}|[a-z.-]+\/\d{7})(?:v\d+)?)(?:\.pdf)?\/?$/i);
    const isDoi=['doi.org','dx.doi.org'].includes(info.host);
    return {...info,
      key:id?'arxiv:'+id[1]:isDoi?'doi:'+url.pathname.toLowerCase():url.href,
      pdf:id?'https://arxiv.org/pdf/'+id[1]:'',
      kind:id?'arXiv':isDoi?'DOI':/\.pdf$/i.test(url.pathname)?'PDF':''
    };
  }

  // Android apps commonly share a page title and URL as a single string.
  function readingCapture(text){
    const direct=readingItem(text);
    if(direct) return {...direct, title:direct.label, description:''};
    const matches=text.match(/\b(?:https?:\/\/|www\.)[^\s<>"\x60]+/gi)||[];
    if(matches.length!==1) return null;
    const start=text.indexOf(matches[0]);
    const before=text.slice(0,start);
    const named=before.match(/\[([^\[\]\n]+)\]\($/);
    let address=matches[0].replace(/[.,;!]+$/,'');
    const markdown=named && address.includes(')');
    if(markdown) address=address.slice(0,address.lastIndexOf(')'));
    const item=readingItem(address);
    if(!item) return null;
    const after=text.slice(start+matches[0].length);
    const context=((markdown?before.slice(0,-named[0].length):before)+' '+after).trim()
      .replace(/^[-–—|:]\s+|\s[-–—|:]$/g,'').trim();
    const short=context.length<=500 && !/[\r\n]/.test(context);
    const title=markdown?named[1].trim():short?context:'';
    return {...item,title:cleanTitle(item.host,title)||item.label,description:markdown||!short?context:''};
  }

  // Keep the original URL and user edits intact. Older saves sometimes
  // contain an address, the domain or just the shortened chip caption.
  function taskTitles(tasks){
    const titles=new Map();
    for(const task of tasks||[]){
      if(task.deletedAt || !/https?:\/\/|www\./i.test(task.title)) continue;
      const source=readingCapture(task.title);
      if(!source || source.title===source.label) continue;
      const stamp=task.updatedAt||task.createdAt||'';
      if(!titles.has(source.key)||titles.get(source.key).stamp<=stamp){
        titles.set(source.key,{title:source.title,stamp});
      }
    }
    return titles;
  }

  function readingDetails(link,titles){
    const item=readingItem(link.url||'');
    const stored=cleanTitle(item?.host,link.title);
    if(!item) return {title:stored||link.url||'Saved link',item};
    const task=titles?.get(item.key)?.title;
    const video=youtube(item.host);
    const useful=value=>value && value!==item.label && value!==item.host &&
      !(video && /^youtube$/i.test(value)) &&
      value!==link.url && value!==item.href && !/^(?:https?:\/\/|www\.)\S+$/i.test(value);
    const preview=cleanTitle(item.host,link.metadata?.title);
    let title=useful(stored)?stored:'';
    if(useful(task) && (!title || clip(task)===title)) title=task;
    if(!title && useful(preview)) title=preview;
    return {title:title||item.label,item,preview,needsTitle:!title};
  }

  // In-app triage and the server's single-item capture use the same format.
  function insertCaptures(content='',text,now){
    const stamp=now.replace('T',' ').slice(0,16);
    const entries=text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)
      .map(line=>'- [ ] ['+stamp+'] '+line+'\n').join('');
    const header='## Captures\n';
    return content.includes(header) ? content.replace(header,()=>header+entries)
      : content+(content.endsWith('\n')?'':'\n')+entries;
  }

  function chip({href,host,label},canSave=false,readingTitle="") {
    const domain=label===host?'':`<small>${escape(host)}</small>`;
    return `<span class="web-ref"><a href="${escape(href)}" title="${escape(href)}" target="_blank" rel="noopener noreferrer">
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M14 4h6v6M20 4 9 15M10 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5"/></svg>
      <span><bdi>${escape(label)}</bdi>${domain}</span></a>
      <button type="button" class="copy-ref" aria-label="Copy link to ${escape(host)}" title="Copy link">
      <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h1"/></svg></button>${canSave?`<button type="button" class="save-ref" data-reading-title="${escape(readingTitle)}" title="Save to reading list" aria-label="Save to reading list">
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M6 3h12v18l-6-4-6 4z"/></svg></button>`:''}</span>`;
  }

  function bookmark(link,details=readingDetails(link)) {
    const {item,title}=details;
    return item?chip({...item,label:title}):escape(title);
  }

  // Keep punctuation outside prose links while retaining balanced parentheses
  // in article URLs. A standalone address is already delimited by the field.
  function format(text, plain=false, renderText=escape) {
    const value=taskTitle(String(text??''));
    const pattern=/\b(?:https?:\/\/|www\.)[^\s<>"`]+/gi;
    const print=plain?s=>s:renderText;
    let result='', from=0, source;
    for(const match of value.matchAll(pattern)) {
      let raw=match[0], before=value.slice(from,match.index);
      const markdown=before.match(/\[([^\]\n]+)\]\($/);
      let label='', skip=0;
      if(markdown && raw.includes(')')) {
        raw=raw.slice(0,raw.lastIndexOf(')'));
        label=markdown[1];
        before=before.slice(0,-markdown[0].length);
        skip=1;
      } else if(raw!==value.trim()) {
        raw=raw.replace(/[.,;:!?'"’”]+$/u,'');
        for (const [left,right] of [['(',')'],['[',']']]) {
          let excess=raw.split(right).length-raw.split(left).length;
          while(excess-->0 && raw.endsWith(right)) raw=raw.slice(0,-1);
        }
      }
      const info=describe(raw,label);
      if(!info) continue;
      const compact=info.label===info.host?info.host:info.label+' · '+info.host;
      // A chip is short on screen. Saving must retain the full title.
      let title=cleanTitle(info.host,label);
      if(!plain && !label && value.trim()!==raw){
        if(source===undefined) source=readingCapture(value);
        if(source?.href===info.href) title=source.title;
      }
      result+=print(before)+(plain?compact:chip(info,true,title));
      from=match.index+raw.length+skip;
    }
    return result+print(value.slice(from));
  }

  return {bookmark,describe,cleanTitle,taskTitle,readingItem,readingCapture,readingDetails,taskTitles,insertCaptures,html:(text,renderText)=>format(text,false,renderText),plain:text=>format(text,true)};
})();
if (typeof module!=='undefined') module.exports=LinkLabels;
