const express  = require('express');
const compression = require('compression');
const fs       = require('fs');
const path     = require('path');
const session  = require('express-session');
const FileStore = require('session-file-store')(session);

// PM2 supplies these through ecosystem.config.js. Direct starts on recent
// Node releases can use the same ignored .env without shell interpolation.
const envFile = path.join(__dirname,'.env');
if (fs.existsSync(envFile) && process.loadEnvFile) process.loadEnvFile(envFile);

const phoneCapture = require('./phone-capture');
const app      = express();
const PORT     = process.env.PORT || 3366;
const DATA_FILE = path.join(__dirname, 'data.json');
const BACKUPS_DIR = path.join(__dirname, 'backups');
const BACKUP_BASE = path.join(BACKUPS_DIR, 'data.json.bak');
try { fs.mkdirSync(BACKUPS_DIR, { recursive: true }); } catch (_) {}
const SESSIONS_DIR = path.join(__dirname, '.sessions');
const ATTACHMENTS_DIR = path.join(__dirname, 'attachments');
try { fs.mkdirSync(ATTACHMENTS_DIR, { recursive: true }); } catch (_) {}

const MAX_ATTEMPTS = 5;          // tries before temporary lockout
const LOCK_MS = 2 * 60 * 1000;   // 2 minutes lock


// A password is required for a network listener.
const APP_PASSWORD = process.env.APP_PASSWORD?.trim() || null;
const HOST = process.env.HOST || (APP_PASSWORD ? '0.0.0.0' : '127.0.0.1');
if (!APP_PASSWORD && !['127.0.0.1','::1'].includes(HOST)) {
  throw Error('Set APP_PASSWORD before enabling network access.');
}
// Session secret: prefer env var; fall back to a stable file-based secret so
// existing cookies still validate across restarts without forcing re-login.
const SESSION_SECRET = process.env.SESSION_SECRET || (() => {
  const secretFile = path.join(__dirname, '.session-secret');
  try {
    if (fs.existsSync(secretFile)) return fs.readFileSync(secretFile, 'utf8').trim();
    const generated = require('crypto').randomBytes(48).toString('hex');
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    return generated;
  } catch (e) {
    console.warn('Could not persist session secret, using ephemeral one:', e.message);
    return require('crypto').randomBytes(48).toString('hex');
  }
})();

// Bearer token for external agents/integrations (Chrome extension skills,
// ChatGPT Custom GPT Actions, etc.) that can't do the interactive
// password+cookie login flow. Deliberately SEPARATE from APP_PASSWORD so
// revoking one doesn't affect the other, and deliberately opt-in: with no
// env var set, the whole /api/agent surface is disabled rather than falling
// back to a guessable default.
const AGENT_API_TOKEN = process.env.AGENT_API_TOKEN || null;
function isValidAgentToken(req) {
  if (!AGENT_API_TOKEN) return false;
  const header = req.get('Authorization') || '';
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!m) return false;
  const supplied = Buffer.from(m[1]);
  const expected = Buffer.from(AGENT_API_TOKEN);
  // Constant-time comparison so response timing can't leak the token.
  if (supplied.length !== expected.length) return false;
  return require('crypto').timingSafeEqual(supplied, expected);
}
// Paths reachable with a valid agent Bearer token instead of a session
// cookie. Deliberately narrow: read-only lookups (search/query/context) plus
// a single additive-only capture endpoint — NOT the full /api/db read/write
// used by the browser app itself, so a leaked token can create content but
// can never edit/delete existing records or overwrite the whole database.
const AGENT_TOKEN_PATHS = new Set(['/api/agent/capture', '/api/search', '/api/query', '/api/context']);

// Local-only installs may use loopback without a password.
const allowedIps = new Set(APP_PASSWORD ? [] : ['127.0.0.1', '::1']);

// Per-IP failed-login tracking. The existing per-session lockout in POST /login
// can be bypassed by clearing cookies. This adds a second gate keyed on source
// IP so a teammate on the LAN can't brute-force by wiping cookies between tries.
// Entries auto-expire LOCK_MS after the last failure.
const ipLoginFails = new Map(); // ip -> { attempts, lockedUntil }
function ipLockState(ip) {
  const rec = ipLoginFails.get(ip);
  if (!rec) return { attempts: 0, lockedUntil: 0 };
  if (rec.lockedUntil && rec.lockedUntil < Date.now() - LOCK_MS) {
    // Fully expired — reset so the user gets a fresh allowance.
    ipLoginFails.delete(ip);
    return { attempts: 0, lockedUntil: 0 };
  }
  return rec;
}

// Middlewares to parse JSON and URL‑encoded bodies
// Large limit needed because attachments (audio, images) are stored as base64 inside data.json
// Gzip compression. We now compress everything textual, including JSON. The
// previous skip was justified when data.json was multi-MB and dominated by
// poorly-compressible base64 attachments — attachments now live out-of-band
// (see /api/attachments), and the residual JSON (~1 MB) compresses ~5x for
// negligible CPU. Binary attachment responses are already excluded by the
// default compression filter.
app.use(compression({
  threshold: 1024,
  filter: (req, res) => {
    if (req.headers['x-no-compression']) return false;
    return compression.filter(req, res);
  },
}));
app.use(express.json({ limit: '100mb' }));
app.use(express.urlencoded({ extended: true, limit: '100mb' }));

// Session middleware – sessions persisted to disk via session-file-store so
// pm2 restarts and code reloads no longer log every device out.
app.use(session({
  store: new FileStore({
    path: SESSIONS_DIR,
    retries: 1,
    ttl: 24 * 60 * 60,        // seconds — match cookie maxAge
    reapInterval: 60 * 60,    // hourly cleanup of expired session files
    logFn: () => {}           // silence verbose info logs; errors still surface
  }),
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { 
    secure: false,    // Set to true if using HTTPS
    httpOnly: true,   // Prevent XSS attacks
    sameSite: 'lax',  // mitigate CSRF on top-level navigations
    maxAge: 24 * 60 * 60 * 1000 // 24 hours (instead of session-only)
  }
}));


let QUOTES = [];
try {
  const quotesPath = path.join(__dirname, 'quotes.json');
  const raw = fs.readFileSync(quotesPath, 'utf8');
  const parsed = JSON.parse(raw);
  if (parsed && Array.isArray(parsed.quotes)) {
    QUOTES = parsed.quotes.filter(q=> typeof q === 'string' && q.trim());
  }
} catch (e) {
  console.warn('Quotes load failed, using fallback sample.', e.message);
  QUOTES = [
    "Stay consistent—success will follow.",
    "Your focus determines your reality.",
    "Discipline beats motivation.",
    "Every day is a chance to improve.",
    "Progress, not perfection.",
    "Dream big, start small, act now.",
    "The secret to getting ahead is getting started."
  ];
}
if(!QUOTES.length){ QUOTES = ['Show up. Do the work.']; }

// Public app artwork is available on the sign-in screen too.
for(const icon of ['ultranote.svg','ultranote-32.png','ultranote-180.png','ultranote-192.png','ultranote-512.png']){
  app.get('/'+icon,(_req,res)=>res.sendFile(path.join(__dirname,icon)));
}

/**
 * Authentication middleware:
 *  – If the request IP is in allowedIps or this session has been authorized, allow the request.
 *  – Otherwise, redirect to /login.
 */
