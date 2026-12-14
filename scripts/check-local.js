// Probe only loopback servers. This script never opens the workspace database.
const providers={
  studio:['LM_STUDIO_MODEL','http://127.0.0.1:1234/v1/models'],
  llama:['LLAMA_CPP_MODEL','http://127.0.0.1:8080/v1/models'],
  ollama:['OLLAMA_MODEL','http://127.0.0.1:11434/api/tags']
};
async function check(name) {
  if(!Object.hasOwn(providers,name)) throw Error('Choose studio, llama or ollama.');
  const [variable,url]=providers[name];
  const result=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(5000)});
  if(!result.ok) throw Error('HTTP '+result.status+' from '+url);
  const data=await result.json();
  const ids=name==='ollama'?data.models.map(m=>m.name):data.data.map(m=>m.id);
  if(!ids.length) throw Error('Load a chat model first.');
  console.log('Add one chat model to .env using its exact ID. Available entries:');
  ids.forEach(id=>console.log(variable+'='+id));
}
check(process.argv[2]||'studio').catch(err=>{
  console.error(err.message,'Check the local server and its port.');
  process.exitCode=1;
});
