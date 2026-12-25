const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const {once}=require('node:events');
const {Client}=require('@modelcontextprotocol/sdk/client/index.js');
const {StdioClientTransport}=require('@modelcontextprotocol/sdk/client/stdio.js');
const {companion,pairing}=require('../opensky-service');
const {controller,send,matches}=require('../opensky/ultranote');
const root=path.resolve(__dirname,'..');
process.env.STUDY_OCR_LANG='off';

async function fixture(t){
  const home=fs.mkdtempSync('/tmp/un-');
  const dir=path.join(home,'.config','ultranote-opensky');
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const pair=path.join(dir,'pair.json');
  fs.writeFileSync(pair,JSON.stringify({root,key:'a'.repeat(64)}),{mode:0o600});
  const file=randomUUID()+'.sock';
  fs.writeFileSync(path.join(dir,'active'),file);
  let db={notes:[],projects:[{id:'p',name:'Robotics'}],tasks:[],links:[],settings:{}};
  const read=()=>structuredClone(db);
  const server=companion({read,write:next=>{db=next;return true;},directory:home,
    jobs:{auto(){}},attachmentPath:id=>path.join(home,id+'.bin'),secret:()=>pairing(dir),access:()=>['workspace'],
    model:()=>({model:'test'}),infer:async()=>({answer:'See [1]'})}).listen(path.join(dir,file));
  await once(server,'listening');
  t.after(()=>{server.close();fs.rmSync(home,{recursive:true,force:true});});
  const call=(body,signal)=>send(body,signal,dir);
  return {home,read,pair,call};
}
test('desktop selections, clipboard, screenshots, search and cancellation',async t=>{
  const {call,read,pair}=await fixture(t);
  const run=controller(call);
  const png=await require('sharp')({create:{width:8,height:8,channels:3,background:'red'}}).png().toBuffer();
  const options={signal:new AbortController().signal,dialog:{showMessageBox:async()=>({response:1})},
    screenshot:async()=>'data:image/png;base64,'+png.toString('base64'),
    nativeImage:{createFromDataURL:()=>({resize:()=>({})})},
    clipboard:{read:async()=>[{types:['text/plain'],getType:async()=>new Blob(['trajectory'])}]}};
  const command=text=>run('UltraNote '+text,options);
  assert(matches('Hey, Ultra Note study'));
  assert(!matches('Explain UltraNote'));
  assert.match(await command('study Policy'),/Selected/);
  for(const text of ['note velocity','paste','screenshot architecture']) assert.match(await command(text),/Saved/);
  assert.equal(read().notes.length,1);
  assert.match(read().notes[0].content,/velocity[\s\S]*trajectory[\s\S]*architecture[\s\S]*attachments/);
  assert.equal((await call({action:'ask',text:'trajectory'})).answer,'See [1]');
  await command('source https://example.org/paper');
  await command('note first');
  await command('note second');
  assert.equal(read().notes.length,2);
  assert.match(read().notes[1].content,/first[\s\S]*second/);
  await command('project Robotics');
  assert.match(await command('blocker stuck'),/Saved/);
  assert.equal(read().workLog.entries[0].projectId,'p');
  options.dialog.showMessageBox=async()=>({response:0});
  assert.match(await command('today cancelled'),/Cancelled/);
  assert.equal(read().notes.length,2);
  fs.chmodSync(pair,0o644);
  await assert.rejects(call({action:'status'}));
});
test('stdio tools default to read only and opt-in saves use the running companion',async t=>{
  const {home,read}=await fixture(t);
  async function start(...args){
    const client=new Client({name:'integration',version:'1'});
    await client.connect(new StdioClientTransport({command:process.execPath,
      args:[path.join(root,'mcp-server.js'),...args],env:{HOME:home}}));
    t.after(()=>client.close());
    return client;
  }
  const list=async client=>(await client.listTools()).tools.map(x=>x.name);
  assert.deepEqual(await list(await start()),['search','fetch']);
  assert.equal((await list(await start('--desktop'))).length,6);
  const client=await start('--desktop','--allow-capture');
  assert.equal((await list(client)).length,11);
  const call=async(name,args)=>{
    const response=await client.callTool({name,arguments:args});
    assert(!response.isError,response.content[0].text);
    return JSON.parse(response.content[0].text);
  };
  const args={studyTitle:'Paper',text:'velocity',requestId:'c'.repeat(32)};
  const {studyId}=await call('append_study_note',args);
  await call('append_study_note',args);
  await call('append_study_note',{studyId,text:'speed'});
  assert.equal(read().notes.length,1);
  assert.equal((await call('list_study_notes',{})).items[0].id,studyId);
  assert.match(read().notes[0].content,/speed/);
  await call('capture_task',{text:'Review paper'});
  await call('research_inbox',{text:'Experiment'});
  await call('save_reading_link',{url:'https://example.org/article'});
  assert.equal(read().links.length,1);
  assert.equal(read().tasks.length,1);
  await call('add_work_entry',{kind:'log',text:'privateworktoken'});
  assert.deepEqual((await call('find_research',{query:'privateworktoken'})).hits,[]);
  assert((await client.callTool({name:'append_study_note',arguments:{text:'ambiguous'}})).isError);
});

test('remote projection sees the same source captures on the private socket',async t=>{
  const {read,call}=await fixture(t);
  const input={action:'append',url:'https://example.org/video',day:'2026-12-20',text:'Architecture',requestId:'1'.repeat(32)};
  await call(input);
  await call(input);
  await call({...input,text:'Calibration',requestId:'2'.repeat(32)});
  assert.equal(read().notes.length,1);
  const {results}=await call({action:'gateway-read',name:'search',input:{query:'Architecture'}});
  assert.equal(results.length,1);
  const record=await call({action:'gateway-read',name:'fetch',input:{id:results[0].id}});
  assert.match(record.text,/Calibration/);
  assert.equal(record.text.split('Architecture').length,2);
});
