// Use identical art in the picker and on Today, including during live preview.
function workspaceScenery(id=document.documentElement.dataset.palette) {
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
