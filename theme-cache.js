// The login, loading screen and live workspace use the same mark.
function applyWorkspaceIcon(colors,mode){
  const fill=colors['--action'];
  const mark=mode==='dark'?colors['--acc']:'#fff';
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect width="64" height="64" rx="16" fill="${fill}"/>
    <path fill="white" d="M13 14h10v20a9 9 0 0 0 18 0v-8h10v8a19 19 0 0 1-38 0z"/>
    <path fill="${mark}" d="m29 21 9-10h17L45 21z"/></svg>`;
  const icon='data:image/svg+xml,'+encodeURIComponent(svg);
  document.documentElement.style.setProperty('--workspace-icon','url("'+icon+'")');
  const brand=document.querySelector('.brand img');
  if(brand) brand.src=icon;
  const favicon=document.querySelector('link[rel=icon][type="image/svg+xml"]');
  if(favicon) favicon.href=icon;
}

// Standalone pages use only validated colors from this browser. Capture and
// sign-in inline this file so they never wait for a workspace or theme request.
(() => {
  const startup=document.currentScript?.hasAttribute('data-startup');
  const entry=startup || document.currentScript?.hasAttribute('data-login');
  if(entry) applyWorkspaceIcon({'--action':'#686868','--acc':'#ffffff'},'dark');
  try {
    const cache=JSON.parse(localStorage.getItem('un.colors'));
    if(!cache) return;
    const system=matchMedia('(prefers-color-scheme: dark)');
    function apply(){
      const mode=cache.mode==='system'?(system.matches?'dark':'light'):cache.mode;
      if(!['light','dark'].includes(mode)) return;
      const colors=cache[mode];
      const keys=['--bg','--card','--fg','--muted','--acc','--action'];
      if(!keys.every(k=>typeof colors?.[k]==='string' && /^#[a-f0-9]{6}$/i.test(colors[k]))) return;
      const root=document.documentElement;
      if(startup){
        root.dataset.palette='cached';
        root.style.setProperty('--header-bg',colors['--bg']);
      }else root.style.colorScheme=mode;
      for(const key of keys) root.style.setProperty(key,colors[key]);
      if(entry){
        const id=cache.ids?.[mode];
        if(!startup && typeof id==='string' && /^[a-z]{1,20}$/.test(id)) root.dataset.palette=id;
        for(const key of ['--header-bg','--sun','--horizon']){
          if(typeof colors[key]==='string' && /^#[a-f0-9]{6}$/i.test(colors[key])) root.style.setProperty(key,colors[key]);
        }
        root.dataset.scenery=String((cache.sceneryByMode?.[mode]??cache.scenery)!==false);
        const bar=document.querySelector('meta[name="theme-color"]');
        if(bar) bar.content=root.style.getPropertyValue('--header-bg') || colors['--bg'];
        applyWorkspaceIcon(colors,mode);
      }
      root.dataset.theme=mode;
      root.toggleAttribute('data-black',colors['--bg']==='#000000');
    }
    apply();
    if(!startup) system.addEventListener('change',apply);
  } catch { /* Storage is optional, including in private browsing. */ }
})();
