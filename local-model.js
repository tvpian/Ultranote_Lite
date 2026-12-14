// Background jobs must never fall through to a remote chat provider.
function localModel(env=process.env) {
  for(const [variable,provider,port] of [
    ['LM_STUDIO_MODEL','LM Studio',1234],
    ['LLAMA_CPP_MODEL','llama.cpp',8080],
    ['OLLAMA_MODEL','Ollama',11434]
  ]) {
    const model=env[variable]?.trim();
    if(model) return {model,provider,port};
  }
  return null;
}

async function generateJSON(config,system,prompt,{tokens=320,timeout=60000}={}) {
  const {model,port}=config;
  const ollama=port===11434;
  const body=ollama?{model,stream:false,format:'json',system,prompt,options:{num_predict:tokens,num_ctx:4096}}:
    {model,stream:false,max_tokens:tokens,messages:[{role:'system',content:system},{role:'user',content:prompt}]};
  const endpoint='http://127.0.0.1:'+port+(ollama?'/api/generate':'/v1/chat/completions');
  const result=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},
    redirect:'error',signal:AbortSignal.timeout(timeout),body:JSON.stringify(body)});
  if(!result.ok) throw Error('Model HTTP '+result.status);
  const data=await result.json();
  const answer=ollama?data.response:data.choices?.[0]?.message?.content;
  if(typeof answer!=='string') throw SyntaxError('Missing answer');
  const text=answer.replace(/<think>[\s\S]*?<\/think>/gi,'');
  return JSON.parse(text.slice(text.indexOf('{'),text.lastIndexOf('}')+1));
}
module.exports={localModel,generateJSON};
