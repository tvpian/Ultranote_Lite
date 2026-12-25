// Run against a dedicated clean source checkout. Never touch installed bundles.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const os=require('node:os');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const dir=path.join(os.homedir(),'.config','ultranote-opensky');
const pair=path.join(dir,'pair.json');
const revision='ef6cb574cfb8dfabe346f20b4daf64a62f177e49';
const original='c37c220f2e47b1bf8b3dc26544ef9becb9c04a8bfc2936be3bbaa820fdefbd0e';

function patch(source){
  if(crypto.createHash('sha256').update(source).digest('hex')!==original)
    throw Error('Expected an unmodified Opensky v0.9.16 app/main.js.');
  const anchor='ipcMain.on("command", (event, input, editor) => {';
  const bridge=`const ultraNote = require("./ultranote");
async function ultraCommand(text) {
  request = null; // no replay, carry-on or model fallback
  if (windowOnly.active || waylandOnly || lesson || isLive(provider()))
    return "UltraNote needs normal desktop mode outside live conversations and lessons.";
  const signal = guard.signal;
  return ultraNote.run(text, {
    signal, clipboard, nativeImage, dialog: require("electron").dialog,
    screenshot: async () => {
      await release();
      signal.throwIfAborted();
      await followScreen();
      if (visibility.park()) await delay(55);
      signal.throwIfAborted();
      return media("crop", {x:0, y:0, w:1000, h:1000});
    },
  });
}
async function ultraTyped(text) {
  if (busy || reviewing() || voice) return;
  cancel();
  const token = epoch;
  busy = true;
  ui("busy", true);
  watchEscape();
  try {
    const result = await ultraCommand(text);
    if (token === epoch) finish(result, "note");
  } catch {
    if (token === epoch) stop("UltraNote unavailable.");
  }
}
`;
  function insert(before,addition){
    if(source.split(before).length!==2) throw Error('Unexpected Opensky command hook');
    source=source.replace(before,()=>addition+before);
  }
  insert(anchor,bridge);
  insert('  const handled = manageLearning(input, editor);',
    '  if (ultraNote.matches(input)) return ultraTyped(input);\n');
  insert('      if (request?.readOnly) return undefined;',
    '      if (ultraNote.matches(text)) return ultraCommand(text);\n');
  return source;
}

function setup(checkout){
  const cwd=path.resolve(checkout);
  const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8'}).trim();
  const file=path.join(cwd,'app','main.js');
  const copy=path.join(cwd,'app','ultranote.js');
  if(git('rev-parse','HEAD')!==revision||git('status','--porcelain')||fs.existsSync(copy))
    throw Error('Use a fresh, separate checkout of Opensky v0.9.16.');
  const content=patch(fs.readFileSync(file,'utf8'));
  fs.copyFileSync(path.join(root,'opensky','ultranote.js'),copy,fs.constants.COPYFILE_EXCL);
  fs.writeFileSync(file,content);
  console.log('Adapter ready in the separate Opensky checkout. Run npm ci and npm start there.');
}

async function main([cmd,arg]){
  if(process.platform!=='linux'||!process.getuid()) throw Error('Use your regular Linux desktop account.');
  if(cmd==='prepare'&&arg) return setup(arg);
  if(cmd==='status'){
    const result=await require('../opensky/ultranote').send({action:'status'},AbortSignal.timeout(5000));
    if(!result.ok) throw Error('Pairing rejected');
    return console.log('Connected. Local model:',result.model||'not configured');
  }
  if(cmd==='enable-workspace'||cmd==='disable-workspace'){
    if(!require('../opensky-service').pairing(dir)) throw Error('Enable pairing from this checkout first.');
    const flags=process.argv.slice(3);
    const allowed=['edit','work','network','trash'];
    if(flags.some(f=>!allowed.includes(f))) throw Error('Unknown permission. Choose edit, work, network or trash.');
    const data=JSON.parse(fs.readFileSync(pair,'utf8'));
    data.permissions=cmd==='enable-workspace'?['workspace',...new Set(flags)]:[];
    const tmp=pair+'.'+crypto.randomUUID();
    fs.writeFileSync(tmp,JSON.stringify(data),{mode:0o600,flag:'wx'});
    fs.renameSync(tmp,pair);
    console.log('Workspace access:',data.permissions.join(', ')||'disabled');
    return;
  }
  if(cmd==='enable'){
    fs.mkdirSync(dir,{recursive:true,mode:0o700});
    const d=fs.lstatSync(dir);
    if(!d.isDirectory()||d.uid!==process.getuid()||(d.mode&0o077)) throw Error('Pairing folder must be owner-only.');
    if(!require('../opensky-service').pairing(dir)){
      fs.writeFileSync(pair,JSON.stringify({root,key:crypto.randomBytes(32).toString('hex')}),{mode:0o600,flag:'wx'});
    }
    console.log('Paired with this UltraNote checkout. Restart only UltraNote to load the connector.');
    return;
  }
  if(cmd==='disable'){
    if(!require('../opensky-service').pairing(dir)) throw Error('This checkout is not paired.');
    fs.unlinkSync(pair);
    console.log('Access revoked. Restart UltraNote to close the local socket.');
    return;
  }
  throw Error('Usage: node scripts/opensky.js prepare /path/to/opensky | enable | status | disable | enable-workspace [edit work network trash] | disable-workspace');
}
if(require.main===module) main(process.argv.slice(2)).catch(error=>{
  console.error('OpenSky setup:',error.message);process.exitCode=1;
});
module.exports={setup,patch};