app.use((req, res, next) => {
  // Normalize IPv4‑mapped IPv6 addresses (e.g. ::ffff:192.168.0.5 → 192.168.0.5)
  const ip = req.ip.replace(/^::ffff:/, '');

  if (allowedIps.has(ip) || req.session.authorized) {
    return next();
  }
  if (req.path.startsWith('/api/') && !AGENT_TOKEN_PATHS.has(req.path)) {
    return res.status(401).json({error:'Sign in required'});
  }
  // Let the login routes through
  if (req.path === '/login' && ['GET','POST'].includes(req.method)) {
    return next();
  }
  // External agent integrations (Chrome extension skills, ChatGPT Actions, …)
  // authenticate via a Bearer token instead of a session cookie, and only
  // for the narrow whitelist of agent-facing endpoints — see AGENT_TOKEN_PATHS.
  if (AGENT_TOKEN_PATHS.has(req.path)) {
    if (isValidAgentToken(req)) return next();
    // JSON 401, not a /login redirect — the caller here is a script/agent,
    // not a browser navigation, so a redirect to an HTML login page would
    // just look like a confusing malformed response.
    return res.status(401).json({ error: 'Missing or invalid Authorization: Bearer <AGENT_API_TOKEN>' });
  }
  if(req.path==='/clip') return res.redirect('/login?dest=clip');
  // Keep the chooser payload in the fragment across sign-in. Redirects
  // inherit the original fragment when Location has no fragment of its own.
  if(phoneCapture.isCapture(req) && ['ask','study'].includes(req.query.dest)){
    const login=req.query.dest==='study'?'/login?dest=study':'/login';
    if(typeof req.query.capture==='string') return res.redirect(login+'#capture='+encodeURIComponent(req.query.capture));
    return res.redirect(login);
  }
  // Otherwise, force unauthenticated users to login
  return res.redirect('/login');
});

// === Login page (GET) with browser-local colors and sign-in errors ===
const loginScenery = fs.readFileSync(path.join(__dirname,'landscapes.js'),'utf8');
const standaloneTheme = fs.readFileSync(path.join(__dirname,'theme-cache.js'),'utf8');
app.get('/login', (req, res) => {
  const q = QUOTES[Math.floor(Math.random() * QUOTES.length)];

  const errType = req.query.err; // 'bad' | 'locked' | undefined
  const left = Number(req.query.left || 0);
  const msRemaining = Number(req.query.ms || 0);

  let errHtml = '';
  if (errType === 'bad') {
    errHtml = `<div class="err" role="alert">Incorrect password${left ? ` — ${left} attempt${left===1?'':'s'} left` : ''}.</div>`;
  } else if (errType === 'locked') {
    errHtml = `<div class="err" role="alert">Too many attempts. Try again in ${Math.ceil(msRemaining/1000)}s.</div>`;
  }

  res.set('Cache-Control','no-store');
  res.send(`<!DOCTYPE html>
<html lang="en" data-palette="black" data-theme="dark" data-black>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#000000">
<title>Sign in · UltraNote Lite</title>
<link rel="icon" type="image/svg+xml" href="/ultranote.svg">
<link rel="apple-touch-icon" href="/ultranote-180.png">
<script data-login>${standaloneTheme}</script>
<style>
:root {
  color-scheme:dark; --bg:#000; --card:#000; --fg:#f5f5f5; --muted:#c2c2c2; --acc:#fff;
  --action:#686868; --sun:#fff; --horizon:#444; --header-bg:#000; --ridge:var(--bg);
  --border:color-mix(in srgb,var(--muted) 36%,var(--card));
}
*{box-sizing:border-box}
body{
  margin:0; min-height:100svh; display:grid; place-items:center;
  font:15px/1.5 system-ui,sans-serif; color:var(--fg); background:var(--bg); padding:24px;
}
main{width:min(100%,434px); min-width:0}
.brand{display:flex; align-items:center; justify-content:center; gap:10px; margin-bottom:24px; font-size:22px; font-weight:750; letter-spacing:-.8px}
.brand small{font-size:15px; color:var(--muted); font-weight:500}
.mark{width:36px; height:36px; background:var(--workspace-icon) center/cover}
.card{overflow:hidden; background:var(--card); border:1px solid var(--border); border-radius:22px; box-shadow:0 14px 70px #0001}
.scene{background:linear-gradient(155deg,var(--header-bg),var(--horizon)); overflow:hidden; position:relative; aspect-ratio:3.35}
.vista{display:block; height:100%; width:100%}
[data-scenery=false] .scene,.coast,:is([data-palette=tide],[data-palette=light]) .peaks,[data-theme=light] .stars{display:none}
:is([data-palette=tide],[data-palette=light]) .coast{display:inline}
[data-theme=light]{--ridge:var(--action)}
form{padding:26px 32px 32px}
h1{font-size:25px; letter-spacing:-.85px; line-height:1.3; margin:0 0 4px}
.date{color:var(--muted); font-size:13px; margin:0 0 24px}
label{display:block; font-size:14px; font-weight:600; margin-bottom:8px}
.field{position:relative}
button,input{font:inherit; border:0; border-radius:10px; min-height:46px; width:100%}
input{font-size:16px; padding:12px 52px 12px 14px; background:var(--bg); color:var(--fg); border:1px solid var(--muted)}
input::placeholder{color:var(--muted); opacity:.85}
button{cursor:pointer; color:white; background:var(--action); font-weight:650; margin-top:20px}
[data-black] button[type=submit]{background:var(--acc); color:black}
button:hover{filter:brightness(.92)}
#reveal{position:absolute; right:2px; top:50%; transform:translateY(-50%); margin:0; display:grid; place-items:center; width:44px; min-height:42px; background:none; color:var(--muted)}
#reveal[aria-pressed=false] path:last-child{display:none}
#reveal:hover{color:var(--acc)}
:focus-visible{outline:2px solid var(--acc); outline-offset:3px}
.err{color:#ff989e; margin-top:12px; font-size:14px}
[data-theme=light] .err{color:#ac3724}
.note{color:var(--muted); font-size:13px; text-align:center; margin:22px auto 0; max-width:38ch; overflow-wrap:anywhere}
@media(max-width:500px){body{padding:16px}form{padding:22px}h1{font-size:clamp(19px,5.7vw,25px)}.brand{margin-bottom:18px}}
@media(max-width:650px){
  /* First visit has no saved workspace colors. Keep cached themes device-local. */
  :root:not([data-scenery]){
    --bg:#081728; --card:#11263d; --header-bg:#123857; --horizon:#5eaecc;
    --sun:#ffe0a3; --muted:#c0d5e7; --acc:#8ee2ff; --action:#126789;
  }
  body{
    padding:max(16px,env(safe-area-inset-top)) 18px max(16px,env(safe-area-inset-bottom));
    background:radial-gradient(ellipse 110% 60% at 55% 0%,color-mix(in srgb,var(--horizon) 46%,transparent),transparent),
      radial-gradient(ellipse 90% 50% at 0 100%,color-mix(in srgb,var(--action) 20%,transparent),transparent),var(--bg);
  }
  .card{
    background:linear-gradient(160deg,color-mix(in srgb,var(--acc) 7%,var(--card)),var(--card));
    border-color:color-mix(in srgb,var(--acc) 35%,var(--card));
    box-shadow:0 16px 48px #0003;
  }
  [data-palette=black][data-scenery] .card{
    background:linear-gradient(150deg,#24282d,#101215 70%);
    border-color:#565b61;
  }
  .brand{margin-bottom:20px}
  .scene{aspect-ratio:3.05}
  form{padding:20px}
  .date{margin-bottom:18px}
  input{background:color-mix(in srgb,var(--muted) 8%,var(--bg))}
  button[type=submit]{margin-top:16px;min-height:48px}
  .note{font-size:14px;margin-top:18px;max-width:34ch}
}
@media(max-height:530px){.scene,.note{display:none}}
</style>
</head>
<body>
<main>
  <div class="brand"><span class="mark" aria-hidden="true"></span><span>UltraNote <small>Lite</small></span></div>
  <div class="card">
    <div class="scene" aria-hidden="true"></div>
    <form method="POST" action="/login">
      <h1>Sign in to your workspace</h1>
      <p id="dateline" class="date"></p>
      <label for="pw">Password</label>
      <div class="field">
        <input id="pw" type="password" name="password" placeholder="Enter password" autocomplete="current-password" required>
        <button id="reveal" type="button" aria-label="Show password" aria-pressed="false">
          <svg width="21" height="21" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
            <path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/><path d="m4 4 16 16"/>
          </svg>
        </button>
      </div>
      ${errHtml}
      <button type="submit">Sign in</button>
    </form>
  </div>
  <p class="note">“${q.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}”</p>
</main>
<script>
  ${loginScenery}
  const drawScene=()=>document.querySelector('.scene').innerHTML=workspaceScenery();
  drawScene();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change',drawScene);
  if(location.hash.startsWith('#clip=')||new URLSearchParams(location.search).get('dest')==='clip'){
    document.querySelector('form').action='/login?dest=clip'+location.hash;
  }else if(location.hash.startsWith('#capture=')||new URLSearchParams(location.search).get('dest')==='study'){
    const dest=new URLSearchParams(location.search).get('dest')==='study'?'study':'ask';
    document.querySelector('form').action='/login?dest='+dest+location.hash;
  }
  const input=document.getElementById('pw');
  if(matchMedia('(min-width:651px) and (pointer:fine)').matches) input.focus();
  if(matchMedia('(max-width:650px)').matches&&!document.documentElement.hasAttribute('data-scenery')){
    applyWorkspaceIcon({'--action':'#126789','--acc':'#8ee2ff'},'dark');
    document.querySelector('meta[name=theme-color]').content='#123857';
  }
  document.getElementById('reveal').onclick=function(){
    const visible=input.type==='password';
    input.type=visible?'text':'password';
    this.setAttribute('aria-pressed',String(visible));
    this.setAttribute('aria-label',visible?'Hide password':'Show password');
  };
  document.getElementById('dateline').textContent=new Date().toLocaleDateString(undefined,{weekday:'long',year:'numeric',month:'long',day:'numeric'});
</script>
</body>
</html>`);
});

