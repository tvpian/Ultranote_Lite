// Standalone pages use only validated colors from this browser. Capture and
// sign-in inline this file so they never wait for a workspace or theme request.
(() => {
  try {
    const cache=JSON.parse(localStorage.getItem('un.colors'));
    if(!cache) return;
    const system=matchMedia('(prefers-color-scheme: dark)');
    const startup=document.currentScript?.hasAttribute('data-startup');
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
      root.dataset.theme=mode;
      root.toggleAttribute('data-black',colors['--bg']==='#000000');
    }
    apply();
    if(!startup) system.addEventListener('change',apply);
  } catch { /* Storage is optional, including in private browsing. */ }
})();
