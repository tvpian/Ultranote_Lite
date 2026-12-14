const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {Client}=require('@modelcontextprotocol/sdk/client/index.js');
const {StdioClientTransport}=require('@modelcontextprotocol/sdk/client/stdio.js');
const {workspaceSources,searchSources}=require('../sources');
const data={notes:[{id:'n',title:'Orbit',content:'Blue target',attachments:[{name:'private'}]},
  {id:'hidden',deletedAt:1,title:'Orbit deleted'}],tasks:[{id:'t',title:'Review',status:'TODO'}]};
test('MCP advertises read-only tools and excludes deleted notes and attachments',async t=>{
  const dir=await fs.mkdtemp(path.join(__dirname,'fixture-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  for(const file of ['mcp-server.js','sources.js']) await fs.copyFile(path.resolve(__dirname,'..',file),path.join(dir,file));
  await fs.writeFile(path.join(dir,'data.json'),JSON.stringify(data));
  const client=new Client({name:'test',version:'1'});
  t.after(()=>client.close());
  await client.connect(new StdioClientTransport({command:process.execPath,args:[path.join(dir,'mcp-server.js')]}));
  const tools=(await client.listTools()).tools;
  assert.deepEqual(tools.map(x=>x.name).sort(),['fetch','search']);
  assert.ok(tools.every(x=>x.annotations.readOnlyHint));
  const call=async(name,args)=>JSON.parse((await client.callTool({name,arguments:args})).content[0].text);
  const {results}=await call('search',{query:'Orbit'});
  assert.equal(results.length,1);
  const result=await call('fetch',{id:results[0].id});
  assert.equal(result.text,'Blue target');
  assert.ok(!JSON.stringify(result).includes('private'));
  assert.ok((await call('fetch',{id:'notes:hidden'})).error);
});
test('providers receive only selected sources and OpenAI requires consent', async t=>{
  const handlers={};
  const app={post:(k,fn)=>handlers[k]=fn,get:()=>{}};
  require('../assistant-api')(app,()=>data);
  const env={LM_STUDIO_MODEL:'studio',LLAMA_CPP_MODEL:'llama',OLLAMA_MODEL:'ollama',OPENAI_API_KEY:'test'};
  const original=process.env;
  process.env={...original,...env};
  t.after(()=>{process.env=original;});
  let sent;
  t.mock.method(global,'fetch',async(url,options)=>{
    sent={url,body:JSON.parse(options.body)};
    return Response.json({response:'Ollama',choices:[{message:{content:'Chat'}}],output:[{content:[{type:'output_text',text:'API'}]}]});
  });
  const excerpts=searchSources(workspaceSources(data),'Orbit');
  const ask=async(provider,consent)=>{
    const res={status(code){this.code=code;return this;},set(){return this;},json(obj){this.body=obj;}};
    await handlers['/api/ai/ask']({body:{provider,consent,question:'What is Orbit?',excerpts}},res);
    return res;
  };
  assert.equal((await ask('openai',false)).code,400);
  assert.equal(sent,undefined);
  for(const [provider,port] of [['studio',1234],['llama',8080],['ollama',11434]]) {
    assert.equal((await ask(provider,false)).body.answer,provider==='ollama'?'Ollama':'Chat');
    assert.equal(new URL(sent.url).origin,'http://127.0.0.1:'+port);
    assert.doesNotMatch(JSON.stringify(sent.body),/Review|private|deleted/);
  }
  assert.equal((await ask('openai',true)).body.answer,'API');
  assert.equal(sent.body.store,false);
  assert.equal(sent.url,'https://api.openai.com/v1/responses');
  excerpts[0].text='modified';
  assert.equal((await ask('studio')).code,409);
});
