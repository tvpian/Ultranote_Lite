// Only authenticated Study captures come here. Re-encode an actual raster
// before storing it. No file paths, HTML, or remote image URLs from clients.
const fs=require('node:fs');
const path=require('node:path');
const {execFile}=require('node:child_process');
const {createHash,randomUUID}=require('node:crypto');
const limit=10*1024*1024;
let active=0;

function recognize(png){
  const language=process.env.STUDY_OCR_LANG||'eng';
  if(language==='off') return {status:'off'};
  if(!/^[a-zA-Z_]+(?:\+[a-zA-Z_]+)*$/.test(language)) return {status:'unavailable'};
  return new Promise(resolve=>{
    const child=execFile('tesseract',['stdin','stdout','-l',language,'--psm','11'],{
      timeout:5000,killSignal:'SIGKILL',maxBuffer:128*1024,env:{...process.env,OMP_THREAD_LIMIT:'1'}
    },(error,out)=>{
      if(error) return resolve({status:'unavailable'});
      const text=out.replace(/\r/g,'').trim().slice(0,20000);
      resolve({status:text?'read':'empty',text});
    });
    child.stdin.on('error',()=>{}); // Missing tool or timeout closes stdin early.
    child.stdin.end(png);
  });
}

function prepare(data){
  if(typeof data!=='string'||data.length>Math.ceil(limit/3)*4+32) throw Error();
  const match=/^data:image\/(png|jpeg|webp);base64,/.exec(data);
  if(!match) throw Error();
  const bytes=Buffer.from(data.slice(match[0].length),'base64');
  if(!bytes.length||bytes.length>limit) throw Error();
  const magic=match[1]==='png'?bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a':
    match[1]==='jpeg'?bytes.readUInt16BE(0)===0xffd8:
    bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';
  if(!magic) throw Error();
  return bytes;
}

// The async decode and OCR finish before the synchronous read/modify/write.
// A retry hashes the original bytes, independent of OCR or the new file id.
async function captureImage(input,commit,directory){
  const fail=(status,error)=>({status,body:{error}});
  if(!/^[a-f0-9]{32}$/.test(input.requestId)||!(input.dest==='study'||(input.dest==='note'&&input.clip)))
    return fail(400,'Choose a Study note for your image.');
  if(active>=2) return fail(503,'Image processing is busy. Retry shortly.');
  active++;
  try{
    let png,bytes;
    try{
      bytes=prepare(input.image);
      png=await require('sharp')(bytes,{limitInputPixels:24000000}).rotate().png().toBuffer();
      if(png.length>32*1024*1024) throw Error();
    }catch{
      return fail(400,'Use a PNG, JPEG or WebP image up to 10 MB and 24 megapixels.');
    }
    const ocr=await recognize(png);
    const id=randomUUID();
    let markdown='![Study image](/api/attachments/'+id+')';
    if(ocr.text){
      // OCR is untrusted text. A longer fence prevents it from becoming links or markup.
      const fence='~'.repeat(Math.max(3,...(ocr.text.match(/~+/g)||[]).map(s=>s.length+1)));
      markdown+='\n\n**Image text (OCR)**\n\n'+fence+'text\n'+ocr.text+'\n'+fence;
    }
    const files=[];
    function store(suffix,content){
      const file=path.join(directory,id+suffix);
      fs.writeFileSync(file,content,{flag:'wx',mode:0o600});
      files.push(file);
    }
    let committed=false;
    try{
      const result=commit({
        markdown,ocr:ocr.status,digest:createHash('sha256').update(bytes).digest('hex'),
        store(){
          store('.bin',png);
          store('.meta.json',JSON.stringify({type:'image/png',name:'Study image.png'}));
        }
      });
      committed=!!result.body.ok;
      return result;
    }catch{
      return fail(500,'Image save failed. Please retry.');
    }finally{
      if(!committed) for(const file of files) try{fs.unlinkSync(file);}catch{}
    }
  }finally{active--;}
}
module.exports={captureImage};
