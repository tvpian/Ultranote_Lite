// Only load PDF.js when a reader opens a PDF. All assets come from this server.
const PaperView=(()=>{
  const base='/reader-pdf/';
  let lib;
  async function library(){
    if(!lib){
      lib=await import(base+'legacy/build/pdf.min.mjs');
      lib.GlobalWorkerOptions.workerSrc=base+'legacy/build/pdf.worker.min.mjs';
    }
    return lib;
  }
  function mount(root,{note,status,remember,figure,selection}){
    const $=name=>root.querySelector('[data-'+name+']');
    const scroll=$('scroll'),sheet=$('sheet'),num=$('number'),crop=$('crop');
    let doc,loading,renderTask,layer,file,page=1,zoom=1,epoch=0,ready=false,closed=false;
    let held=null,origin,resize,delay,width=0;
    const bound=n=>Math.max(0,Math.min(n,1));
    const top=()=>scroll.scrollTop/Math.max(1,scroll.scrollHeight-scroll.clientHeight);
    const position=()=>ready&&scroll.clientHeight?{file,page,top:bound(top())}:null;
    function place(el,[x,y,w,h]){
      Object.assign(el.style,{left:x*100+'%',top:y*100+'%',width:w*100+'%',height:h*100+'%'});
    }
    function marks(){
      const overlay=$('marks');
      if(!overlay) return;
      overlay.replaceChildren();
      for(const a of note().annotations||[]){
        if(a.file!==file||a.page!==page) continue;
        for(const r of a.rects||[]){
          const box=document.createElement('i');
          place(box,r);
          overlay.append(box);
        }
      }
    }
    function readSelection(){
      const sel=window.getSelection();
      if(!ready||origin||!sel?.rangeCount||sel.isCollapsed||!sheet.contains(sel.anchorNode)||!sheet.contains(sel.focusNode)) return;
      const region=sheet.getBoundingClientRect();
      const text=String(sel).trim();
      if(!text||!region.width) return;
      const rects=Array.from(sel.getRangeAt(0).getClientRects()).filter(r=>r.width>1&&r.height>1).map(r=>
        [bound((r.left-region.left)/region.width),bound((r.top-region.top)/region.height),bound(r.width/region.width),bound(r.height/region.height)]);
      held={text,file,page,rects};
      selection(held);
    }
    function clear(){
      held=null;selection(null);
      if(sheet.contains(getSelection()?.anchorNode)) getSelection().removeAllRanges();
    }
    function cropping(on){
      crop.setAttribute('aria-pressed',String(on));
      crop.textContent=on?'Cancel crop':'Figure';
      sheet.classList.toggle('cropping',on);
      origin=null;
      sheet.querySelector('.dr-region')?.remove();
    }
    function error(message){
      ready=false;
      sheet.replaceChildren();
      sheet.style.cssText='';
      $('pdf-message').textContent=message;
    }
    async function draw(n,offset=0){
      if(!doc||closed) return;
      const ticket=++epoch;
      ready=false;
      clear();cropping(false);
      renderTask?.cancel();layer?.cancel();
      page=Math.max(1,Math.min(doc.numPages,Math.floor(Number(n)||1)));
      num.value=page;num.max=doc.numPages;
      $('total').textContent='/ '+doc.numPages;
      $('prev').disabled=page===1;$('next').disabled=page===doc.numPages;
      $('pdf-message').textContent='Loading page…';
      try{
        const pdfPage=await doc.getPage(page);
        if(ticket!==epoch) return;
        width=scroll.clientWidth;
        const normal=pdfPage.getViewport({scale:1});
        const scale=Math.min(zoom*Math.max(260,width-24)/normal.width,4400/Math.max(normal.width,normal.height));
        const viewport=pdfPage.getViewport({scale});
        const ratio=Math.min(2,Math.max(1.5,devicePixelRatio),4400/Math.max(viewport.width,viewport.height));
        const canvas=document.createElement('canvas');
        canvas.width=Math.round(viewport.width*ratio);canvas.height=Math.round(viewport.height*ratio);
        const text=document.createElement('div'),overlay=document.createElement('div');
        overlay.dataset.marks='';text.className='dr-textLayer';
        sheet.style.width=viewport.width+'px';sheet.style.height=viewport.height+'px';
        sheet.style.setProperty('--total-scale-factor',viewport.scale*viewport.userUnit);
        sheet.replaceChildren(canvas,overlay,text);
        renderTask=pdfPage.render({canvas,viewport,transform:[ratio,0,0,ratio,0,0]});
        await renderTask.promise;
        if(ticket!==epoch) return;
        layer=new lib.TextLayer({textContentSource:pdfPage.streamTextContent(),viewport,container:text});
        await layer.render();
        if(ticket!==epoch) return;
        ready=true;
        $('pdf-message').textContent=text.textContent.trim()?'':'Scanned page · use Figure to capture a region';
        marks();
        scroll.scrollTop=offset*Math.max(0,scroll.scrollHeight-scroll.clientHeight);
        scroll.scrollLeft=0;
        remember(position());
      }catch(e){
        if(ticket===epoch) error('Page unavailable. Try another page or open the original PDF.');
      }
    }
    async function open(attachment,n=1,offset=0){
      const ticket=++epoch;
      ready=false;clear();cropping(false);
      loading?.destroy().catch(()=>{});doc=null;file=attachment?.id;
      error(attachment?'Opening PDF…':'');
      if(!attachment) return;
      const link=$('original');
      link.href=attachmentSrc(attachment);
      try{
        const pdf=await library();
        if(ticket!==epoch) return;
        loading=pdf.getDocument({url:link.href,cMapUrl:base+'cmaps/',cMapPacked:true,
          standardFontDataUrl:base+'standard_fonts/',wasmUrl:base+'wasm/',isEvalSupported:false,
          enableXfa:false,maxImageSize:32000000});
        const result=await loading.promise;
        if(ticket!==epoch) return;
        doc=result;
        await draw(n,offset);
      }catch{
        if(ticket===epoch) error('Cannot display this PDF. Open the original or attach an unlocked copy.');
      }
    }
    $('prev').onclick=()=>draw(page-1);
    $('next').onclick=()=>draw(page+1);
    num.onchange=()=>draw(num.value);
    num.onkeydown=e=>{if(e.key==='Enter')num.blur();};
    $('zoom').onchange=e=>{zoom=+e.target.value;draw(page,top());};
    crop.onclick=()=>{
      if(!ready) return;
      const on=!sheet.classList.contains('cropping');
      clear();cropping(on);
      status(on?'Drag a box around a figure or equation.':'');
    };
    function point(e){
      const rect=sheet.getBoundingClientRect();
      return [bound((e.clientX-rect.left)/rect.width),bound((e.clientY-rect.top)/rect.height)];
    }
    sheet.onpointerdown=e=>{
      if(!ready||!sheet.classList.contains('cropping')||origin||e.button!==0) return;
      e.preventDefault();sheet.setPointerCapture(e.pointerId);
      const box=document.createElement('div');
      box.className='dr-region';
      const [x,y]=point(e);
      origin={x,y,box,id:e.pointerId};place(box,[x,y,0,0]);sheet.append(box);
    };
    sheet.onpointermove=e=>{
      if(origin?.id!==e.pointerId) return;
      const {x,y,box}=origin,[u,v]=point(e);
      origin.rect=[Math.min(x,u),Math.min(y,v),Math.abs(x-u),Math.abs(y-v)];
      place(box,origin.rect);
    };
    sheet.onpointercancel=()=>cropping(false);
    sheet.onpointerup=e=>{
      if(origin?.id!==e.pointerId) return;
      sheet.onpointermove(e);
      const [x,y,w,h]=origin.rect;
      cropping(false);
      if(w*sheet.clientWidth<8||h*sheet.clientHeight<8) return status('Choose a larger region.');
      const canvas=sheet.querySelector('canvas'),out=document.createElement('canvas');
      out.width=Math.round(canvas.width*w);out.height=Math.round(canvas.height*h);
      out.getContext('2d').drawImage(canvas,x*canvas.width,y*canvas.height,out.width,out.height,0,0,out.width,out.height);
      figure(out.toDataURL('image/png'),{file,page});
    };
    scroll.onscroll=()=>{
      clearTimeout(delay);
      delay=setTimeout(()=>{if(ready) remember(position());},550);
    };
    document.addEventListener('selectionchange',readSelection);
    const observer=new ResizeObserver(()=>{
      clearTimeout(resize);
      if(ready&&scroll.clientWidth&&Math.abs(scroll.clientWidth-width)>2) resize=setTimeout(()=>draw(page,top()),150);
    });
    observer.observe(scroll);
    return {open,draw,clear,position,marks,selected:()=>held,get file(){return file;},
      destroy(){
        closed=true;epoch++;ready=false;
        observer.disconnect();clearTimeout(delay);clearTimeout(resize);
        document.removeEventListener('selectionchange',readSelection);
        renderTask?.cancel();layer?.cancel();loading?.destroy().catch(()=>{});
      }};
  }
  return {mount};
})();
