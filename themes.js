// Keep data-theme as the effective light/dark mode for older components.
// Workspace settings contain only palette IDs and preferences.
const Appearance = (() => {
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
      const fill=colors['--action'];
      const mark=mode==='dark'?colors['--acc']:'#fff';
      const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
        <rect width="64" height="64" rx="16" fill="${fill}"/>
        <path fill="white" d="M13 14h10v20a9 9 0 0 0 18 0v-8h10v8a19 19 0 0 1-38 0z"/>
        <path fill="${mark}" d="m29 21 9-10h17L45 21z"/></svg>`;
      const icon='data:image/svg+xml,'+encodeURIComponent(svg);
      document.querySelector('.brand img').src=icon;
      document.querySelector('link[rel=icon][type="image/svg+xml"]').href=icon;
    }
    if(changed){
      const scene=document.querySelector('.daily-heading .landscape');
      if(scene) scene.innerHTML=scenery(id);
    }
    if(!preview){
      // Standalone screens can use the same colors without requesting the DB.
      const cache={mode:p.mode,light:colorsFor(p,p.light),dark:colorsFor(p,p.dark)};
      try{
        const json=JSON.stringify(cache);
        if(localStorage.getItem('un.colors')!==json) localStorage.setItem('un.colors',json);
      }catch{}
    }
    document.querySelector('meta[name="theme-color"]').content=header;
    document.getElementById('themeToggle').title='Appearance · '+name;
  }

  // Use identical art in the picker and on Today, including during live preview.
  function scenery(id=document.documentElement.dataset.palette) {
    if(['glacier','ember','canopy'].includes(id)){
      const stars=Array.from({length:40},(_,i)=>`<circle cx="${i*97%480}" cy="${4+i*i*13%66}" r="${.45+i%3*.3}"/>`).join('');
      const scene={
        glacier:`<g stroke="var(--sun)" fill="none" stroke-linecap="round">
          <ellipse cx="342" cy="52" rx="28" ry="28" fill="var(--horizon)"/>
          <ellipse cx="342" cy="52" rx="62" ry="9" transform="rotate(-21 342 52)" stroke-width="3"/>
          <path d="M185 57l43-20m-12 26 23-10m163-19 38-17" opacity=".6"/>
          </g><path fill="var(--ridge)" opacity=".55" d="M0 80 188 48 247 80 301 58 339 88 396 64 480 93V136H0Z"/>
          <path fill="var(--ridge)" d="M0 70 171 93 252 48 317 108 360 98 420 41 480 80V136H0Z"/>
          <path d="M198 78 252 48 233 77 236 63M360 98 420 41 397 89 404 66M420 41 460 67 428 53" fill="var(--sun)"/>
          <path d="M205 107H428L333 112 383 115 266 120 341 114Z" fill="var(--horizon)"/>`,
        ember:`<circle cx="342" cy="72" r="48" fill="var(--sun)"/>
          <path d="M278 67H408M282 74H403M285 82H413M288 92H407" stroke="var(--horizon)" stroke-width="3"/>
          <path fill="var(--ridge)" opacity=".62" d="M0 65Q137 46 268 84T480 60V136H0Z"/>
          <path fill="var(--ridge)" d="M0 98Q90 133 195 87T364 102Q414 73 480 79V136H0Z"/>
          <path fill="var(--horizon)" d="M480 79Q411 72 313 122L260 136Q444 84 480 98M95 136Q233 45 311 80Q243 62 199 113Z"/>
          <path d="M383 118Q431 94 480 99M167 97Q246 58 290 75" stroke="var(--sun)" opacity=".8" fill="none"/>`,
        canopy:`<path d="M370 19a29 29 0 1 0 16 45 32 32 0 0 1-16-45" fill="var(--sun)"/>
          <path d="M0 84Q151 12 280 87T480 58V136H0Z" fill="var(--ridge)" opacity=".45"/>
          <path d="M0 66Q242 112 316 106T480 69V136H0Z" fill="var(--ridge)"/>
          ${Array.from({length:26},(_,i)=>{
            const x=130+14*i,y=109-Math.pow((x-320)/30,2);
            return `<path transform="translate(${x} ${y}) scale(${.28+(i*7%11)/10})" fill="var(--ridge)" d="M0-57-10-31H-5L-16-14H-9L-20 0H20L9-14H16L5-31H10Z"/>`;
          }).join('')}
          <path fill="var(--horizon)" d="M338 103Q393 106 337 113T363 136H271Q273 123 320 115T338 103Z"/>`
      };
      return `<svg class="vista" viewBox="0 0 480 136" aria-hidden="true" preserveAspectRatio="xMaxYMid slice"><g fill="var(--sun)">${stars}</g>${scene[id]}</svg>`;
    }
    return `<svg class="vista" viewBox="0 0 480 136" aria-hidden="true" preserveAspectRatio="xMaxYMid slice">
      <circle fill="var(--sun)" opacity=".10" cx="326" cy="62" r="61"/>
      <circle fill="var(--sun)" opacity=".16" cx="326" cy="62" r="42"/>
      <circle fill="var(--sun)" cx="326" cy="62" r="25"/>
      <g class="stars" fill="#fff" opacity=".85">${Array.from({length:25},(_,i)=>`<circle cx="${(i*97)%480}" cy="${5+i*i*13%61}" r="${.55+i%3*.34}"/>`).join('')}</g>
      <g fill="none" stroke="var(--ridge)" stroke-width="1.6" stroke-linecap="round">
        <path d="M233 40q6-1 9 4 2-5 9-6M253 32q4 0 6 3 2-4 6-4M248 50q4-1 6 3 1-4 5-4"/>
      </g>
      <g class="coast">
        <path fill="var(--ridge)" opacity=".38" d="M0 75 78 60 140 78 168 72 223 88H0ZM407 85 480 55V95H382Z"/>
        <path fill="var(--ridge)" opacity=".52" d="M0 84H480V136H0Z"/>
        <path fill="none" stroke="var(--sun)" stroke-linecap="round" stroke-width="2" opacity=".65" d="M305 87h44m-37 5h29m-37 5h17m10 0h14m-42 7h24m-11 7h35m-49 7h15m14 0h29m-65 8h48"/>
        <path fill="var(--ridge)" d="M0 84Q95 92 180 120L251 136H0ZM336 136 385 115 402 96 427 90 447 97 480 90V136Z"/>
        <path fill="var(--ridge)" d="M403 100 409 56H423L429 100ZM406 56V52H426V56ZM408 42 416 34 424 42Z"/>
        <path fill="var(--sun)" stroke="var(--ridge)" stroke-width="3" d="M410 43H422V53H410Z"/>
        <path fill="var(--sun)" opacity=".22" d="M410 45 260 7 248 48 410 51Z"/>
        <path fill="var(--sun)" d="M414 65h4v6h-4zM414 79h4v6h-4z"/>
      </g>
      <g class="peaks">
      <path fill="var(--ridge)" opacity=".32" d="M0 95 90 47 144 75 202 49 255 79 285 64 323 81 387 42 441 75 480 55V136H0Z"/>
      <path fill="var(--ridge)" opacity=".58" d="m0 79 68-16 32 14 49-23 61 38 54-11 41 15 74-23 17 4 45-24 39 7v76H0Z"/>
      <path fill="var(--ridge)" opacity=".86" d="M0 70Q60 53 154 89T286 106Q370 94 418 73T480 72V136H0Z"/>
      <path fill="var(--horizon)" d="M286 103q-35 4-5 7t-23 8q-41 5-48 18h96q-86-10-20-17t-3-11q-12-1 3-5Z"/>
      <path fill="var(--ridge)" d="M0 87Q76 88 233 136H0ZM480 82Q433 91 316 136H480Z"/>
      ${[14,36,50,72,89,110,136,148,166,365,379,400,411,426,445,461,476].map((x,i)=>
        `<path fill="var(--ridge)" transform="translate(${x} ${Math.floor(87+Math.min(x,480-x)*.26)}) scale(${.35+(i*7%9)*.08})" d="M0-56-8-34H-4L-12-19H-7L-16 0H-2V8H2V0H16L7-19H12L4-34H8Z"/>`).join('')}
      </g>
    </svg>`;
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
