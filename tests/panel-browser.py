"""Run with python3 tests/panel-browser.py. Only Chrome-specific APIs are simulated."""
from pathlib import Path
import json
import shutil
import socket
import subprocess
import tempfile
import os
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
extension = root / 'chrome-extension-agent-capture'

def exercise(browser, origin):
    profile = browser.new_context(viewport={'width': 360, 'height': 740})
    assert profile.request.post(origin+'/api/actions/records_list',data={'collection':'notes'},
        headers={'X-Requested-With':'XMLHttpRequest'}).status == 401
    profile.request.post(origin+'/login', form={'password':'fixture'})
    page=profile.new_page()
    page.set_default_timeout(8000)
    errors=[]
    page.on('pageerror',lambda ex: errors.append(str(ex)))
    page.route(origin+'/fixture/*',lambda r:r.fulfill(path=extension/r.request.url.split('/')[-1]))
    page.add_init_script("""
        chrome.windows={getCurrent:async()=>({id:23})};
        chrome.storage={local:{get:async()=>({un_host:location.origin})},session:{
          get:async k=>({[k]:JSON.parse(sessionStorage.getItem(k)||'null')}),
          set:async obj=>Object.entries(obj).forEach(([k,v])=>sessionStorage.setItem(k,JSON.stringify(v))),
          remove:async k=>sessionStorage.removeItem(k)
        }};
        chrome.tabs={query:async()=>[{id:42}]};
        chrome.scripting={executeScript:async()=>[{result:{title:'Reviewed discussion',
          text:'## You\\n\\nExample',provider:'Claude',count:1,source:'https://claude.ai/chat/test'}}]};
    """)
    page.goto(origin+'/fixture/panel.html')
    page.wait_for_selector('#edit')
    assert not page.locator('iframe,nav').count()
    assert not page.is_visible('#tools')
    lecture=r"""# Lecture 4: Transfer Learning & Fine-Tuning



**Course:** Self-Supervised Learning A-Z: Theory & Hands-On Python

**GitHub Repo:** [https://example.org/course_self_supervised_learning](https://example.org/course_self_supervised_learning)

\---

## Comparison

\| Aspect | Transfer Learning | Fine-Tuning |

\| --- | --- | --- |

\| **Base Model Weights** | Frozen (not updated) | Unfrozen (updated slowly) |

\| **When to Use** | Very small dataset | Enough labeled data |

\| **Pros** | Fast | Often boosts accuracy |

\| **Cons** | Lower accuracy ceiling | Higher risk of overfitting |

\---

## Why Fine-Tuning Overfits More Easily (Degrees of Freedom)

**Transfer Learning:** Locks millions of parameters in place."""
    page.click('#rich')
    page.evaluate("action('notebooks_create',{title:'Lecture notebook'})")
    page.select_option('#kind','page')
    page.select_option('#book',label='Lecture notebook')
    page.fill('#title','Lecture four')
    page.focus('#rich')
    profile.grant_permissions(['clipboard-write','clipboard-read'])
    page.evaluate('text=>navigator.clipboard.writeText(text)',lecture)
    page.keyboard.press('Control+v')
    page.wait_for_selector('#rich h1')
    page.click('#save')
    page.wait_for_function("document.getElementById('state').textContent==='Saved'")
    record=next(n for n in profile.request.get(origin+'/api/db').json()['notes'] if n['title']=='Lecture four')
    page.click('#back')
    page.get_by_text('Lecture four',exact=True).click()
    page.wait_for_selector('#rich h1')
    assert page.locator('#rich tbody tr').count()==4
    assert page.locator('#rich tbody strong').count()==4
    assert page.locator('#rich hr').count()==2
    assert page.locator('#rich h2').count()==2 and page.locator('#rich a').count()==1
    assert '\\|' not in record['content'] and '\\---' not in record['content']
    assert '| Aspect | Transfer Learning | Fine-Tuning |\n| --- | --- | --- |\n| **Base Model Weights**' in record['content']
    # Open the same server record through the app's actual notebook preview.
    app=profile.new_page()
    app.set_viewport_size({'width':1380,'height':910})
    app.goto(origin+'/')
    app.wait_for_selector('#workspaceTools summary',state='attached',timeout=10000)
    app.evaluate("r=>{route='notebooks';currentNotebookId=r.notebookId;currentPageId=r.id;render()}",record)
    app.click('#pgToggleModeBtn [data-view=preview]')
    preview=app.locator('#pgPreview')
    assert app.input_value('#pgContent')==record['content']
    assert preview.locator('tbody tr').count()==4
    assert preview.locator('td strong').count()==4
    assert preview.locator('h1').count()==1 and preview.locator('h2').count()==2
    assert preview.locator('a').count()==1 and preview.locator('hr').count()==2
    assert preview.locator('tbody tr').first.evaluate("el=>getComputedStyle(el).display")=='table-row'
    app.set_viewport_size({'width':375,'height':812})
    assert preview.locator('tbody tr').first.evaluate("el=>getComputedStyle(el).display")=='block'
    assert preview.evaluate("el=>el.scrollWidth<=el.clientWidth+1")
    assert preview.locator('tbody td').nth(2).get_attribute('data-column')=='Fine-Tuning'
    # Plain-text chat copies may have no blank lines on either side of a table.
    compact='\n'.join(line.replace('**','').lstrip('# ') for line in record['content'].splitlines()
                      if line.strip() and line!='---')
    app.click('#pgToggleModeBtn [data-view=edit]')
    app.eval_on_selector('#pgContent','(el,v)=>el.value=v',compact)
    app.click('#pgToggleModeBtn [data-view=preview]')
    assert preview.locator('tbody tr').count()==4
    assert 'Why Fine-Tuning' not in preview.locator('table').inner_text()
    assert 'Why Fine-Tuning' in preview.inner_text()
    assert app.input_value('#pgContent')==compact
    assert app.evaluate(r"""text=>{
      const parsed=source=>{
        const t=document.createElement('template');
        t.innerHTML=markdownToHtml(source);
        return t.content;
      };
      const tsv='Comparison\nA\tB\tC\n1\t2\t3\nNext section';
      if(parsed(tsv).querySelectorAll('tbody tr').length!==1)return false;
      const html='<div role="heading" aria-level="2">Topic</div><p><strong>Details</strong></p>';
      if(!StudyClipboard.rich(html,'Topic Details').startsWith('## Topic'))return false;
      const previous=window.marked;
      try{
        window.marked=undefined;
        const result=parsed(text+'\n<script>alert(1)</script>');
        return result.querySelectorAll('tbody tr').length===4&&!result.querySelector('script');
      }finally{window.marked=previous;}
    }""",compact)
    assert page.eval_on_selector('#rich tbody tr','el=>getComputedStyle(el).display')=='block'
    page.set_viewport_size({'width':800,'height':740})
    assert page.eval_on_selector('#rich tbody tr','el=>getComputedStyle(el).display')=='table-row'
    page.set_viewport_size({'width':360,'height':740})
    assert page.evaluate(r'''()=>{
      const html='<p>| A | B |</p><p>| --- | --- |</p><p>| <strong>Cell</strong> | B |</p>';
      const body=StudyClipboard.rich(html,'');
      const code='```text\n\\| A | B |\n\n\\| --- | --- |\n\\---\n```';
      return body==='| A | B |\n| --- | --- |\n| **Cell** | B |' &&
        StudyClipboard.normalize(code)===code &&
        StudyClipboard.normalize('\\| Ordinary prose |')==='\\| Ordinary prose |';
    }''')
    # Clipboard exports can escape every Markdown token and line break.
    technical=(root/'tests/fixtures/escaped-lecture.txt').read_text().strip()
    page.click('#format')
    page.click('#mode')
    page.focus('#raw')
    page.keyboard.press('Control+a')
    page.evaluate('text=>navigator.clipboard.writeText(text)',technical)
    page.keyboard.press('Control+v')
    clean=page.input_value('#raw')
    assert '**Course:**' in clean and '# Lecture 4' in clean,repr(clean[:180])
    page.click('#save')
    page.wait_for_function("document.getElementById('state').textContent==='Saved'")
    page.click('#back')
    page.get_by_text('Lecture four',exact=True).click()
    page.wait_for_selector('#rich h1')
    assert page.locator('#rich strong code').count()==2
    assert page.locator('#rich tbody tr').count()==5
    assert 'verbose=1' in page.locator('#rich pre').inner_text()
    app.reload()
    app.wait_for_selector('#workspaceTools summary',state='attached')
    app.evaluate("r=>{route='notebooks';currentNotebookId=r.notebookId;currentPageId=r.id;render()}",record)
    app.click('#pgToggleModeBtn [data-view=preview]')
    def check_technical():
        assert preview.locator('h1').count()==1 and preview.locator('h2').count()==3
        assert preview.locator('strong').first.inner_text()=='Course:'
        assert preview.locator('strong code').count()==2
        assert preview.locator('a').get_attribute('href')=='https://example.org/course_self_supervised_learning'
        assert preview.locator('th strong').count()==3 and preview.locator('tbody tr').count()==5
        assert preview.locator('li').count()==4
        assert '                    verbose=1' in preview.locator('pre code.language-python').inner_text()
        assert 'Fine-tuning' not in preview.locator('pre').inner_text()
        assert 'Fine-tuning' in preview.locator('li').last.inner_text()
    check_technical()
    app.click('#pgToggleModeBtn [data-view=edit]')
    app.eval_on_selector('#pgContent','(el,v)=>el.value=v',technical)
    app.click('#pgToggleModeBtn [data-view=preview]')
    check_technical()
    assert app.input_value('#pgContent')==technical
    app.click('#pgToggleModeBtn [data-view=edit]')
    if not app.is_visible('#pgContent'):
        app.click('#nbPageEditor .ub-toggle')
    app.focus('#pgContent')
    app.keyboard.press('Control+a')
    app.evaluate("""text=>navigator.clipboard.write([new ClipboardItem({
      'text/plain':new Blob([text],{type:'text/plain'}),
      'text/html':new Blob(['<pre><code>'+text+'</code></pre>'],{type:'text/html'})
    })])""",technical)
    app.keyboard.press('Control+v')
    assert app.input_value('#pgContent')==clean
    app.click('#pgToggleModeBtn [data-view=preview]')
    check_technical()
    assert app.evaluate(r"""()=>{
      const literal='\\*\\*literal\\*\\*';
      const code='```python\nprint(r"\\*\\*example\\*\\*")\n```';
      const text='\\# Heading\n\\*\\*Bold\\*\\*\n'+code+'\nC:\\Users\\notes\n$\\frac{a}{b}$';
      return StudyClipboard.decodeExport(literal)===literal &&
        StudyClipboard.decodeExport(text)==='# Heading\n**Bold**\n'+code+'\nC:\\Users\\notes\n$\\frac{a}{b}$';
    }""")
    app.close()
    page.click('#back')
    page.click('#rich')
    page.fill('#title','Panel exercise')
    page.fill('#rich','Experiment')
    page.focus('#rich')
    page.keyboard.press('Control+a')
    page.click('#format')
    page.click('[data-cmd=bold]')
    page.click('#mode')
    assert '**Experiment**' in page.input_value('#raw')
    page.click('#mode')
    page.locator('#file').set_input_files(str(extension/'ultranote-32.png'))
    page.wait_for_selector('#rich img[data-path]')
    page.click('#save')
    page.wait_for_function("document.getElementById('state').textContent==='Saved'")
    page.click('#back')
    page.get_by_text('Panel exercise',exact=True).click()
    page.wait_for_function("document.querySelector('#rich img[data-path]')?.naturalWidth>0")
    page.fill('#title','Edited title')
    page.reload()
    page.wait_for_function("document.querySelector('#title').value==='Edited title'")
    before=profile.request.get(origin+'/api/db').json()
    note=next(x for x in before['notes'] if x['title']=='Panel exercise')
    assert '**Experiment**' in note['content'] and '/api/attachments/' in note['content'],note['content']
    assert 'data:image' not in note['content']
    page.evaluate("""async id=>{
        const latest=await action('record_get',{id,collection:'notes'});
        await action('notes_update',{id,version:latest.version,changes:{title:'Changed elsewhere'}});
    }""",note['id'])
    page.click('#save')
    page.wait_for_selector('#conflict')
    page.click('#reload')
    page.get_by_text('Changed elsewhere',exact=False).first.wait_for()
    page.click('#copy')
    page.wait_for_function("document.querySelector('#title').value==='Edited title (copy)'")
    page.click('#back')
    # A sidebar can stay open on a new tab with no activeTab grant.
    page.evaluate('''()=>{
        window.requested=[];
        window.grant=false;
        window.activeId=42;
        window.reads=0;
        const original=chrome.scripting.executeScript;
        chrome.tabs.query=async()=>[{id:activeId,url:window.site}];
        chrome.permissions={request:async({origins})=>{
          requested.push(origins);
          if(grant) window.site='https://claude.ai/chat/test';
          if(window.switched) activeId++;
          return grant;
        }};
        chrome.scripting.executeScript=async opts=>{
          if(!window.site) throw Error('Cannot access contents of url. Extension manifest must request permission.');
          reads++;
          return original(opts);
        };
    }''')
    page.click('#import')
    page.wait_for_selector('#access')
    assert page.locator('#sites button').count()==3
    page.click('#sites button:has-text("Allow Claude")')
    page.wait_for_function("document.querySelector('#feedback').textContent.includes('declined')")
    assert page.evaluate('reads')==0
    page.evaluate('window.grant=true;window.switched=true')
    page.click('#sites button:has-text("Allow Claude")')
    page.wait_for_function("document.querySelector('#feedback').textContent.includes('does not match')")
    assert page.evaluate('reads')==0
    page.evaluate('window.site=undefined;window.switched=false')
    page.click('#import')
    page.click('#sites button:has-text("Allow Claude")')
    assert page.evaluate('requested')==[['https://claude.ai/*']]*3
    page.wait_for_function("document.querySelector('#rich').innerText.includes('Example')")
    page.click("#import")
    page.wait_for_function("document.querySelector('#feedback').textContent.includes('already in the note')")
    assert page.inner_text("#rich").count("Example")==1
    page.select_option('#kind','idea')
    page.click('#save')
    page.wait_for_function("document.querySelector('#state').textContent==='Saved'")
    db=profile.request.get(origin+'/api/db').json()
    row=next(n for n in db['notes'] if n['title']=='Reviewed discussion')
    assert row['type']=='idea' and 'chat' in row['tags'] and 'claude.ai' not in row['content']
    assert next(n for n in db['notes'] if n['id']==note['id'])['title']=='Changed elsewhere'
    page.click('#back')
    page.wait_for_selector('#results button')
    page.click('#search')
    page.fill('#query','Changed elsewhere')
    page.wait_for_function("document.querySelector('#count').innerText==='1 result'")
    page.click('#back')
    page.click('#rich')
    page.keyboard.type('Robotics notes without a title')
    page.click('#back')
    page.click('#resume')
    assert 'Robotics notes' in page.inner_text('#rich')
    page.click('#save')
    page.wait_for_function("document.querySelector('#state').textContent==='Saved'")
    assert page.input_value('#title')=='Robotics notes without a title'
    page.evaluate('''chrome.scripting.executeScript=async()=>[{result:{
        title:'(556) Imitation learning - YouTube',url:'https://www.youtube.com/watch?v=sample',
        seconds:73,selection:'Reward shaping'
    }}]''')
    page.click('#quick')
    assert page.input_value('#headline')=='Imitation learning'
    page.check('#time')
    page.click('[data-place=today]')
    page.wait_for_selector('#rich')
    assert page.input_value('#title')=='Robotics notes without a title'
    stored=profile.request.get(origin+'/api/db').json()
    assert any('t=73s' in t['title'] and t.get('description')=='Reward shaping' for t in stored['tasks'])
    page.click('#back')
    page.wait_for_selector('#results button')
    for width in [300,360,460]:
        page.set_viewport_size({'width':width,'height':650})
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    page.click('#rich')
    page.fill('#rich','one\ntwo')
    page.locator('#rich .ub-grip').nth(1).drag_to(page.locator('#rich .ub-body').first,target_position={'x':2,'y':1})
    assert page.locator('#rich .ub-body').first.inner_text()=='two'
    page.keyboard.press('Control+z')
    assert page.locator('#rich .ub-body').first.inner_text()=='one'
    page.click('#format')
    page.click('#mode')
    page.focus('#raw')
    page.keyboard.press('Control+a')
    page.click('[data-cmd=insertUnorderedList]')
    assert page.input_value('#raw')=='- one\n- two',repr(page.input_value('#raw'))
    page.keyboard.press('Control+Shift+8')
    assert page.input_value('#raw')=='one\ntwo'
    page.eval_on_selector('#raw','el=>el.setSelectionRange(0,3)')
    page.keyboard.press('Control+b')
    assert page.input_value('#raw')=='**one**\ntwo'
    page.keyboard.press('Control+s')
    page.wait_for_function("document.querySelector('#state').textContent==='Saved'")
    assert page.evaluate("document.activeElement.id==='raw' && document.activeElement.selectionStart===2")
    # A nested heading travels with its parent. A code example containing
    # a literal heading must not break up a section.
    image=next(line for line in note['content'].split('!') if '/api/attachments/' in line)
    first=['## Experiment','### Setup','- [x] Done','!'+image,'```','# literal','```','']
    last=['## Result','**Success**']
    page.fill('#raw','\n'.join(first+last))
    page.click('#mode')
    section=page.locator('#rich')
    grips=section.get_by_role('button',name='Move section')
    assert grips.count()==3
    assert page.is_disabled('#undo')
    section.locator('h2').first.click()
    assert page.get_attribute('[data-cmd=formatBlock]','aria-pressed')=='true'
    grips.nth(2).drag_to(section.locator('h2').first)
    page.click('#undo')
    assert section.locator('h2').first.inner_text()=='Experiment'
    page.click('#redo')
    page.click('#mode')
    assert page.input_value('#raw')=='\n'.join(last+first),page.input_value('#raw')
    page.click('#mode')
    assert section.locator('img[data-path]').count()==1
    section.locator('h3').click()
    page.keyboard.press('Alt+ArrowUp')
    assert section.locator('h2').first.inner_text()=='Result'
    page.click('#mode')
    page.fill('#raw','[Paper](https://example.org)\n2. Notes')
    page.click('#mode')
    section.locator('a').click()
    page.click('#link')
    assert page.input_value('#url').startswith('https://example.org')
    page.fill('#url','https://example.net/test')
    page.press('#url','Enter')
    assert section.locator('a').inner_text()=='Paper'
    assert section.locator('a').get_attribute('href')=='https://example.net/test'
    page.click('#link')
    page.click('#removeLink')
    section.locator('.ub-body').last.click()
    page.click('[data-cmd=insertOrderedList]')
    page.click('#mode')
    assert page.input_value('#raw')=='Paper\nNotes'
    fixtures=root/'tests'/'fixtures'
    sample=(fixtures/'chat-equations.txt').read_text().strip()
    page.fill('#raw','')
    page.click('#mode')
    page.eval_on_selector('#rich',(fixtures/'chat-paste.js').read_text(),sample)
    page.click('#mode')
    assert 'x_{' in page.input_value('#raw') and '===' not in page.input_value('#raw')
    page.fill('#raw',sample)
    page.click('#mode')
    assert section.locator('math').count()==9
    page.click('#mode')
    assert page.input_value('#raw')==sample
    assert not errors,errors
    profile.close()

with tempfile.TemporaryDirectory() as folder:
    temp=Path(folder)
    for pat in ['*.js','*.html','*.css','ultranote*.png','ultranote.svg','manifest.json','quotes.json']:
        for file in root.glob(pat): shutil.copy(file,temp)
    for name in ['node_modules','fonts','chrome-extension-agent-capture']:
        (temp/name).symlink_to(root/name)
    shutil.copy(root/'data.template.json',temp/'data.json')
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0))
        port=sock.getsockname()[1]
    env=dict(PATH=os.environ['PATH'],HOST='127.0.0.1',PORT=str(port),APP_PASSWORD='fixture')
    server=subprocess.Popen(['node','server.js'],cwd=temp,env=env,stdout=subprocess.PIPE)
    try:
        assert server.stdout.readline()
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=shutil.which('chromium'))
            exercise(browser,'http://127.0.0.1:'+str(port))
            browser.close()
        print('Side panel passed')
    finally:
        server.terminate()
        server.wait()