// === Login (POST) with throttling + lockout ===
app.post('/login', async (req, res) => {
  const ip = req.ip.replace(/^::ffff:/, '');
  const now = Date.now();
  if (!req.session.login) req.session.login = { attempts: 0, lockedUntil: 0 };

  // Per-IP lockout check (survives cookie-clearing)
  const ipState = ipLockState(ip);
  if (ipState.lockedUntil && ipState.lockedUntil > now) {
    const ms = ipState.lockedUntil - now;
    return res.redirect(`/login?err=locked&ms=${ms}`);
  }

  // lock active? (per-session)
  if (req.session.login.lockedUntil && req.session.login.lockedUntil > now) {
    const ms = req.session.login.lockedUntil - now;
    return res.redirect(`/login?err=locked&ms=${ms}`);
  }

  const password = String(req.body?.password || '').trim();
  const ok = password === APP_PASSWORD;

  if (ok) {
    // success → clear counters and rotate the session
    req.session.login = { attempts: 0, lockedUntil: 0 };
    ipLoginFails.delete(ip);
    return req.session.regenerate(err=>{
      if (err) return res.sendStatus(500);
      req.session.authorized = true;
      const dest=req.query.dest;
      res.redirect(dest==='clip'?'/clip':['ask','study'].includes(dest)?'/?dest='+dest:'/');
    });
  }

  // failure → increment attempts, maybe lock (both per-session and per-IP)
  req.session.login.attempts = (req.session.login.attempts || 0) + 1;
  const ipRec = ipLoginFails.get(ip) || { attempts: 0, lockedUntil: 0 };
  ipRec.attempts = (ipRec.attempts || 0) + 1;
  ipLoginFails.set(ip, ipRec);

  if (req.session.login.attempts >= MAX_ATTEMPTS) {
    req.session.login.lockedUntil = now + LOCK_MS;
    return res.redirect(`/login?err=locked&ms=${LOCK_MS}`);
  }
  if (ipRec.attempts >= MAX_ATTEMPTS) {
    ipRec.lockedUntil = now + LOCK_MS;
    return res.redirect(`/login?err=locked&ms=${LOCK_MS}`);
  }

  // gentle delay (throttling): grows with attempts, capped
  const delay = Math.min(200 * Math.max(req.session.login.attempts, ipRec.attempts), 1500);
  await new Promise(r => setTimeout(r, delay));

  const left = MAX_ATTEMPTS - Math.max(req.session.login.attempts, ipRec.attempts);
  return res.redirect(`/login?err=bad&left=${left}`);
});



// Authentication belongs to the browser session.
app.get('/logout', (req, res) => {
  req.session.destroy(err => {
    if (err) {
      console.error('Error destroying session', err);
    }
    // Redirect to login page after logging out
    res.redirect('/login');
  });
});


// Now add your existing API and file logic below
function readData() {
  try {
    if (!fs.existsSync(DATA_FILE)) return null;
    const txt = fs.readFileSync(DATA_FILE, 'utf8');
    const data = JSON.parse(txt);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Invalid database');
    // Always guarantee the activity collection exists so agents can rely on it
    if (!Array.isArray(data.activity)) data.activity = [];
    return data;
  } catch (e) {
    console.error('Read error', e);
    throw e;
  }
}

