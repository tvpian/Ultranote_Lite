"""Run the extension gateway view with simulated Chrome APIs against the real gateway on loopback."""
import shutil
import subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[1]
ext=root/'chrome-extension-agent-capture'
origin='https://gateway.example.test'
server=subprocess.Popen(['node','-e',"""
const {createGateway}=require('./gateway/server');
const {project}=require('./gateway-projection');
const env={ULTRA_GATEWAY_ORIGIN:'https://gateway.example.test',ULTRA_CHROME_ID:'a'.repeat(32),ULTRA_REMOTE_CAPTURE:'1'};
const app=createGateway(env,{grants:()=>['workspace','edit'],consume:(client,edit,proof)=>client==='chrome'&&edit&&proof==='test',
  call:async b=>{
    if(b.action==='gateway-read')return project({notes:[{id:'n1',title:'Architecture',content:'Robot study'}]},b);
    if(b.text!=='Highlight')throw Error();
    return {ok:true};
  }});
const server=require('node:http').createServer((req,res)=>{req.headers.host='gateway.example.test';app(req,res)});
server.listen(0,'127.0.0.1',()=>console.log(server.address().port));
"""],cwd=root,stdout=subprocess.PIPE)
try:
    port=int(server.stdout.readline())
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=shutil.which('chromium'))
        page=browser.new_page()
        page.set_default_timeout(6000)
        def route(r):
            req=r.request
            path=req.url[len(origin):]
            if path in ['/gateway.html','/gateway.js','/capture.css']:
                return r.fulfill(path=ext/path[1:])
            if not path.startswith(('/token','/authorize?','/approve','/revoke','/mcp')):
                return r.abort()
            res=r.fetch(url='http://127.0.0.1:'+str(port)+path,max_redirects=0,headers={**req.headers,'origin':origin})
            if path=='/approve' and res.status==303:
                return r.fulfill(status=200,body=res.headers['location'])
            r.fulfill(response=res)
        page.route('**/*',route)
        page.add_init_script("""
        const memory={};
        const area={get:async key=>({[key]:memory[key]}),set:async x=>Object.assign(memory,x),remove:async k=>delete memory[k]};
        chrome.runtime={id:'a'.repeat(32)};
        chrome.storage={local:area,session:area};
        chrome.permissions={request:async()=>true};
        chrome.identity={getRedirectURL:()=> 'https://'+'a'.repeat(32)+'.chromiumapp.org/mcp',
          launchWebAuthFlow:async({url})=>{
            const doc=new DOMParser().parseFromString(await (await fetch(url)).text(),'text/html');
            const ticket=doc.querySelector('[name=ticket]').value;
            return (await fetch('/approve',{method:'POST',body:new URLSearchParams({ticket,proof:'test',capture:'yes'})})).text();
          }};
        """)
        page.goto(origin+'/gateway.html')
        page.fill('#origin',origin)
        page.check('#capture')
        page.click('#connect')
        try:
            page.fill('#query','robot')
            page.click('#search')
            page.click('#results button')
            page.wait_for_selector('text=Robot study')
            page.fill('#text','Highlight')
            page.fill('#url','https://example.org/paper')
            page.click('#highlight')
            page.wait_for_selector('text=Study highlight saved.')
            page.click('#disconnect')
            page.wait_for_selector('text=Disconnected')
            print('Gateway Chrome UI, OAuth, MCP search, fetch, highlight and disconnect passed')
        except Exception:
            print(page.inner_text('#status'))
            raise
        finally:
            browser.close()
finally:
    server.terminate()
    server.wait()
