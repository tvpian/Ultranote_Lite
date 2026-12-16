const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const sharp=require('sharp');
const {captureImage}=require('../study-image');
const {saveCapture}=require('../phone-capture');

function setup(t,lang='off'){
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'study-capture-'));
  const old=process.env.STUDY_OCR_LANG;
  process.env.STUDY_OCR_LANG=lang;
  t.after(()=>{
    if(old===undefined) delete process.env.STUDY_OCR_LANG;
    else process.env.STUDY_OCR_LANG=old;
    fs.rmSync(directory,{recursive:true,force:true});
  });
  let db={notes:[]};
  return {
    get notes(){return db.notes;},
    files:()=>fs.readdirSync(directory),
    read:name=>fs.readFileSync(path.join(directory,name)),
    capture(fields,fail=false){
      const payload={requestId:'a'.repeat(32),dest:'study',day:'2026-12-16',...fields};
      return captureImage(payload,image=>saveCapture(payload,()=>structuredClone(db),value=>{
        if(fail) return false;
        db=value;
        return true;
      },null,image),directory);
    }
  };
}
async function raster(format='png'){
  const buffer=await sharp({create:{width:25,height:20,channels:3,background:'white'}}).toFormat(format).toBuffer();
  return 'data:image/'+format+';base64,'+buffer.toString('base64');
}
test('images use inline attachment pointers and stable retries across destinations',async t=>{
  const f=setup(t);
  const image=await raster('jpeg');
  const input={image,studyTitle:'Results'};
  const first=await f.capture(input);
  assert.equal(first.body.ocr,'off');
  assert.equal(first.body.studyId,f.notes[0].id);
  assert.deepEqual(await f.capture(input),first);
  assert.equal((await f.capture({...input,image:await raster('webp')})).status,409);
  assert.equal(f.files().length,2);
  const match=/^!\[Study image\]\(\/api\/attachments\/([\da-f-]+)\)$/.exec(f.notes[0].content);
  assert.ok(match);
  assert.equal((await sharp(f.read(match[1]+'.bin')).metadata()).format,'png');
  assert.equal(JSON.parse(f.read(match[1]+'.meta.json')).type,'image/png');
  const second=await f.capture({image:await raster('webp'),requestId:'b'.repeat(32),studyId:first.body.studyId,text:'Caption'});
  assert.equal(second.body.study,'appended');
  assert.equal(f.notes.length,1);
  assert.match(f.notes[0].content,/\n\n---\n\nCaption\n\n!\[Study image\]/);
  assert.equal(JSON.stringify(f.notes).includes('base64'),false);
});
test('invalid formats, deleted destinations, failed writes and unrelated captures leave no files',async t=>{
  const f=setup(t);
  const image=await raster();
  for(const invalid of ['https://example.org/file','data:image/svg+xml;base64,PHN2Zy8+','data:image/png;base64,SGVsbG8=',image.replace('png','jpeg')]){
    assert.equal((await f.capture({image:invalid})).status,400);
  }
  assert.equal((await f.capture({image,dest:'today'})).status,400);
  assert.equal((await f.capture({image,studyId:'gone'})).status,409);
  assert.equal((await f.capture({image},true)).status,500);
  assert.equal(f.files().length,0);
  assert.equal(f.notes.length,0);
});
test('missing OCR language never loses the figure or the web source',async t=>{
  const f=setup(t,'missing_language_for_test');
  const input={image:await raster(),dest:'note',clip:{title:'Web',url:'https://example.org/abc',note:''}};
  const result=await f.capture(input);
  assert.equal(result.body.ocr,'unavailable');
  assert.ok(result.body.ok);
  const next=await f.capture({...input,requestId:'b'.repeat(32)});
  assert.equal(next.body.study,'appended');
  assert.equal(f.notes.length,1);
  assert.equal(f.notes[0].studyUrl,input.clip.url);
  assert.equal(f.notes[0].content.match(/!\[Study image\]/g).length,2);
});
