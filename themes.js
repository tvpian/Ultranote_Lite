// Keep data-theme as the effective light/dark mode for older components.
// Workspace settings contain only palette IDs and preferences.
const Appearance = (() => {
  const scenery=workspaceScenery;
  const palettes = {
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
  const accents = {
    auto:['Palette default'],blue:['Cobalt','#a2c7ff','#265bbd'],
    violet:['Violet','#cab4ff','#7144bd'],pink:['Rose','#ffabc4','#ae3059'],
    amber:['Amber','#ffcf86','#925712'],green:['Jade','#6be2bf','#006c55']
  };
  const system = matchMedia('(prefers-color-scheme: dark)');
  let preview;
  const valid = (id,mode) => Object.hasOwn(palettes,id) && palettes[id][1]===mode;
  function preferences(settings) {
    const {theme,appearance={}}=settings;
    const mode=theme==='system'?'system':valid(theme,'light')?'light':'dark';
    const p={mode,
      light:valid(theme,'light')?theme:valid(appearance?.light,'light')?appearance.light:'light',
      dark:valid(theme,'dark')?theme:valid(appearance?.dark,'dark')?appearance.dark:'dark',
      accents:{}, scenery:appearance?.scenery!==false};
    // Migrate the old global override to the saved palette(s) only. Preview
    // owns this copy so Cancel never mutates the workspace preferences.
    for(const id of Object.keys(palettes)){
      const legacy=!appearance?.accents && (mode==='system' ? [p.light,p.dark].includes(id) : id===p[mode]);
      const choice=appearance?.accents?.[id] ?? (legacy ? appearance?.accent : null);
      if(Object.hasOwn(accents,choice)) p.accents[id]=choice;
    }
    return p;
  }
  const active = p => p[p.mode==='system'?(system.matches?'dark':'light'):p.mode];
  const accentFor = p => p.accents[active(p)] || 'auto';
  function colorsFor(p,id) {
    const [,mode,bg,header,card,fg,muted,accent,action,horizon,sun]=palettes[id];
    const [,bright,deep]=accents[p.accents[id]||'auto'];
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
    root.dataset.accentMode=accentFor(p);
    root.dataset.scenery=String(p.scenery);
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
      const cache={mode:p.mode,ids:{light:p.light,dark:p.dark},scenery:p.scenery,light:colorsFor(p,p.light),dark:colorsFor(p,p.dark)};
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
    const dialog=document.createElement('dialog');
    dialog.id='appearance';
    dialog.setAttribute('aria-labelledby','appearanceTitle');
    const cards=Object.entries(palettes).map(([id,[name,mode,bg,header,card,fg,muted,accent,action,horizon,sun]])=>
      `<button class="theme-card" data-choice="${id}" data-tone="${mode}" style="--sky:${header};--horizon:${horizon};--sun:${sun};--ridge:${mode==='dark'?bg:action}">
        <span class="landscape">${scenery(id)}</span>
        <span class="theme-caption">${name}<span class="inks" aria-hidden="true">${[card,horizon,accent].map(c=>`<i style="background:${c}"></i>`).join('')}</span></span>
      </button>`).join('');
    dialog.innerHTML=`<div class="appearance-head"><h2 id="appearanceTitle">Appearance</h2>
      <button class="theme-close" aria-label="Close appearance">×</button></div>
      <div class="appearance-body">
        <div class="appearance-line"><strong>Color theme</strong><label><input type="checkbox" id="followSystem"> Follow system</label></div>
        <div class="theme-grid">${cards}</div>
        <div class="appearance-line"><strong>Accent <small class="accent-name"></small></strong><div class="accent-grid" role="group" aria-label="Accent color">
        ${Object.entries(accents).map(([id,[label,bright,deep]])=>`<button data-accent="${id}" title="${label}" aria-label="${label}" style="--swatch:${deep||'var(--default-ink)'}"></button>`).join('')}
        </div></div>
        <label class="scene-option"><input id="showScenery" type="checkbox"> Show landscape on Today</label>
      </div>
      <div class="appearance-actions"><span aria-live="polite"></span><button class="btn" data-cancel>Cancel</button><button class="btn acc" data-apply>Apply</button></div>`;
    document.body.append(dialog);
    const find=s=>dialog.querySelector(s);
    function refresh() {
      paint(db.settings);
      const id=active(preview);
      const key=accentFor(preview);
      find('.accent-name').textContent=key==='auto'?'Default':accents[key][0];
      dialog.style.setProperty('--default-ink',palettes[id][7]);
      find('#followSystem').checked=preview.mode==='system';
      find('#showScenery').checked=preview.scenery;
      dialog.querySelectorAll('[data-choice]').forEach(b=>{
        const selected=preview.mode==='system'?preview[b.dataset.tone]===b.dataset.choice:b.dataset.choice===id;
        b.setAttribute('aria-pressed',String(selected));
      });
      dialog.querySelectorAll('[data-accent]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.accent===accentFor(preview))));
      find('[aria-live]').textContent=preview.mode==='system'?
        'Light: '+palettes[preview.light][0]+' · Dark: '+palettes[preview.dark][0]:palettes[id][0];
    }
    dialog.querySelectorAll('[data-choice]').forEach(b=>b.onclick=()=>{
      const {tone,choice}=b.dataset;
      preview[tone]=choice;
      if(preview.mode!=='system') preview.mode=tone;
      refresh();
    });
    dialog.querySelectorAll('[data-accent]').forEach(b=>b.onclick=()=>{preview.accents[active(preview)]=b.dataset.accent;refresh();});
    find('#followSystem').onchange=ev=>{preview.mode=ev.target.checked?'system':palettes[active(preview)][1];refresh();};
    find('#showScenery').onchange=ev=>{preview.scenery=ev.target.checked;refresh();};
    function finish(commit=false) {
      if (commit) {
        const {mode,...options}=preview;
        db.settings.theme=mode==='system'?'system':active(preview);
        db.settings.appearance={...options,accent:accentFor(preview)};
      }
      preview=null;
      system.removeEventListener('change',refresh);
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
    system.addEventListener('change',refresh);
    refresh();dialog.showModal();
  }
  system.addEventListener('change',()=>{if (!preview && window.db?.settings?.theme==='system') paint(db.settings);});
  return {paint,open,scenery};
})();
