// Keep data-theme as the effective light/dark mode for older components.
// Workspace settings contain only palette IDs and preferences.
const Appearance = (() => {
  const scenery=workspaceScenery;
  // Name, mode, canvas, header, paper, ink, secondary ink, accent, action, horizon, sun.
  const palettes = {
    gold:       ['Black gold','dark','#000000','#000000','#000000','#fffbea','#ded9c2','#ffe05c','#775000','#796017','#fff5ab'],
    rose:       ['Black rose','dark','#000000','#000000','#000000','#fff8fb','#e1ced6','#ff9cb7','#922145','#822844','#ffdfeb'],
    ink:        ['Ink','light',     '#f2f6fa','#ffffff','#ffffff','#08121d','#38485a','#00418d','#003878','#719cc5','#fffef4'],
    folio:      ['Folio','light',   '#f6ecd3','#fbf2dc','#fff8e7','#231c10','#504431','#81280d','#72230f','#ce9455','#fff8ce'],
    black:      ['True black','dark','#000000','#000000','#000000','#f5f5f5','#c2c2c2','#ffffff','#686868','#444444','#ffffff'],
    glacier:    ['Glacier','dark',   '#000000','#000000','#000000','#f1fbff','#b3cbd7','#79dcff','#006e92','#155478','#acffff'],
    ember:      ['Ember','dark',     '#000000','#000000','#000000','#fff8f2','#dbc4b4','#ffb464','#a54716','#923811','#ffe593'],
    canopy:     ['Canopy','dark',    '#000000','#000000','#000000','#f0fff6','#b7d2c5','#7aeab2','#097352','#125d46','#daffc2'],
    dark:       ['Blue hour','dark', '#0d1220','#131a2b','#181f34','#f0f4ff','#adb9d4','#abbaff','#495aca','#6489ed','#ffdbab'],
    tide:       ['Deep tide','dark', '#081819','#0c2022','#12292b','#e4f8f4','#9ebfbe','#68e0c8','#087569','#3fc1a5','#fff4c7'],
    dusk:       ['Afterglow','dark', '#1c1220','#261927','#302033','#fff1f7','#cdb1c8','#ffa9c7','#b33469','#e38497','#ffd691'],
    graphite:   ['Graphite','dark', '#111211','#191a18','#212220','#f6f4ed','#bbbcb5','#efc780','#92601b','#a28c6a','#fff1c5'],
    light:      ['Daylight','light','#eff3fa','#f9fbff','#ffffff','#142542','#536582','#314fb0','#3454bb','#83b6ec','#fff9d0'],
    sage:       ['Sage','light',    '#edf2ea','#f5f8f2','#fcfdf9','#19352e','#50685b','#21624f','#216652','#8bb49c','#fff7c9'],
    dune:       ['Dune','light',    '#f5efe5','#fbf6ee','#fffdf8','#412a20','#755d50','#9e4224','#a44122','#edac76','#fff0bb'],
    iris:       ['Iris','light',    '#f2effa','#f9f7ff','#fefcff','#302442','#685a7e','#6940ac','#6f42b9','#b39ae7','#ffecdc']
  };
  const contrastDefaults={gold:'clear',rose:'clear',ink:'clear',folio:'book'};
  const readingStyles={standard:'Standard',clear:'Clear',book:'Book'};
  const accents = {
    auto:['Palette default'],blue:['Cobalt','#a2c7ff','#265bbd'],
    violet:['Violet','#cab4ff','#7144bd'],pink:['Rose','#ffabc4','#ae3059'],
    amber:['Amber','#ffcf86','#925712'],green:['Jade','#6be2bf','#006c55']
  };
  // Presets reference existing palettes. Keep saved manual overrides separate
  // so selecting a preset, even on the same palette, never erases Custom.
  const presets={
    focus:{name:'Deep Focus',palette:'gold',style:'clear',size:20,short:true,description:'Quiet study',icon:'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5M8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0'},
    midnight:{name:'Midnight',palette:'black',style:'clear',size:18,short:false,description:'Pure black',icon:'M20 15a9 9 0 0 1-11-11A9 9 0 1 0 20 15Z'},
    precision:{name:'Precision',palette:'glacier',style:'clear',size:16,short:false,description:'Technical notes',icon:'m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16'},
    paper:{name:'Paper',palette:'ink',style:'clear',size:18,short:false,description:'Proofreading',icon:'M5 3h10l4 4v14H5zM14 3v5h5M9 12h6m-6 4h4'},
    book:{name:'Book',palette:'folio',style:'book',size:20,short:false,description:'Long reads',icon:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14'}
  };
  const system = matchMedia('(prefers-color-scheme: dark)');
  let preview,previewTone;
  const systemTone=()=>system.matches?'dark':'light';
  const toneOf=p=>p.mode==='system'?systemTone():p.mode;
  const valid = (id,mode) => Object.hasOwn(palettes,id) && palettes[id][1]===mode;
  function preferences(settings) {
    const {theme,appearance={}}=settings;
    const mode=theme==='system'?'system':valid(theme,'light')?'light':'dark';
    const p={mode,
      light:valid(theme,'light')?theme:valid(appearance?.light,'light')?appearance.light:'light',
      dark:valid(theme,'dark')?theme:valid(appearance?.dark,'dark')?appearance.dark:'dark',
      presets:{}, custom:{}, accents:{}, reading:{}, readingSize:{}, shortLines:{}, sceneryByMode:{}, scenery:appearance?.scenery!==false};
    for(const tone of ['light','dark']){
      const landscape=appearance?.sceneryByMode?.[tone];
      p.sceneryByMode[tone]=typeof landscape==='boolean'?landscape:p.scenery;
      const key=appearance?.presets?.[tone];
      if(Object.hasOwn(presets,key)&&presets[key].palette===p[tone]){
        p.presets[tone]=key;
        const saved=appearance?.custom?.[tone];
        p.custom[tone]=valid(saved,tone)?saved:p[tone];
      }else p.custom[tone]=p[tone];
    }
    // Migrate the old global override to the saved palette(s) only. Preview
    // owns this copy so Cancel never mutates the workspace preferences.
    for(const id of Object.keys(palettes)){
      const legacy=!appearance?.accents && (mode==='system' ? [p.light,p.dark].includes(id) : id===p[mode]);
      const choice=appearance?.accents?.[id] ?? (legacy ? appearance?.accent : null);
      if(Object.hasOwn(accents,choice)) p.accents[id]=choice;
      const style=appearance?.reading?.[id];
      if(Object.hasOwn(readingStyles,style)) p.reading[id]=style;
      const size=appearance?.readingSize?.[id];
      if(Number.isInteger(size)&&size>=16&&size<=40) p.readingSize[id]=size;
      if(appearance?.shortLines?.[id]===true) p.shortLines[id]=true;
    }
    return p;
  }
  const active=p=>p[p===preview?previewTone:toneOf(p)];
  const presetFor=(p,id)=>presets[p.presets[palettes[id][1]]];
  const accentFor=(p,id=active(p))=>presetFor(p,id)?'auto':p.accents[id]||'auto';
  const readingFor=(p,id)=>presetFor(p,id)?.style || p.reading[id] || contrastDefaults[id] || 'standard';
  const sizeFor=(p,id)=>presetFor(p,id)?.size || p.readingSize[id] || (readingFor(p,id)==='book'?20:18);
  const shortFor=(p,id)=>presetFor(p,id)?.short ?? !!p.shortLines[id];
  const sceneryFor=(p,id)=>!presetFor(p,id)&&p.sceneryByMode[palettes[id][1]];
  const labelFor=(p,tone)=>presets[p.presets[tone]]?.name || 'Custom · '+palettes[p[tone]][0];
  // Keep custom accents dark enough to read against the two light papers.
  const strongAccents={blue:'#003f91',violet:'#562e89',pink:'#8d153f',amber:'#6a4108',green:'#005341'};
  function colorsFor(p,id) {
    const [,mode,bg,header,card,fg,muted,accent,action,horizon,sun]=palettes[id];
    const key=accentFor(p,id);
    const [,bright,base]=accents[key];
    const deep=Object.hasOwn(contrastDefaults,id)?strongAccents[key]:base;
    return {'--bg':bg,'--header-bg':header,'--card':card,'--fg':fg,'--muted':muted,
      '--acc':(mode==='dark'?bright:deep)||accent,'--action':deep||action,
      '--horizon':horizon,'--sun':sun};
  }
  function paint(settings) {
    const p=preview || preferences(settings);
    const id=active(p);
    const [name,mode,bg,header]=palettes[id];
    const root=document.documentElement;
    const changed=root.dataset.palette!==id;
    const accentChanged=root.dataset.accentMode!==accentFor(p);
    root.dataset.theme=mode;
    root.dataset.palette=id;
    root.toggleAttribute('data-black',bg==='#000000');
    root.toggleAttribute('data-contrast',Object.hasOwn(contrastDefaults,id));
    root.dataset.readingStyle=readingFor(p,id);
    root.toggleAttribute('data-short-lines',shortFor(p,id));
    root.style.setProperty('--read-size',(sizeFor(p,id)/16)+'rem');
    root.dataset.accentMode=accentFor(p);
    root.dataset.scenery=String(sceneryFor(p,id));
    const colors=colorsFor(p,id);
    for(const [key,value] of Object.entries(colors)) root.style.setProperty(key,value);
    if(changed || accentChanged){
      applyWorkspaceIcon(colors,mode);
    }
    if(changed){
      const scene=document.querySelector('.daily-heading .landscape');
      if(scene) scene.innerHTML=scenery(id);
    }
    if(!preview){
      // Standalone screens can use the same colors without requesting the DB.
      const cache={mode:p.mode,ids:{light:p.light,dark:p.dark},scenery:sceneryFor(p,id),
        sceneryByMode:{light:sceneryFor(p,p.light),dark:sceneryFor(p,p.dark)},
        light:colorsFor(p,p.light),dark:colorsFor(p,p.dark)};
      try{
        const json=JSON.stringify(cache);
        if(localStorage.getItem('un.colors')!==json) localStorage.setItem('un.colors',json);
      }catch{}
    }
    document.querySelector('meta[name="theme-color"]').content=header;
    document.getElementById('themeToggle').title='Appearance · '+name;
  }

  function open() {
    if (!window.db?.settings || preview) return;
    preview=preferences(db.settings);
    previewTone=toneOf(preview);
    const dialog=document.createElement('dialog');
    dialog.id='appearance';
    dialog.setAttribute('aria-labelledby','appearanceTitle');
    const contrastCards=Object.keys(contrastDefaults).map(id=>{
      const [name,mode,,,paper,ink,,accent]=palettes[id];
      return `<button class="contrast-card" data-choice="${id}" data-tone="${mode}"
        style="--paper:${paper};--ink:${ink};--ribbon:${accent}">
        <span aria-hidden="true">A<i>a</i></span>${name}</button>`;
    }).join('');
    const cards=Object.entries(palettes).filter(([id])=>!Object.hasOwn(contrastDefaults,id)).map(([id,[name,mode,bg,header,card,fg,muted,accent,action,horizon,sun]])=>
      `<button class="theme-card" data-choice="${id}" data-tone="${mode}" style="--sky:${header};--horizon:${horizon};--sun:${sun};--ridge:${mode==='dark'?bg:action}">
        <span class="landscape">${scenery(id)}</span>
        <span class="theme-caption">${name}<span class="inks" aria-hidden="true">${[card,horizon,accent].map(c=>`<i style="background:${c}"></i>`).join('')}</span></span>
      </button>`).join('');
    const custom={name:'Custom',description:'Your settings',icon:'M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zM13 15h4v4h-4z'};
    const choices=Object.entries({...presets,custom}).map(([key,item])=>{
      const colors=item.palette?palettes[item.palette]:null;
      const swatch=colors?`--paper:${colors[4]};--ink:${colors[5]};--detail:${colors[6]};--symbol:${colors[7]}`:'';
      return `<button class="preset" data-preset="${key}" role="radio" style="${swatch}">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${item.icon}"/></svg>
        <strong>${item.name}</strong><small>${item.description}</small></button>`;
    }).join('');
    dialog.innerHTML=`<div class="appearance-head"><h2 id="appearanceTitle">Appearance</h2>
      <button class="theme-close" aria-label="Close appearance">×</button></div>
      <div class="appearance-body">
        <div class="appearance-line"><strong>Choose one preset</strong><label><input type="checkbox" id="followSystem"> Follow system</label></div>
        <div class="system-choices" hidden>
          <button data-side="light">Light <small></small><span></span></button>
          <button data-side="dark">Dark <small></small><span></span></button>
        </div>
        <div class="preset-grid" role="radiogroup" aria-label="Appearance preset">${choices}</div>
        <div class="type-sample">
          <div class="sample-meta"></div>
          <p>What changes when a robot learns from a <strong>single demonstration</strong>?</p>
        </div>
        <details class="appearance-custom">
          <summary>Customize appearance</summary>
          <p>Changing a setting creates a custom look.</p>
        <div class="appearance-line reading-choices"><strong>Reading style</strong>
          <div role="group" aria-label="Reading style">
            ${Object.entries(readingStyles).map(([key,label])=>`<button data-style-choice="${key}">${label}</button>`).join('')}
          </div>
        </div>
          <div class="reading-adjust">
            <label><input type="checkbox" id="shortLines"> Short lines</label>
            <div role="group" aria-label="Reading size">
              <button data-resize="-2" aria-label="Smaller reading text">A−</button>
              <output aria-label="Reading size"></output>
              <button data-resize="2" aria-label="Larger reading text">A+</button>
            </div>
          </div>
        <strong>High contrast</strong>
        <div class="contrast-grid">${contrastCards}</div>
        <strong>More themes</strong>
        <div class="theme-grid">${cards}</div>
        <div class="appearance-line"><strong>Accent <small class="accent-name"></small></strong><div class="accent-grid" role="group" aria-label="Accent color">
        ${Object.entries(accents).map(([id,[label,bright,deep]])=>`<button data-accent="${id}" title="${label}" aria-label="${label}" style="--swatch:${deep||'var(--default-ink)'}"></button>`).join('')}
        </div></div>
        <label class="scene-option"><input id="showScenery" type="checkbox"> Show landscape on Today</label>
        </details>
      </div>
      <div class="appearance-actions"><span aria-live="polite"></span><button class="btn" data-cancel>Cancel</button><button class="btn acc" data-apply>Apply</button></div>`;
    document.body.append(dialog);
    const find=s=>dialog.querySelector(s);
    const advanced=find('.appearance-custom');
    const presetButtons=[...dialog.querySelectorAll('[data-preset]')];
    function refresh() {
      paint(db.settings);
      const id=active(preview);
      const key=accentFor(preview);
      find('.accent-name').textContent=key==='auto'?'Default':accents[key][0];
      dialog.style.setProperty('--default-ink',palettes[id][7]);
      find('#followSystem').checked=preview.mode==='system';
      find('#showScenery').checked=sceneryFor(preview,id);
      const selected=preview.presets[previewTone]||'custom';
      for(const b of presetButtons){
        const checked=b.dataset.preset===selected;
        b.setAttribute('aria-checked',String(checked));
        b.tabIndex=checked?0:-1;
      }
      const automatic=preview.mode==='system';
      find('.system-choices').hidden=!automatic;
      for(const b of dialog.querySelectorAll('[data-side]')){
        const side=b.dataset.side;
        b.querySelector('span').textContent=labelFor(preview,side);
        b.setAttribute('aria-pressed',String(side===previewTone));
        b.querySelector('small').textContent=side===systemTone()?'· In use':'';
      }
      const style=readingFor(preview,id);
      find('.sample-meta').textContent=[automatic&&(previewTone==='dark'?'Dark preview':'Light preview'),palettes[id][0],readingStyles[style],
        style!=='standard'&&sizeFor(preview,id)+' px',style!=='standard'&&shortFor(preview,id)&&'Short lines',
        key!=='auto'&&accents[key][0]].filter(Boolean).join(' · ');
      find('.reading-adjust').hidden=readingFor(preview,id)==='standard';
      find('#shortLines').checked=shortFor(preview,id);
      const size=sizeFor(preview,id);
      find('output').textContent=size+' px';
      find('[data-resize="-2"]').disabled=size<=16;
      find('[data-resize="2"]').disabled=size>=40;
      dialog.querySelectorAll('[data-choice]').forEach(b=>{
        const selected=b.dataset.choice===id;
        b.setAttribute('aria-pressed',String(selected));
      });
      dialog.querySelectorAll('[data-style-choice]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.styleChoice===readingFor(preview,id))));
      dialog.querySelectorAll('[data-accent]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.accent===accentFor(preview))));
      find('[aria-live]').textContent=(automatic?'System now · ':'Selected · ')+labelFor(preview,toneOf(preview));
    }
    function selectTone(tone){
      previewTone=tone;
      if(preview.mode!=='system') preview.mode=tone;
    }
    for(const b of dialog.querySelectorAll('[data-side]')) b.onclick=()=>{
      selectTone(b.dataset.side);
      refresh();
    };
    function selectPreset(key){
      if(key==='custom'){
        delete preview.presets[previewTone];
        preview[previewTone]=preview.custom[previewTone];
        advanced.open=true;
      }else{
        const id=presets[key].palette;
        selectTone(palettes[id][1]);
        preview.presets[previewTone]=key;
        preview[previewTone]=id;
        advanced.open=false;
      }
      refresh();
    }
    presetButtons.forEach((b,i)=>{
      b.onclick=event=>{
        selectPreset(b.dataset.preset);
        if(advanced.open && event.detail) advanced.querySelector('summary').scrollIntoView({block:'nearest'});
      };
      b.onkeydown=event=>{
        const step={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[event.key];
        if(!step) return;
        event.preventDefault();
        const next=presetButtons[(i+step+presetButtons.length)%presetButtons.length];
        next.click();
        next.focus();
      };
    });
    // Editing a preset starts from its visible values, without modifying
    // the built-in definition or the other palettes' reading preferences.
    function customize(){
      const id=active(preview);
      const preset=presetFor(preview,id);
      if(preset){
        preview.reading[id]=preset.style;
        preview.readingSize[id]=preset.size;
        preview.shortLines[id]=preset.short;
        preview.accents[id]='auto';
        preview.sceneryByMode[previewTone]=false;
        delete preview.presets[previewTone];
        preview.custom[previewTone]=id;
      }
      return id;
    }
    dialog.querySelectorAll('[data-choice]').forEach(b=>b.onclick=()=>{
      const {tone,choice}=b.dataset;
      if(choice===active(preview)) return;
      selectTone(tone);
      delete preview.presets[tone];
      preview[tone]=preview.custom[tone]=choice;
      refresh();
    });
    dialog.querySelectorAll('[data-style-choice]').forEach(b=>b.onclick=()=>{
      if(readingFor(preview,active(preview))===b.dataset.styleChoice) return;
      preview.reading[customize()]=b.dataset.styleChoice;
      refresh();
    });
    dialog.querySelectorAll('[data-accent]').forEach(b=>b.onclick=()=>{
      if(accentFor(preview)===b.dataset.accent) return;
      preview.accents[customize()]=b.dataset.accent;
      refresh();
    });
    dialog.querySelectorAll('[data-resize]').forEach(b=>b.onclick=()=>{
      const id=customize();
      preview.readingSize[id]=Math.min(40,Math.max(16,sizeFor(preview,id)+Number(b.dataset.resize)));
      refresh();
    });
    find('#shortLines').onchange=ev=>{preview.shortLines[customize()]=ev.target.checked;refresh();};
    find('#followSystem').onchange=ev=>{
      preview.mode=ev.target.checked?'system':previewTone;
      previewTone=toneOf(preview);
      refresh();
    };
    find('#showScenery').onchange=ev=>{customize();preview.sceneryByMode[previewTone]=ev.target.checked;refresh();};
    function systemChanged(){
      if(preview.mode==='system'){previewTone=systemTone();refresh();}
    }
    function finish(commit=false) {
      if (commit) {
        previewTone=toneOf(preview);
        const {mode,...options}=preview;
        db.settings.theme=mode==='system'?'system':active(preview);
        db.settings.appearance={...options,scenery:sceneryFor(preview,active(preview)),accent:accentFor(preview)};
      }
      preview=null;
      system.removeEventListener('change',systemChanged);
      dialog.close();dialog.remove();paint(db.settings);
      if (commit) save();
    }
    find('[data-apply]').onclick=()=>finish(true);
    find('[data-cancel]').onclick=find('.theme-close').onclick=()=>finish();
    dialog.oncancel=ev=>{ev.preventDefault();finish();};
    dialog.onclick=ev=>{
      if (ev.target!==dialog) return;
      const r=dialog.getBoundingClientRect();
      if(ev.clientX<r.left||ev.clientX>r.right||ev.clientY<r.top||ev.clientY>r.bottom) finish();
    };
    dialog.onkeydown=ev=>ev.stopPropagation();
    system.addEventListener('change',systemChanged);
    refresh();dialog.showModal();
  }
  system.addEventListener('change',()=>{if (!preview && window.db?.settings?.theme==='system') paint(db.settings);});
  return {paint,open,scenery};
})();