function writeData(obj) {
  try {
    // Rotate save backups inside backups/: data.json.bak (most recent) → .bak.1 → .bak.N.
    // Ring depth bumped from 3 → 30 on 2026-06-02 after a phone-side rapid-delete
    // sequence overflowed the original 3-slot buffer in seconds and made the
    // accidentally-deleted captures unrecoverable. Real disaster recovery still
    // lives in the private git backup repo via backup.sh; this ring is for the
    // "oops I just clicked save" near-term recovery window.
    const BACKUP_RING_DEPTH = 30;
    if (fs.existsSync(DATA_FILE)) {
      try {
        // Shift the ring: .bak.(N-1) -> .bak.N, …, .bak.1 -> .bak.2, then .bak -> .bak.1, then copy current -> .bak.
        for (let i = BACKUP_RING_DEPTH - 1; i >= 1; i--) {
          const from = `${BACKUP_BASE}.${i}`;
          const to   = `${BACKUP_BASE}.${i + 1}`;
          if (fs.existsSync(from)) fs.renameSync(from, to);
        }
        if (fs.existsSync(BACKUP_BASE)) fs.renameSync(BACKUP_BASE, `${BACKUP_BASE}.1`);
        fs.copyFileSync(DATA_FILE, BACKUP_BASE);
      } catch (rotErr) {
        console.warn('Backup rotation warning:', rotErr.message);
      }
    }
    // Atomic write: write to a temp file in the same directory, then rename.
    // rename() on POSIX is atomic within a filesystem, so a crash mid-write can
    // never leave data.json truncated or partially-written. Worst case: the temp
    // file lingers and the previous data.json is preserved untouched.
    const tmp = `${DATA_FILE}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
    fs.renameSync(tmp, DATA_FILE);
    return true;
  } catch (e) {
    console.error('Write error', e);
    return false;
  }
}

// === CSRF guard for state-changing API calls ===
// All /api/* POST requests must include `X-Requested-With: XMLHttpRequest`.
// Browsers refuse to send custom headers on cross-origin form/img/script
// submissions (those would require a CORS preflight, which we never approve),
// so this header reliably proves the request came from our own JS. Combined
// with `sameSite: 'lax'` on the session cookie, it blocks CSRF on the
// state-changing endpoints without breaking same-origin app.js calls.
function requireSameOrigin(req, res, next) {
  if (!['POST','DELETE','PUT','PATCH'].includes(req.method)) return next();
  const xrw = req.get('X-Requested-With');
  if (xrw === 'XMLHttpRequest') return next();
  return res.status(403).json({ error: 'Forbidden: missing X-Requested-With header' });
}
app.use('/api', requireSameOrigin);
app.get('/api/extension/chrome.zip', require('./extension-download').download);

// === Password re-check for editing "immutable" reference content ===
// The Reference Prompts library (db.agentPrompts, see app.js) is presented
// as read-only in the UI. This endpoint lets the user re-enter the *same*
// app password (APP_PASSWORD) as a deliberate confirmation step before the
// edit UI unlocks — a friction/confirmation gate against casual accidental
// edits, not a new privilege boundary: any already-authenticated session can
// already rewrite arbitrary data via POST /api/db, so this doesn't grant
// anything that session didn't already have. Reuses the same per-IP
// attempt/lockout counters as /login so hammering this endpoint also trips
// the existing brute-force protection instead of being a fresh unguarded
// attack surface.
app.post('/api/verify-password', (req, res) => {
  const ip = req.ip.replace(/^::ffff:/, '');
  const now = Date.now();
  const ipState = ipLockState(ip);
  if (ipState.lockedUntil && ipState.lockedUntil > now) {
    return res.status(429).json({ ok: false, error: 'Too many attempts. Try again later.' });
  }
  const password = String((req.body && req.body.password) || '').trim();
  if (password === APP_PASSWORD) {
    ipLoginFails.delete(ip);
    return res.json({ ok: true });
  }
  const ipRec = ipLoginFails.get(ip) || { attempts: 0, lockedUntil: 0 };
  ipRec.attempts = (ipRec.attempts || 0) + 1;
  if (ipRec.attempts >= MAX_ATTEMPTS) ipRec.lockedUntil = now + LOCK_MS;
  ipLoginFails.set(ip, ipRec);
  return res.status(401).json({ ok: false, error: 'Incorrect password' });
});

// === Write-back for sourceFile-backed reference prompts ===
// Some agentPrompts entries (e.g. the Coding-Agent API Guide) mirror a real
// markdown file on disk instead of embedding content inline, so the in-app
// copy never drifts from what's actually checked into the repo. Editing one
// from the UI writes straight back to that file. Tightly whitelisted to a
// bare `<name>.md` filename (no path separators, no `..`) resolved directly
// under the app root, with a second directory-containment check as
// defense-in-depth — this must never become a generic arbitrary-file-write
// endpoint.
app.post('/api/agent-prompt-file', (req, res) => {
  const filename = String((req.body && req.body.file) || '');
  const content = req.body && req.body.content;
  if (typeof content !== 'string') return res.status(400).json({ error: 'content must be a string' });
  if (!/^[A-Za-z0-9_-]+\.md$/.test(filename)) {
    return res.status(400).json({ error: 'Invalid filename' });
  }
  const target = path.join(__dirname, filename);
  if (path.dirname(target) !== __dirname || !fs.existsSync(target)) {
    return res.status(404).json({ error: 'File not found' });
  }
  try {
    fs.writeFileSync(target, content, 'utf8');
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: 'Write failed: ' + e.message });
  }
});

// Recovery reads one snapshot at a time, never replacing the live database.
const actionRoutes=express.Router();
app.use(actionRoutes);
actionRoutes.get('/api/history/:id', async (req,res) => {
  res.set('Cache-Control','no-store');
  const versions = [];
  for (let i=0; i<=30; i++) {
    const file = i ? BACKUP_BASE+'.'+i : BACKUP_BASE;
    try {
      const snapshot = JSON.parse(await fs.promises.readFile(file,'utf8'));
      const n = snapshot.notes?.find(item=>item.id===req.params.id);
      if (!n || n.deletedAt) continue;
      const last = versions.at(-1);
      if (last && last.title===n.title && last.content===n.content) continue;
      versions.push({title:n.title,content:n.content,updatedAt:n.updatedAt||n.createdAt,tags:n.tags});
    } catch (err) {
      if (err.code !== 'ENOENT') return res.status(500).json({error:'Cannot read snapshot'});
    }
  }
  res.json(versions);
});

require('./assistant-api')(actionRoutes,readData,attachmentPath);
require('./work-log-service').install(actionRoutes,readData,writeData);
require('./radar-service').install(actionRoutes,readData,writeData);
require('./lab-service').install(actionRoutes,readData,writeData,attachmentPath);
const readingJobs=require('./reading-metadata').install(actionRoutes,readData,writeData);

phoneCapture.install(actionRoutes,readData,writeData,readingJobs);
const insights=require('./insight-service');
insights.install(actionRoutes,readData,writeData);
require('./source-note-service').install(actionRoutes,readData,writeData);
require('./day-review-service').install(actionRoutes,readData,writeData,readingJobs);
require('./reader-service').install(actionRoutes,readData,writeData,attachmentPath);


const executeWorkspace=require('./workspace-api').install(app,actionRoutes,{
  read:readData,write:writeData,jobs:readingJobs,attachmentPath
});

app.get('/api/db', (req, res) => {
  res.set('Cache-Control','no-store');
  const data = readData();
  if (!data) return res.status(200).json({});
  delete data.insightReceipts;
  delete data.chatReceipts;
  delete data.captureReceipts;
  res.json(data);
});

// arXiv metadata proxy. arXiv's Atom API doesn't send CORS headers, so the
// browser can't call it directly — we proxy through this endpoint. Strictly
// limited to a single ID per request; the upstream URL is constructed from a
// validated ID so we can't be tricked into proxying arbitrary URLs.
actionRoutes.get('/api/arxiv', async (req, res) => {
  const id = String(req.query.id || '').trim();
  if (!/^([a-z\-]+\/\d{7}|\d{4}\.\d{4,5})(v\d+)?$/i.test(id)) {
    return res.status(400).json({ error: 'Invalid arXiv id' });
  }
  try {
    const url = `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(id)}`;
    const upstream = await fetch(url, { headers: { 'User-Agent': 'UltraNote-Lite/1.0 (local research tool)' } });
    if (!upstream.ok) return res.status(502).json({ error: 'arxiv upstream ' + upstream.status });
    const xml = await upstream.text();
    if(res.locals.workspaceAction==='arxiv_lookup') return res.json({xml});
    res.set('Content-Type', 'application/atom+xml; charset=utf-8');
    res.set('Cache-Control', 'public, max-age=86400');
    res.send(xml);
  } catch (e) {
    res.status(502).json({ error: 'arxiv fetch failed: ' + String(e && e.message || e) });
  }
});

app.post('/api/db', (req, res) => {
  const incoming = req.body;
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
    return res.status(400).json({ error: 'Invalid body: expected JSON object' });
  }

  // Boundary validation. The merge below will be defensive on any field, but
  // we reject obviously malformed payloads up-front so a buggy client cannot
  // make the data file unreadable. Limits are generous on purpose — they only
  // exist to stop a runaway/garbage payload, not to constrain real usage.
  const COLLECTIONS = ['notes','tasks','projects','templates','links','monthly','notebooks','activity'];
  const MAX_ITEMS_PER_COLLECTION = 50000;   // ample headroom; user has ~250 notes today
  for (const k of COLLECTIONS) {
    if (incoming[k] === undefined || incoming[k] === null) continue;
    if (!Array.isArray(incoming[k])) {
      return res.status(400).json({ error: `Invalid body: ${k} must be an array` });
    }
    if (incoming[k].length > MAX_ITEMS_PER_COLLECTION) {
      return res.status(400).json({ error: `Too many items in ${k} (${incoming[k].length} > ${MAX_ITEMS_PER_COLLECTION})` });
    }
    // Each record must be an object with a string id; anything else is dropped
    // silently from the merge below (so partial corruption can't take down a save).
    for (let i = 0; i < incoming[k].length; i++) {
      const rec = incoming[k][i];
      if (!rec || typeof rec !== 'object' || typeof rec.id !== 'string') {
        return res.status(400).json({ error: `Invalid record in ${k}[${i}]: missing string id` });
      }
    }
  }
  if (incoming.settings !== undefined &&
      (typeof incoming.settings !== 'object' || Array.isArray(incoming.settings))) {
    return res.status(400).json({ error: 'Invalid body: settings must be an object' });
  }

  // Server-side merge: never let a stale client silently overwrite newer server data.
  // For each array collection, merge by id keeping the record with the latest updatedAt/createdAt.
  // This means a client with an old in-memory db cannot wipe records that were saved by another
  // client (or directly on disk) after the stale client's last fetch.
  const current = readData() || {};

  // Notes the client explicitly confirmed shrinking (after being warned by
  // a previous request's `refusedShrinks` response) — bypasses the guard
  // below for just these ids, on just this request.
  const forceShrinkIds = new Set(Array.isArray(incoming.__forceShrinkIds) ? incoming.__forceShrinkIds : []);
  const refusedShrinks = [];
  const insightConflicts = [];
  const rebasedPages = [];

  function mergeById(serverArr = [], clientArr = [], collection = '') {
    const ts = r => Date.parse(r.updatedAt || r.createdAt || 0);
    const map = new Map();
    // seed with server records
    serverArr.forEach(r => map.set(r.id, r));

    // Content-shrinkage guard. Pure "newer-updatedAt wins" lets a stale tab
    // silently wipe a large note when it pushes a truncated copy with a fresh
    // updatedAt (e.g. bookmarklet capture acked into a tab that loaded the
    // 📥 Inbox hours earlier). On 2026-06-03 this lost 11 capture lines from
    // the Research Inbox in a 7-second window. Backups recovered them, but
    // the right fix is to never let a single save erase >50% of a note's
    // existing content. Edits never shrink notes that violently; this only
    // ever triggers on bug-induced or stale-state overwrites.
    //
    // IMPORTANT: a refusal here is NOT silent — it's collected into
    // `refusedShrinks` and echoed back to the client, which prompts the user
    // to confirm ("did you really mean to delete most of this note?") and,
    // if so, resends with this note's id in `__forceShrinkIds` to bypass the
    // guard on the retry. Without this round-trip, a legitimate large
    // trim/rewrite would look to the user exactly like "my save silently
    // reverted to the old version" the next time the app reloaded from disk.
    const NOTE_SHRINK_FLOOR = 500;       // bytes — only protect non-trivial notes
    const NOTE_SHRINK_RATIO = 0.5;       // refuse if new < server * ratio
    function isDangerousNoteShrink(server, client) {
      if (collection !== 'notes') return false;
      if (!server || !client) return false;
      if (client.deletedAt) return false; // explicit deletion is allowed
      if (forceShrinkIds.has(client.id)) return false; // user already confirmed
      const sLen = (server.content || '').length;
      const cLen = (client.content || '').length;
      if (sLen < NOTE_SHRINK_FLOOR) return false;
      if (cLen >= sLen * NOTE_SHRINK_RATIO) return false;
      return true;
    }

    // apply client records using these rules (in priority order):
    //  1. New record (server doesn't have it) → always add
    //  2. Client deleted it (deletedAt set, server has non-deleted) → honor delete
    //  3. Server deleted it, client has old non-deleted copy of same age → keep delete
    //  4. Dangerous content shrinkage (notes only) → refuse, keep server
    //  5. No conflicting delete → newer timestamp wins
    //  6. Tie or server newer → keep server copy
    clientArr.forEach(r => {
      const s = map.get(r.id);
      // Keep server-owned metadata independent of the user's edit timestamp.
      if(collection==='links'){
        if(s && s.url===r.url && s.metadata) r.metadata=s.metadata;
        else delete r.metadata;
      }
      // Source associations belong to the original page. A stale client
      // or duplicated page must not remove or inherit its association.
      if(collection==='notes'){
        if(s?.sourceUrl) r.sourceUrl=s.sourceUrl;
        else delete r.sourceUrl;
        for(const key of ['studyUrl','studyDay','reader']){
          if(s?.[key]) r[key]=s[key];
          else delete r[key];
        }
      }
      if (!s) {
        map.set(r.id, r); return; // new record from client
      }
      if (r.deletedAt && !s.deletedAt) {
        map.set(r.id, r); return; // client explicitly deleted — honor it
      }
      if (s.deletedAt && !r.deletedAt && ts(r) <= ts(s)) {
        return; // server deleted and client copy is same-age or older — keep deletion
      }
      const unseenCapture=collection==='notes' && (s.type==='page'||s.type==='note') && !r.deletedAt && (r.insightRev||0)<s.insightRev;
      if(unseenCapture){
        if(!(ts(r)>ts(s))) return;
        if(!insights.preserveAppends(s,r,[...(current.captureReceipts||[]),...(current.insightReceipts||[])])){
          const copy=insights.conflictCopy(r);
          if(!map.has(copy.id)) map.set(copy.id,copy);
          insightConflicts.push(copy.id);
          return;
        }
        r.updatedAt=new Date(Math.max(Date.now(),ts(r)+1)).toISOString();
      }
      if (isDangerousNoteShrink(s, r)) {
        console.warn(`[merge-guard] refused content shrink on note ${r.id} ("${(s.title||'').slice(0,40)}"): ${(s.content||'').length} → ${(r.content||'').length} bytes; keeping server copy`);
        refusedShrinks.push({ id: r.id, title: s.title || r.title || '', serverLen: (s.content||'').length, clientLen: (r.content||'').length });
        return;
      }
      if (ts(r) > ts(s)) {
        if(unseenCapture) rebasedPages.push(r.id);
        map.set(r.id, r); // client's non-conflicting version is strictly newer
      }
      // else keep server copy
    });
    return Array.from(map.values());
  }

  const merged = { ...current };
  COLLECTIONS.forEach(k => {
    const serverArr  = Array.isArray(current[k])  ? current[k]  : [];
    const clientArr  = Array.isArray(incoming[k]) ? incoming[k] : [];
    merged[k] = mergeById(serverArr, clientArr, k);
  });
  // Settings: client wins for all keys (settings changes are intentional)
  merged.settings = { ...(current.settings || {}), ...(incoming.settings || {}) };
  merged.version = Math.max(current.version || 1, incoming.version || 1);

  if (!writeData(merged)) return res.status(500).json({ error: 'Persist failed' });
  const oldLinks=new Map((current.links||[]).map(l=>[l.id,l.url]));
  for(const l of merged.links) if(oldLinks.get(l.id)!==l.url) readingJobs.auto(l);
  // The merged db is normally echoed so the posting client can pick up any
  // records other clients added since its last sync. With a multi-MB db that
  // doubles every save's payload. Clients can opt out via ?noEcho=1 and rely
  // on the autosync layer for cross-device pickup instead.
  const result={ok:true};
  if(refusedShrinks.length) result.refusedShrinks=refusedShrinks;
  if(insightConflicts.length) result.insightConflicts=insightConflicts;
  if(rebasedPages.length) result.rebasedPages=rebasedPages;
  // Retry receipts belong on disk only. Keep them out of every sync round trip.
  delete merged.insightReceipts;
  delete merged.chatReceipts;
  delete merged.captureReceipts;
  if(req.query.noEcho!=='1') result.db=merged;
  res.json(result);
});

// ── Agent-friendly query endpoints ─────────────────────────────────────────
// These allow an LLM agent to fetch targeted slices of the database instead
// of loading the entire blob into its context window.

/**
 * GET /api/search?q=<text>[&collection=notes|tasks|links|all][&limit=N]
 * Full-text search across title, content, description fields.
 * Returns { results: [ {collection, ...record} ] }
 */
app.get('/api/search', (req, res) => {
  const data = readData();
  if (!data) return res.status(500).json({ error: 'DB unavailable' });
  const q     = (req.query.q || '').toLowerCase().trim();
  const col   = (req.query.collection || 'all').toLowerCase();
  const limit = Math.min(parseInt(req.query.limit || '50', 10), 200);
  if (!q) return res.json({ results: [] });

  const results = [];
  const search = (collection, items, fields) => {
    if (col !== 'all' && col !== collection) return;
    (items || []).filter(item => !item.deletedAt).forEach(item => {
      const haystack = fields.map(f => (item[f] || '')).join(' ').toLowerCase();
      if (haystack.includes(q)) results.push({ collection, ...item });
    });
  };

  search('notes',     data.notes,     ['title', 'content', 'tags']);
  search('tasks',     data.tasks,     ['title', 'description']);
  search('links',     data.links,     ['title', 'url', 'description', 'tags']);
  search('projects',  data.projects,  ['name', 'description', 'tags']);
  search('templates', data.templates, ['name', 'content', 'description']);
  search('notebooks', data.notebooks, ['title', 'description']);

  res.json({ q, total: results.length, results: results.slice(0, limit) });
});

/**
 * GET /api/query?collection=<name>[&field=value...][&since=ISO][&limit=N][&sort=updatedAt|createdAt]
 * Filtered fetch from a single collection. All query-string params except
 * collection/limit/since/sort are treated as field=value filters.
 * Example: /api/query?collection=tasks&status=TODO&projectId=p1&limit=20
 */
app.get('/api/query', (req, res) => {
  const data = readData();
  if (!data) return res.status(500).json({ error: 'DB unavailable' });
  const { collection, limit: limitStr, since, sort, ...filters } = req.query;
  const limit = Math.min(parseInt(limitStr || '100', 10), 500);
  const sortKey = sort || 'updatedAt';

  const COLLECTIONS = ['notes','tasks','projects','templates','links','monthly','notebooks','activity'];
  if (!collection || !COLLECTIONS.includes(collection)) {
    return res.status(400).json({ error: `collection must be one of: ${COLLECTIONS.join(', ')}` });
  }

  let items = Array.isArray(data[collection]) ? data[collection] : [];

  // Exclude soft-deleted items unless explicitly requested
  if (!filters.includeDeleted) items = items.filter(i => !i.deletedAt);
  delete filters.includeDeleted;

  // Date range filter
  if (since) {
    const ts = Date.parse(since);
    if (!isNaN(ts)) items = items.filter(i => Date.parse(i.updatedAt || i.createdAt || 0) >= ts);
  }

  // Arbitrary field filters (all must match)
  Object.entries(filters).forEach(([key, val]) => {
    items = items.filter(i => {
      const v = i[key];
      if (Array.isArray(v)) return v.map(String).includes(val);
      return String(v) === String(val);
    });
  });

  // Sort
  items = items.slice().sort((a, b) =>
    (b[sortKey] || b.createdAt || '').localeCompare(a[sortKey] || a.createdAt || '')
  );

  res.json({ collection, total: items.length, results: items.slice(0, limit) });
});

/**
 * GET /api/context
 * Returns a curated, compact summary of the entire workspace — designed to
 * be pasted as system-context into an LLM prompt without blowing the context
 * window.  Full note content is NOT included; only structural metadata.
 */
actionRoutes.get('/api/context', (req, res) => {
  const data = readData();
  if (!data) return res.status(500).json({ error: 'DB unavailable' });

  const liveNotes  = (data.notes    || []).filter(n => !n.deletedAt);
  const liveTasks  = (data.tasks    || []).filter(t => !t.deletedAt);
  const liveLinks  = (data.links    || []);
  const projects   = (data.projects || []).filter(p => !p.archivedAt);
  const notebooks  = (data.notebooks|| []).filter(nb => !nb.archivedAt);
  const monthly    = (data.monthly  || []);

  // Recent activity (last 20 events)
  const recentActivity = (data.activity || [])
    .slice().sort((a,b) => (b.ts||'').localeCompare(a.ts||''))
    .slice(0, 20);

  // Recent daily journal entries (last 7)
  const recentDailies = liveNotes
    .filter(n => n.type === 'daily' && n.dateIndex)
    .sort((a, b) => b.dateIndex.localeCompare(a.dateIndex))
    .slice(0, 7)
    .map(n => ({ id: n.id, date: n.dateIndex, mood: n.mood || null,
                 journal: (n.journal || '').slice(0, 300),
                 tags: n.tags }));

  const context = {
    generatedAt: new Date().toISOString(),
    version: data.version,
    counts: {
      notes:     liveNotes.filter(n => n.type === 'note').length,
      ideas:     liveNotes.filter(n => n.type === 'idea').length,
      dailies:   liveNotes.filter(n => n.type === 'daily').length,
      pages:     liveNotes.filter(n => n.type === 'page').length,
      tasks:     liveTasks.length,
      openTasks: liveTasks.filter(t => t.status === 'TODO').length,
      doneTasks: liveTasks.filter(t => t.status === 'DONE').length,
      projects:  projects.length,
      links:     liveLinks.length,
      notebooks: notebooks.length,
    },
    projects: projects.map(p => ({
      id: p.id, name: p.name, description: p.description || '',
      tags: p.tags || [],
      openTasks: liveTasks.filter(t => t.projectId === p.id && t.status === 'TODO').length,
    })),
    notebooks: notebooks.map(nb => ({
      id: nb.id, title: nb.title,
      pageCount: liveNotes.filter(n => n.notebookId === nb.id).length,
      tags: nb.tags || [],
    })),
    noteTitles: liveNotes
      .filter(n => n.type === 'note' || n.type === 'idea')
      .sort((a,b) => String(b.updatedAt||b.createdAt||'').localeCompare(String(a.updatedAt||a.createdAt||'')))
      .slice(0, 100)
      .map(n => ({ id: n.id, title: n.title, type: n.type, tags: n.tags,
                   projectId: n.projectId, updatedAt: n.updatedAt })),
    openTasks: liveTasks
      .filter(t => t.status === 'TODO')
      .sort((a,b) => (a.due||'z').localeCompare(b.due||'z'))
      .slice(0, 50)
      .map(t => ({ id: t.id, title: t.title, due: t.due, priority: t.priority,
                   projectId: t.projectId, tags: t.tags })),
    recentDailies,
    recentActivity,
    allTags: [...new Set(
      liveNotes.flatMap(n => n.tags || [])
        .concat(liveTasks.flatMap(t => t.tags || []))
        .concat(liveLinks.flatMap(l => l.tags || []))
    )].sort(),
  };

  res.json(context);
});

/**
 * POST /api/activity  { type, entityType, entityId, detail }
 * Append an activity log entry. Can be called by an external agent to record
 * insight-generation or query events alongside user actions.
 */
app.post('/api/activity', (req, res) => {
  const data = readData();
  if (!data) return res.status(500).json({ error: 'DB unavailable' });
  const { type, entityType, entityId, detail } = req.body || {};
  if (!type) return res.status(400).json({ error: 'type is required' });
  if (!Array.isArray(data.activity)) data.activity = [];
  const entry = {
    id: `act_${Date.now()}_${Math.random().toString(36).slice(2,7)}`,
    ts: new Date().toISOString(),
    type: String(type),
    entityType: entityType || null,
    entityId:   entityId   || null,
    detail:     detail     || null,
  };
  data.activity.push(entry);
  // Cap at 2000 entries to avoid unbounded growth
  if (data.activity.length > 2000) data.activity = data.activity.slice(-2000);
  writeData(data);
  res.json({ ok: true, entry });
});

/**
 * POST /api/agent/capture  { kind, title?, content?, tags?, ... }
 * Bearer-token-only (see AGENT_API_TOKEN) endpoint for external tools —
 * Chrome extension skills, ChatGPT Custom GPT Actions, etc. — to add new
 * content directly, without a human copy-pasting the result back in.
 *
 * Deliberately CREATE-ONLY: every call makes exactly one brand-new record
 * (server-generated id) and never accepts a caller-supplied id, so a leaked
 * token can add data but can never edit or delete anything that already
 * exists. Kept separate from POST /api/db (session-cookie-only) for the
 * same reason.
 *
 * kind: 'note' | 'idea' | 'person' | 'paper' | 'page' | 'task' | 'link' | 'project'
 *  - note/idea/paper: plain note (optionally tagged/projectId'd); paper auto-tags 'paper'.
 *  - person: note filed into the "People" notebook (title auto-extracted from
 *            a leading "# Name" line in `content` if not given explicitly) —
 *            mirrors the People page's "paste full profile" import.
 *  - page:   note filed into an arbitrary notebook (`notebookId` or `notebook` name required).
 *  - task/link/project: same shape the app's own createTask/createLink/createProject use.
 * Accepts `notebookId` or `notebook` (name, case-insensitive) and `projectId`
 * or `project` (name) so a caller that only knows human-readable names
 * doesn't need to look up internal ids first.
 */
const AGENT_CAPTURE_KINDS = ['note', 'idea', 'person', 'paper', 'page', 'task', 'link', 'project'];
function _agentUid() { return Math.random().toString(36).slice(2, 10); }
function _resolveNotebookId(data, idOrName) {
  if (!idOrName) return null;
  const nb = (data.notebooks || []).find(n => !n.deletedAt &&
    (n.id === idOrName || String(n.name || n.title || '').toLowerCase() === String(idOrName).toLowerCase()));
  return nb ? nb.id : null;
}
function _resolveProjectId(data, idOrName) {
  if (!idOrName) return null;
  const p = (data.projects || []).find(p => !p.archivedAt &&
    (p.id === idOrName || String(p.name || '').toLowerCase() === String(idOrName).toLowerCase()));
  return p ? p.id : null;
}
app.post('/api/agent/capture', (req, res) => {
  const data = readData();
  if (!data) return res.status(500).json({ error: 'DB unavailable' });
  const body = req.body || {};
  const kind = String(body.kind || 'note').toLowerCase();
  if (!AGENT_CAPTURE_KINDS.includes(kind)) {
    return res.status(400).json({ error: `kind must be one of: ${AGENT_CAPTURE_KINDS.join(', ')}` });
  }
  const now = new Date().toISOString();
  const title = String(body.title || '').trim();
  const tags = Array.isArray(body.tags) ? body.tags.map(String) : [];
  const notebookId = _resolveNotebookId(data, body.notebookId || body.notebook);
  const projectId  = _resolveProjectId(data, body.projectId || body.project);

  let record, collection, activityType, activityEntityType;

  if (kind === 'task') {
    if (!title) return res.status(400).json({ error: 'title is required for kind=task' });
    record = {
      id: _agentUid(), title, status: 'TODO', due: body.due || null, noteId: null, projectId,
      priority: body.priority || 'medium', description: String(body.description || ''),
      subtasks: [], tags, createdAt: now, updatedAt: now, completedAt: null, deletedAt: null,
    };
    collection = 'tasks'; activityType = 'task:create'; activityEntityType = 'task';
  } else if (kind === 'link') {
    if (!title || !body.url) return res.status(400).json({ error: 'title and url are required for kind=link' });
    record = {
      id: _agentUid(), title, url: String(body.url), description: String(body.description || ''),
      tags, pinned: false, status: 'NEW', createdAt: now, updatedAt: now,
    };
    collection = 'links'; activityType = 'link:create'; activityEntityType = 'link';
  } else if (kind === 'project') {
    if (!title) return res.status(400).json({ error: 'title (project name) is required for kind=project' });
    record = {
      id: _agentUid(), name: title, description: String(body.description || ''), tags,
      createdAt: now, updatedAt: now, archivedAt: null,
    };
    collection = 'projects'; activityType = 'project:create'; activityEntityType = 'project';
  } else {
    // note-like kinds: note | idea | person | paper | page
    const content = String(body.content || '');
    if (!title && !content) return res.status(400).json({ error: 'title or content is required' });
    let noteType = 'note';
    let finalNotebookId = notebookId;
    let finalTags = tags;
    let finalTitle = title;

    if (kind === 'idea') {
      noteType = 'idea';
    } else if (kind === 'person') {
      const peopleNb = (data.notebooks || []).find(n => !n.deletedAt && n.name === 'People');
      finalNotebookId = peopleNb ? peopleNb.id : notebookId;
      if (!finalTitle) {
        const m = content.match(/^#\s+(.+)$/m);
        finalTitle = m ? m[1].trim() : 'Untitled person';
      }
    } else if (kind === 'paper') {
      finalTags = Array.from(new Set([...tags, 'paper']));
    } else if (kind === 'page') {
      if (!finalNotebookId) return res.status(400).json({ error: 'notebookId or notebook (name) is required for kind=page' });
      noteType = 'page';
    }

    record = {
      id: _agentUid(), title: finalTitle || 'Untitled', content, tags: finalTags,
      projectId: (noteType === 'page') ? null : projectId,
      notebookId: finalNotebookId || null,
      dateIndex: null, type: noteType, pinned: false,
      createdAt: now, updatedAt: now, attachments: [], links: [],
    };
    collection = 'notes'; activityType = `${noteType}:create`; activityEntityType = 'note';
  }

  if (!Array.isArray(data[collection])) data[collection] = [];
  data[collection].push(record);

  if (!Array.isArray(data.activity)) data.activity = [];
  data.activity.push({
    id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    ts: now, type: activityType, entityType: activityEntityType, entityId: record.id,
    detail: { title: title || record.name || null, source: 'agent-api' },
  });
  if (data.activity.length > 2000) data.activity = data.activity.slice(-2000);

  if (!writeData(data)) return res.status(500).json({ error: 'Persist failed' });
  if(collection==='links') readingJobs.auto(record);
  res.json({ ok: true, kind, collection, record });
});
// ── End agent endpoints ─────────────────────────────────────────────────────

// ── Attachments out-of-band store ───────────────────────────────────────────
// Attachments (images, audio, video, files) used to live as base64 inside
// data.json, which made the DB multi-MB and dominated every save/load. They
// now live on disk under ./attachments/<id>.bin and are referenced by id in
// data.json. Records keep { id, name, type, size, createdAt } only.
function attachmentPath(id){
  // Allow only alphanumerics + a few safe chars to prevent path traversal.
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(String(id || ''))) return null;
  return path.join(ATTACHMENTS_DIR, `${id}.bin`);
}
// Small sidecar file recording { name, type } next to the binary. Needed
// because inline images embedded directly in note markdown (pasted/dragged
// into the editor) never get a matching entry in any note's `attachments`
// array — the old MIME lookup (scanning data.json notes) silently missed
// those and served them as application/octet-stream, which some browsers/
// viewers won't render inline.
function attachmentMetaPath(id){
  const p = attachmentPath(id);
  return p ? p.replace(/\.bin$/, '.meta.json') : null;
}
function parseDataUrl(dataUrl){
  // "data:image/png;base64,iVBORw0K..." → { mime, buffer }
  const m = /^data:([^;,]+);base64,(.+)$/.exec(String(dataUrl || ''));
  if (!m) return null;
  try { return { mime: m[1], buffer: Buffer.from(m[2], 'base64') }; }
  catch (_) { return null; }
}

// POST /api/attachments  body: { id?, name, type, data: "data:...;base64,..." }
// Decodes the base64 payload, writes attachments/<id>.bin, returns { id, name, type, size }.
app.post('/api/attachments', (req, res) => {
  const { id, name, type, data } = req.body || {};
  const safeId = id && /^[A-Za-z0-9_-]{4,64}$/.test(id)
    ? id
    : require('crypto').randomBytes(9).toString('base64url').replace(/[^A-Za-z0-9_-]/g,'').slice(0,16);
  const parsed = parseDataUrl(data);
  if (!parsed) return res.status(400).json({ error: 'Invalid data url' });
  const target = attachmentPath(safeId);
  if (!target) return res.status(400).json({ error: 'Invalid id' });
  const finalType = String(type || parsed.mime || 'application/octet-stream');
  const finalName = String(name || 'attachment');
  try {
    fs.writeFileSync(target, parsed.buffer);
    fs.writeFileSync(attachmentMetaPath(safeId), JSON.stringify({ name: finalName, type: finalType }));
  } catch (e) {
    console.error('attachment write failed', e);
    return res.status(500).json({ error: 'Write failed' });
  }
  res.json({
    ok: true,
    id: safeId,
    name: finalName,
    type: finalType,
    size: parsed.buffer.length
  });
});

// GET /api/attachments/:id  — streams the binary with the correct Content-Type.
// Cacheable: the binary for a given id is immutable.
app.get('/api/attachments/:id', (req, res) => {
  const p = attachmentPath(req.params.id);
  if (!p) return res.status(400).json({ error: 'Invalid id' });
  if (!fs.existsSync(p)) return res.status(404).json({ error: 'Not found' });
  let mime = 'application/octet-stream';
  let name = '';
  // Preferred: the sidecar written at upload time (works for both note
  // attachments AND inline images, which have no data.json record at all).
  try {
    const metaPath = attachmentMetaPath(req.params.id);
    if (metaPath && fs.existsSync(metaPath)) {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      mime = meta.type || mime;
      name = meta.name || '';
    }
  } catch (_) {}
  // Fallback for attachments uploaded before the sidecar existed: scan
  // data.json's note attachment records like before.
  if (mime === 'application/octet-stream') {
    try {
      const d = readData();
      outer: for (const n of (d && d.notes) || []) {
        for (const a of (n.attachments || [])) {
          if (a.id === req.params.id) { mime = a.type || mime; name = a.name || name; break outer; }
        }
      }
    } catch (_) {}
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (!/^(image\/(png|jpeg|gif|webp|avif|bmp)|audio\/[a-z0-9.+-]+|video\/[a-z0-9.+-]+|application\/pdf)$/i.test(mime)) {
    mime = 'application/octet-stream';
  }
  res.setHeader('Content-Type', mime);
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  if (name) res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(name)}"`);
  fs.createReadStream(p).pipe(res);
});

// DELETE /api/attachments/:id  — remove the binary + its sidecar. Caller is
// responsible for removing the metadata entry from data.json (for note
// attachments) via the usual /api/db save; inline images have no such entry.
app.delete('/api/attachments/:id', (req, res) => {
  const p = attachmentPath(req.params.id);
  if (!p) return res.status(400).json({ error: 'Invalid id' });
  try {
    if (fs.existsSync(p)) fs.unlinkSync(p);
    const metaPath = attachmentMetaPath(req.params.id);
    if (metaPath && fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
    res.json({ ok: true });
  } catch (e) {
    console.error('attachment delete failed', e);
    res.status(500).json({ error: 'Delete failed' });
  }
});

// One-time migration on boot: any attachment record that still has an inline
// `data` field gets written to disk and the inline data is stripped. Safe to
// run repeatedly — only acts on records that still have a `data` field.
function migrateAttachmentsToDisk(){
  try {
    const d = readData();
    if (!d || !Array.isArray(d.notes)) return;
    let migrated = 0, failed = 0;
    for (const n of d.notes) {
      if (!Array.isArray(n.attachments)) continue;
      for (const a of n.attachments) {
        if (!a || !a.data) continue;
        const target = attachmentPath(a.id);
        if (!target) { failed++; continue; }
        const parsed = parseDataUrl(a.data);
        if (!parsed) { failed++; continue; }
        try {
          // Only strip the inline data after the file write succeeds.
          if (!fs.existsSync(target)) fs.writeFileSync(target, parsed.buffer);
          // Write the sidecar too so GET /api/attachments/:id doesn't need to
          // fall back to scanning data.json for this record's MIME type.
          const metaPath = attachmentMetaPath(a.id);
          if (metaPath && !fs.existsSync(metaPath)) {
            fs.writeFileSync(metaPath, JSON.stringify({ name: a.name || '', type: a.type || parsed.mime || 'application/octet-stream' }));
          }
          a.size = parsed.buffer.length;
          delete a.data;
          migrated++;
        } catch (e) {
          console.error('attachment migration failed for', a.id, e.message);
          failed++;
        }
      }
    }
    if (migrated) {
      writeData(d);
      console.log(`📎 migrateAttachmentsToDisk: moved ${migrated} attachment(s) out of data.json` + (failed ? `, ${failed} failed` : ''));
    }
  } catch (e) {
    console.error('migrateAttachmentsToDisk error', e);
  }
}
migrateAttachmentsToDisk();
// ── End attachments store ───────────────────────────────────────────────────

// Serve the browser bundle and reference prompts after authentication.
// Storage, backups and server code are outside the browser bundle.
const browserFiles = new Set([
  '/', '/index.html', '/manifest.json', '/sw.js', '/theme-cache.js', '/dialogs.js', '/landscapes.js', '/themes.js', '/insights.js', '/source-notes.js', '/day-plan.js', '/day-review.js', '/day-review.css', '/deep-reader.js', '/deep-reader.css', '/paper-view.js', '/work-log.js', '/work-history.js', '/compact-lists.js', '/link-labels.js', '/styles.css', '/app.js',
  '/autosync.js', '/ui-polish.js', '/ui-extras.js', '/editor-extras.js', '/chrome-extension-agent-capture/writing.js', '/visual-editor.js',
  '/chrome-extension-agent-capture/study-clipboard.js',
  '/chrome-extension-agent-capture/blocks.js', '/chrome-extension-agent-capture/blocks.css',
  '/power-features.js', '/research-mode.js', '/radar.js', '/planner.js', '/notebooks.js', '/review.js', '/lab-schema.js', '/lab.js', '/library.js', '/sources.js', '/ask.js', '/recovery.js', '/offline.html', '/offline.js', '/openapi-agent-capture.json'
]);
const serveBrowserFile = express.static(__dirname,{
  setHeaders(res,file){
    // Revalidate assets on refresh. Do not reuse an old HTML shell after an update.
    res.setHeader('Cache-Control',file.endsWith('.html')?'no-store':'private, no-cache');
  }
});
// Keep Markdown, sanitization and math available on an offline LAN.
// Allow only the renderer assets and KaTeX fonts, never all of node_modules.
const rendererFiles=new Set([
  'marked/marked.min.js',
  '@highlightjs/cdn-assets/highlight.min.js',
  '@highlightjs/cdn-assets/styles/github-dark.min.css',
  'marked-highlight/lib/index.umd.js',
  'marked-gfm-heading-id/lib/index.umd.js',
  'dompurify/dist/purify.min.js',
  'katex/dist/katex.min.js',
  'katex/dist/katex.min.css',
  'marked-katex-extension/lib/index.umd.js',
]);
app.use('/renderer',(req,res,next)=>{
  const name=req.path.slice(1);
  if(!rendererFiles.has(name)&&!/^katex\/dist\/fonts\/KaTeX_[\w-]+\.(woff2?|ttf)$/.test(name)) return next();
  res.set('Cache-Control','private, no-cache');
  res.sendFile(path.join(__dirname,'node_modules',name));
});
app.use('/fonts', express.static(path.join(__dirname, 'fonts')));
app.use((req, res, next) => {
  if (browserFiles.has(req.path) || /^\/[A-Za-z0-9_-]+\.md$/.test(req.path)) {
    return serveBrowserFile(req, res, next);
  }
  next();
});

app.listen(PORT, HOST, () => {
  require("./opensky-service").install(readData,writeData,readingJobs,ATTACHMENTS_DIR,attachmentPath,executeWorkspace);
  console.log(`Server running on http://localhost:${PORT}`);
});
