"""End-to-end checks against an isolated, password-protected local installation."""
import json
import zipfile
import os
import shutil
import socket
import subprocess
import tempfile
from pathlib import Path
from datetime import date
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]


def check_entry(page):
    # A slow database response must never show a partial, default-colored UI.
    base=page.url.split('?')[0].split('#')[0].rstrip('/')
    view=page.context.new_page()
    view.set_default_timeout(7000)
    view.route('https://**',lambda r:r.abort())
    view.set_viewport_size({'width':375,'height':812})
    response=view.goto(base+'/login')
    assert 'no-store' in response.headers['cache-control']
    assert view.is_visible('.scene svg')
    assert view.get_attribute('html','data-palette')=='black'
    assert view.evaluate("getComputedStyle(document.querySelector('.card')).backgroundImage.includes('gradient')")
    assert view.evaluate("document.documentElement.scrollWidth<=innerWidth")
    view.click('#reveal')
    assert view.get_attribute('#pw','type')=='text'
    view.click('#reveal')
    assert view.get_attribute('#pw','type')=='password'
    pending=[]
    view.route('**/api/db',lambda route:pending.append(route),times=1)
    response=view.goto(base+'/',wait_until='domcontentloaded')
    assert 'no-store' in response.headers['cache-control']
    view.wait_for_selector('#startup')
    assert view.is_hidden('body > header') and view.is_hidden('main')
    assert view.evaluate("""()=>getComputedStyle(document.getElementById('startup')).backgroundColor==='rgb(0, 0, 0)' &&
      getComputedStyle(document.querySelector('.start-mark')).backgroundImage.startsWith('url(')""")
    assert pending
    pending[0].continue_()
    view.wait_for_selector('.agenda')
    assert not view.locator('#startup').count()
    assert view.get_attribute('#content','aria-busy')=='false'
    view.close()


def check_presets(page):
    def saved_appearance():
        return page.evaluate("()=>({theme:db.settings.theme,appearance:db.settings.appearance||{}})")
    original=saved_appearance()
    def selected(name):
        assert page.locator('.preset[aria-checked=true]').count()==1
        assert page.get_attribute('[data-preset='+name+']','aria-checked')=='true'
        assert page.locator('#appearance [data-choice][aria-pressed=true]').count()==1

    page.click('#themeToggle')
    selected('custom')
    assert not page.locator('.appearance-custom[open]').count()
    for name,palette,style,size in [
        ('focus','gold','clear',20),('midnight','black','clear',18),
        ('precision','glacier','clear',16),('paper','ink','clear',18),('book','folio','book',20)
    ]:
        page.click('[data-preset='+name+']')
        selected(name)
        assert page.get_attribute('html','data-palette')==palette
        assert page.get_attribute('html','data-reading-style')==style
        assert page.locator('#dailyPreview').evaluate("el=>getComputedStyle(el).fontSize")==str(size)+'px'
        assert bool(page.locator('html[data-short-lines]').count())==(name=='focus')
        assert not page.is_checked('#showScenery')
    page.press('[data-preset=book]','ArrowRight')
    selected('custom')
    page.click('[data-cancel]')
    assert saved_appearance()==original

    # Custom and Deep Focus can both use Black gold with different settings.
    page.click('#themeToggle')
    page.click('[data-preset=custom]')
    page.click('[data-choice=gold]')
    page.click('[data-style-choice=book]')
    page.click('[data-resize="2"]')
    page.click('[data-accent=green]')
    page.click('[data-preset=focus]')
    assert page.get_attribute('html','data-accent-mode')=='auto'
    page.click('#followSystem')
    page.click('[data-preset=paper]')
    selected('paper')
    assert page.inner_text('[data-side=dark] small')=='· In use'
    assert 'Deep Focus' in page.inner_text('.appearance-actions span')
    assert 'Light preview' in page.inner_text('.sample-meta')
    with page.expect_response(lambda r: r.url.endswith('/api/db') and r.request.method=='POST'):
        page.click('#appearance [data-apply]')
    page.reload()
    page.wait_for_selector('html[data-palette=gold][data-reading-style=clear][data-short-lines]')
    page.wait_for_selector('.agenda')
    page.emulate_media(color_scheme='light')
    page.wait_for_selector('html[data-palette=ink]')
    page.emulate_media(color_scheme='dark')
    page.wait_for_selector('html[data-palette=gold]')
    page.set_viewport_size({'width':320,'height':640})
    page.click('#mobileAppearance')
    selected('focus')
    assert page.evaluate("""()=>[...document.querySelectorAll(
        '#appearance,.appearance-body,.preset-grid,.system-choices,.appearance-actions')]
        .every(el=>el.scrollWidth<=el.clientWidth)""")
    page.click('[data-preset=custom]')
    selected('custom')
    assert page.inner_text('.reading-adjust output')=='22 px'
    assert page.get_attribute('html','data-reading-style')=='book'
    assert page.get_attribute('html','data-accent-mode')=='green'
    assert page.is_checked('#showScenery')
    page.click('[data-preset=focus]')
    page.click('.appearance-custom summary')
    page.click('[data-resize="2"]')
    selected('custom')
    assert not page.is_checked('#showScenery')
    page.click('[data-side=light]')
    page.click('[data-preset=custom]')
    assert page.is_checked('#showScenery')
    page.click('[data-cancel]')
    assert page.locator('html[data-palette=gold][data-short-lines]').count()==1
    page.set_viewport_size({'width':1360,'height':900})
    assert page.evaluate("async settings=>{Object.assign(db.settings,settings);applyTheme();return await persistDB()}",original)
    page.reload()
    page.wait_for_selector('html[data-palette=dark]')
    page.wait_for_selector('.agenda')


def check_appearance(page):
    page.emulate_media(color_scheme='dark')
    check_presets(page)
    palette = lambda: page.get_attribute('html', 'data-palette')
    page.click('#themeToggle')
    page.click('.appearance-custom summary')
    for choice in ['gold','rose','ink','folio','dark', 'black', 'glacier', 'ember', 'canopy', 'tide', 'dusk', 'graphite', 'light', 'sage', 'dune', 'iris']:
        page.click('[data-choice='+choice+']')
        assert palette() == choice
        assert page.evaluate("db.settings.theme") == 'dark'
        assert page.evaluate("""() => {
          const lum = color => {
            const [r,g,b] = color.match(/../g).map(x => parseInt(x,16)/255)
              .map(x => x<=0.04045 ? x/12.92 : ((x+0.055)/1.055)**2.4);
            return .2126*r+.7152*g+.0722*b;
          };
          const value = name => lum(document.documentElement.style.getPropertyValue('--'+name).slice(1));
          const ratio = (a,b) => (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
          const minimum=document.documentElement.hasAttribute('data-contrast') ? 7 : 4.5;
          return ['fg','muted','acc'].every(key => ['card','bg','header-bg'].every(bg =>
            ratio(value(key),value(bg))>=minimum)) && ratio(value('action'),1)>=4.5;
        }"""), choice
    for choice in ['gold','rose','ink','folio']:
        page.click('[data-choice='+choice+']')
        assert page.locator('html[data-contrast]').count()==1
        assert page.get_attribute('html','data-reading-style')==('book' if choice=='folio' else 'clear')
        assert page.evaluate('''()=> {
          const style=s=>getComputedStyle(document.querySelector(s));
          return style('.type-sample strong').fontFamily===style('#dailyPreview').fontFamily &&
            style('.type-sample p').fontSize===style('#dailyPreview').fontSize;
        }''')
    page.click('[data-style-choice=standard]')
    page.keyboard.press('Escape')
    assert palette() == 'dark'
    assert page.get_attribute('html','data-reading-style')=='standard'
    assert not page.locator('html[data-contrast]').count()
    page.click('#themeToggle')
    page.click('.appearance-custom summary')
    page.click('[data-choice=gold]')
    page.click('[data-style-choice=book]')
    page.click('[data-resize="2"]')
    page.click('#shortLines')
    page.click('#followSystem')
    page.click('[data-choice=folio]')
    with page.expect_response(lambda r: r.url.endswith('/api/db') and r.request.method=='POST'):
        page.click('[data-apply]')
    page.reload()
    page.wait_for_selector('html[data-palette=gold][data-reading-style=book][data-short-lines]')
    assert page.locator('#dailyPreview').evaluate("el=>getComputedStyle(el).fontSize")=='22px'
    assert page.locator('#dailyContent').evaluate("el=>getComputedStyle(el).fontSize")!='22px'
    page.emulate_media(color_scheme='light')
    page.wait_for_selector('html[data-palette=folio][data-reading-style=book]')
    page.set_viewport_size({'width':320,'height':640})
    page.click('#mobileAppearance')
    page.click('.appearance-custom summary')
    page.click('[data-style-choice=clear]')
    assert not page.is_checked('#shortLines')
    assert page.inner_text('.reading-adjust output')=='18 px'
    for _ in range(11):
        page.click('[data-resize="2"]')
    assert page.is_disabled('[data-resize="2"]')
    assert page.locator('.type-sample p').evaluate("el=>getComputedStyle(el).fontSize")=='40px'
    assert page.evaluate('''()=>[...document.querySelectorAll('#appearance,.appearance-body,.contrast-grid,.type-sample')]
        .every(el=>el.scrollWidth<=el.clientWidth)''')
    page.emulate_media(color_scheme='dark')
    page.wait_for_selector('html[data-palette=gold][data-reading-style=book]')
    page.click('#followSystem')
    page.click('[data-choice=folio]')
    assert page.get_attribute('html','data-reading-style')=='clear'
    page.click('[data-cancel]')
    assert palette()=='gold'
    page.set_viewport_size({'width':1360,'height':900})
    page.click('#themeToggle')
    page.click('.appearance-custom summary')
    page.click('#followSystem')
    page.click('[data-choice=black]')
    with page.expect_response(lambda r: r.url.endswith('/api/db') and r.request.method=='POST'):
        page.click('[data-apply]')
    page.reload()
    page.wait_for_selector('html[data-palette=black]')
    page.wait_for_selector('.agenda')
    assert page.get_attribute('meta[name=theme-color]', 'content') == '#000000'
    assert page.evaluate('''() => ['body','body > header','main > aside','#content .card','#dailyPreview','#q'].every(selector=>{
      const style=getComputedStyle(document.querySelector(selector));
      return style.backgroundColor==='rgb(0, 0, 0)' && style.backgroundImage==='none';
    })''')
    page.focus('#q')
    assert page.evaluate('''() => {
      const focus=getComputedStyle(document.querySelector('#q'));
      const primary=getComputedStyle(document.querySelector('#newNoteBtn'));
      return focus.outlineWidth==='2px' && focus.outlineColor==='rgb(255, 255, 255)' &&
        primary.color==='rgb(0, 0, 0)' && primary.backgroundColor==='rgb(245, 245, 245)';
    }''')
    # Reproduce the fixed purple accents on an already populated Today view.
    # These unsaved in-memory records go away on reload.
    page.evaluate("""()=>{
      const daily=db.notes.find(n=>n.type==='daily');
      db.projects.push({id:'theme-project',name:'Test colors'});
      currentProjectId='theme-project';
      db.tasks.push({id:'theme-task',noteId:daily.id,title:'Check palette',priority:'medium',status:'TODO'});
      db.monthly.push({id:'theme-habit',title:'Read a paper',month:todayKey().slice(0,7)});
      render();drawProjectsSidebar();
    }""")
    page.click('#themeToggle')
    page.click('.appearance-custom summary')
    art=set()
    for choice in ['glacier','ember','canopy','black','tide','sage']:
        page.click('[data-choice='+choice+']')
        page.wait_for_function("""() => {
          const css=s=>getComputedStyle(document.querySelector(s));
          const acc=css('#nav button.active').color;
          return css('.projBtn.active').color===acc &&
            css('#taskList [data-id="theme-task"] + span').borderLeftColor===acc &&
            css('#taskList [data-rec-id="theme-habit"] + span').borderLeftColor===acc &&
            css('#dailyDateNav').accentColor===css('input[type=checkbox]').accentColor &&
            css('#resetApp').color===acc;
        }""")
        if choice in ['glacier','ember','canopy','black']:
            assert page.evaluate("""()=>document.documentElement.hasAttribute('data-black') &&
              ['body','header','#content .card','#dailyPreview'].every(s=>getComputedStyle(document.querySelector(s)).backgroundColor==='rgb(0, 0, 0)')""")
            scene=page.inner_html('.daily-heading .landscape')
            assert scene==page.inner_html('[data-choice='+choice+'] .landscape')
            art.add(scene)
    assert len(art)==4
    page.click('[data-cancel]')
    page.reload()
    page.wait_for_selector('html[data-palette=black]')
    assert page.locator('[data-id=theme-task]').count()==0
    # Standalone pages inherit colors on this device without an API request.
    standalone=page.context.new_page()
    for path in ['login','offline.html','?dest=ask#capture=Theme%20sample']:
        standalone.goto(page.url.split('?')[0].split('#')[0].rstrip('/')+'/'+path)
        assert standalone.evaluate("""()=>document.documentElement.hasAttribute('data-black') &&
          getComputedStyle(document.body).backgroundColor==='rgb(0, 0, 0)'"""),path
    standalone.close()
    check_entry(page)
    page.click('#themeToggle')
    page.click('.appearance-custom summary')
    page.click('[data-choice=tide]')
    page.click('#followSystem')
    page.click('[data-choice=sage]')
    page.click('[data-side=dark]')
    page.click('[data-accent=violet]')
    page.click('#showScenery')
    with page.expect_response(lambda r: r.url.endswith('/api/db') and r.request.method=='POST'):
        page.click('[data-apply]')
    page.reload()
    page.wait_for_selector('html[data-palette=tide]')
    assert not page.is_visible('.daily-heading .landscape')
    assert page.evaluate("db.settings.appearance.accent") == 'violet'
    page.emulate_media(color_scheme='light')
    page.wait_for_selector('html[data-palette=sage]')
    assert page.evaluate("document.documentElement.style.getPropertyValue('--acc')") == '#21624f'
    page.set_viewport_size({'width': 360,'height': 720})
    page.click('#mobileAppearance')
    page.click('.appearance-custom summary')
    assert page.evaluate("""() => {
      const box=document.querySelector('#appearance');
      return box.scrollWidth<=box.clientWidth && box.getBoundingClientRect().bottom<=innerHeight;
    }""")
    page.click('#followSystem')
    page.click('[data-choice=black]')
    assert palette() == 'black'
    assert page.evaluate("document.documentElement.style.getPropertyValue('--acc')") == '#ffffff'
    page.click('[data-choice=tide]')
    assert page.evaluate("document.documentElement.style.getPropertyValue('--acc')") == '#cab4ff'
    page.click('[data-choice=canopy]')
    assert page.evaluate("document.documentElement.style.getPropertyValue('--acc')") == '#7aeab2'
    assert page.locator('.theme-grid').evaluate('el=>el.scrollWidth<=el.clientWidth')
    page.click('[data-cancel]')
    assert palette() == 'sage'
    page.click('#mobileAppearance')
    page.click('.appearance-custom summary')
    page.click('#followSystem')
    page.click('[data-choice=dark]')
    page.click('[data-accent=auto]')
    page.click('#showScenery')
    page.click('[data-apply]')
    page.set_viewport_size({'width': 1360,'height': 900})
    assert palette() == 'dark'
    assert page.is_visible('.daily-heading .landscape')


def check_links(page, go):
    address = 'https://example.org/articles/a-better-way?utm_source=reading&item=2#intro'
    page.context.grant_permissions(['clipboard-read','clipboard-write'])
    go('today')
    page.fill('#taskTitle', address)
    page.press('#taskTitle', 'Enter')
    chip = page.locator('#taskList .web-ref')
    assert chip.locator('a').get_attribute('href') == address
    assert 'A better way' in chip.inner_text() and 'utm_source' not in chip.inner_text()
    chip.locator('.copy-ref').click()
    page.wait_for_function("async url => (await navigator.clipboard.readText()) === url", arg=address)
    assert not page.is_checked('#taskList [data-id]')
    page.context.route('https://example.org/**',lambda route:route.fulfill(body='Example'))
    with page.expect_popup() as opened:
        chip.locator('a').click()
    opened.value.close()
    assert not page.is_checked('#taskList [data-id]')
    page.click('#taskList [data-edit]')
    assert page.input_value('#taskEditTitle') == address
    page.click('#taskLinkPreview .btn')
    page.fill('#modalInput','Read later')
    page.click('#modalOk')
    page.click('#taskSave')
    assert 'Read later' in chip.inner_text()
    assert chip.locator('a').get_attribute('href') == address
    chip.locator('.save-ref').click()
    chip.locator('.save-ref').click()
    assert not page.is_checked('#taskList [data-id]')
    go('links')
    assert page.locator('#linksList .reading-item').count()==1
    assert 'Read later' in page.inner_text('#linksList')
    # Modern API path for browsers without the synchronous copy command.
    page.evaluate("navigator.clipboard.writeText('')")
    page.evaluate("() => {document.execCommand=()=>false}")
    page.click('#linksList .copy-ref')
    page.wait_for_function("async url => (await navigator.clipboard.readText()) === url", arg=address)
    page.evaluate("delete document.execCommand")
    assert not page.locator('#manualLinkCopy').count()
    page.fill('#linkTitle','My reading list')
    page.fill('#linkUrl','https://example.org/new?utm_source=paper')
    page.click('#addLink')
    assert 'My reading list' in page.inner_text('#linksList')
    assert 'utm_source' not in page.inner_text('#linksList')
    page.fill('#linkUrl','arXiv:2301.00001')
    page.press('#linkUrl','Enter')
    page.wait_for_selector('.reading-author')
    page.fill('#linkUrl','https://arxiv.org/pdf/2301.00001.pdf')
    page.press('#linkUrl','Enter')
    page.click('[data-shelf=PAPERS]')
    assert page.locator('.reading-item').count()==1
    assert page.get_attribute('.reading-item a.btn','href')=='https://arxiv.org/pdf/2301.00001'
    page.click('[data-why]')
    page.fill('#modalInput','Check section 3')
    page.click('#modalOk')
    page.click('[data-next=READING]')
    page.click('[data-shelf=READING]')
    page.wait_for_selector('.reading-item .reading-author')
    page.fill('#linkUrl','')
    page.fill('#linksFilter','section 3')
    assert 'Check section 3' in page.inner_text('#linksList')
    page.set_viewport_size({'width':320,'height':720})
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    assert not page.is_visible('[data-why]')
    page.click('[data-fold=item]')
    assert 'Local AI summary' in page.inner_text('.reading-abstract')
    assert 'A. Chen' in page.inner_text('.reading-author')
    assert 'Tracking river' in page.inner_text('.reading-title')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.click('[data-topic=hydrology]')
    assert 'Check section 3' in page.inner_text('#linksList')
    assert page.is_visible('[data-tag=hydrology]')
    page.click('[data-fold=capture]')
    assert page.is_visible('#linkTags')
    page.click('[data-fold=capture]')
    page.set_viewport_size({'width':375,'height':812})
    page.fill('#linksFilter','')
    page.evaluate('scrollTo(0,0)')
    if os.getenv('ULTRA_SHOTS'):
        page.locator('#linksFilter').blur()
        page.wait_for_timeout(3200)
        page.screenshot(path='/tmp/reading-mobile.png')
    page.set_viewport_size({'width':1360,'height':900})
    page.fill('#linksFilter','')
    page.click('[data-shelf=ALL]')
    if os.getenv('ULTRA_SHOTS'):
        page.wait_for_timeout(600)
        page.locator('.reading-library').evaluate('el=>el.scrollIntoView()')
        page.screenshot(path='/tmp/reading-desktop.png')
    page.click('[data-next=READ]')
    page.click('[data-shelf=READ]')
    assert 'Read again' in page.inner_text('#linksList')
    page.evaluate("""url=>{
        const inbox=db.notes.find(n=>n.title==='📥 Inbox');
        updateNote(inbox.id,{content:'## Captures\\n- [ ] [2026-12-14 09:12] '+url+'\\n'});
    }""", address)
    go('research')
    assert page.get_attribute('.research-inbox-list a','href') == address
    page.click('[data-action=triage]')
    page.click('.triage-preview .btn')
    assert page.inner_text('[data-line-idx]') == address
    page.fill('[data-line-idx]', 'Revisit '+address)
    page.press('[data-line-idx]', 'Enter')
    assert page.get_attribute('.triage-preview a','href') == address
    assert page.evaluate("url=>db.notes.find(n=>n.title==='📥 Inbox').content.includes('Revisit '+url)", address)
    page.set_viewport_size({'width':375,'height':812})
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.set_viewport_size({'width':1360,'height':900})


def check_phone(context,url):
    from urllib.parse import quote
    phone=context.new_page()
    phone.set_viewport_size({'width':375,'height':812})
    phone.set_default_timeout(6000)
    phone.on('pageerror',lambda e: print(e))
    def share(text, query=False):
        phone.goto(url+'/?dest=ask'+('&' if query else '#')+'capture='+quote(text,safe=''))
        phone.wait_for_selector('.phone-capture[open]')
        assert phone.input_value('.phone-capture textarea')==text
        assert 'capture=' not in phone.url
        assert phone.evaluate("document.querySelector('.phone-capture').scrollWidth<=innerWidth")
    def choose(dest):
        phone.click('[data-place='+dest+']')
        if dest=='note':
            phone.click('#saveStudy')
        phone.wait_for_selector('.phone-capture',state='detached')
    def db():
        return context.request.get(url+'/api/db').json()
    address='https://example.org/open?ref=phone&v=3#study'
    phone.goto(url)
    phone.click('#dailyFold')
    assert phone.is_visible('#dailyPreview')
    phone.click('#dailyFold')
    assert not phone.is_visible('#dailyPreview')
    phone.click('#taskSettings')
    assert phone.is_visible('#taskDueDate')
    phone.click('#taskSettings')
    assert not phone.is_visible('#taskDueDate')
    phone.click('#mobileBar [data-nav=links]')
    assert phone.is_visible('#addLink')
    # Capture must stay usable without the workspace bundle, CDN or database API.
    requests=[]
    phone.on('request',lambda r: requests.append(r))
    phone.route('**/api/db*',lambda r:r.abort())
    phone.route('https://**',lambda r:r.abort())
    share('Reading methods\n'+address)
    if os.getenv('ULTRA_SHOTS'):
        phone.wait_for_timeout(400)
        phone.screenshot(path='/tmp/phone-share.png')
    choose('reading')
    assert 'Saved' in phone.inner_text('#research-toast')
    assert all(r.url.startswith(url+'/') and '/api/db' not in r.url for r in requests)
    posts=[r for r in requests if r.method=='POST']
    assert len(posts)==1 and posts[0].url.endswith('/api/capture')
    assert not any('source-notes' in r.url or 'study-notes' in r.url for r in requests)
    assert len(posts[0].post_data_buffer)<500
    assert context.request.post(url+'/api/capture',data=posts[0].post_data_json).status==403
    share(address,True)
    choose('reading')
    assert 'Already in' in phone.inner_text('#research-toast')
    saved=[l for l in db()['links'] if l['url']==address]
    assert len(saved)==1 and saved[0]['title']=='Reading methods'
    share(address)
    choose('today')
    data=db()
    task=next(t for t in data['tasks'] if t['title']==address)
    assert any(n['id']==task['noteId'] and n['type']=='daily' for n in data['notes'])
    share('A long excerpt\nSecond paragraph')
    assert phone.is_disabled('[data-place=reading]')
    choose('note')
    assert any(n['content']=='A long excerpt\nSecond paragraph' and 'study' in n['tags'] for n in db()['notes'])
    phone.goto(url+'/?dest=study#capture='+quote('Clip 2 & +#',safe=''))
    phone.wait_for_selector('#saveStudy:enabled')
    assert phone.input_value('textarea')=='Clip 2 & +#'
    assert phone.is_visible('#latest')
    if os.getenv('COPY_SHOTS'):
        phone.locator('.phone-capture').screenshot(path='/tmp/study-picker.png')
    phone.click('#saveStudy')
    phone.wait_for_selector('#research-toast')
    assert any(n['content'].startswith('A long excerpt') and n['content'].endswith('Clip 2 & +#') for n in db()['notes'])
    share('A separate study')
    phone.click('[data-place=note]')
    phone.select_option('#target','@new')
    phone.fill('#studyTitle','A title I chose')
    phone.click('#saveStudy')
    phone.wait_for_selector('#research-toast')
    assert any(n['title']=='A title I chose' and n['content']=='A separate study' for n in db()['notes'])
    share('Choose a recent note')
    phone.click('[data-place=note]')
    phone.wait_for_selector('#saveStudy:enabled')
    assert 'A title I chose' in phone.locator('#target option:checked').inner_text()
    assert phone.locator('#target optgroup option').count()>=1
    phone.click('#back')
    assert phone.input_value('textarea')=='Choose a recent note'
    phone.click('[data-cancel]')
    share('Phone research $&')
    choose('research')
    assert any('Phone research $&' in n['content'] and n['title']=='📥 Inbox' for n in db()['notes'])
    share('Cancel this capture')
    phone.click('[data-cancel]')
    assert 'Cancel this capture' not in json.dumps(db())
    # Legacy double slash and unescaped URLs with nested query strings.
    raw='https://huggingface.co/thinkingmachines/Inkling-2-Mini-Base?a=b+c&doc=%2F#part'
    phone.goto(url+'//?dest=ask#capture='+raw)
    assert phone.input_value('.phone-capture textarea')==raw
    assert phone.url==url+'/'
    phone.fill('.phone-capture textarea',raw+'-updated')
    choose('reading')
    assert any(l['url']==raw+'-updated' for l in db()['links'])
    share('Retry this task')
    phone.route('**/api/capture',lambda r:r.fulfill(status=503) if r.request.method=='POST' else r.continue_())
    phone.click('[data-place=today]')
    phone.wait_for_selector('.phone-capture [role=status] button')
    phone.unroute('**/api/capture')
    phone.click('.phone-capture [role=status] button')
    phone.wait_for_selector('.phone-capture',state='detached')
    assert sum(t['title']=='Retry this task' for t in db()['tasks'])==1
    # Lose a response *after* commit. Retry must reuse the same request id.
    share('Saved without reply')
    def lose_reply(route):
        assert route.fetch().ok
        route.abort()
    phone.route('**/api/capture',lose_reply)
    phone.click('[data-place=research]')
    phone.wait_for_selector('.phone-capture [role=status] button')
    phone.unroute('**/api/capture')
    phone.click('.phone-capture [role=status] button')
    phone.wait_for_selector('.phone-capture',state='detached')
    assert sum(n.get('content','').count('Saved without reply') for n in db()['notes'])==1
    for suffix,text in [('&dest=today','Direct task'),('','Direct inbox')]:
        direct=context.new_page()
        direct.add_init_script('window.close=()=>{}')
        direct.goto(url+'/?capture='+quote(text)+suffix)
        direct.wait_for_selector('#research-toast',timeout=6000)
        assert not direct.locator('.phone-capture').count()
        direct.close()
    assert any(t['title']=='Direct task' for t in db()['tasks'])
    assert any('Direct inbox' in n['content'] and n['title']=='📥 Inbox' for n in db()['notes'])
    phone.close()
    print('Phone capture passed')


def check_signed_out_capture(browser,url):
    context=browser.new_context(viewport={'width':360,'height':760})
    phone=context.new_page()
    phone.set_default_timeout(5500)
    assert context.request.post(url+'/api/capture',data={},headers={'X-Requested-With':'XMLHttpRequest'}).status==401
    assert context.request.get(url+'/api/study-notes').status==401
    phone.goto(url+'/?dest=ask#capture=https%3A%2F%2Fexample.org%2Fsign-in%3Fa%3Db%2Bc%26q%3D1')
    assert phone.evaluate('''()=>getComputedStyle(document.body).backgroundColor==='rgb(8, 23, 40)' &&
      document.activeElement.id!=='pw' && document.querySelector('button[type=submit]').getBoundingClientRect().bottom<innerHeight''')
    if os.getenv('ULTRA_SHOTS'):
        phone.screenshot(path='/tmp/compact-login.png')
    phone.fill('[name=password]','temporary-fixture')
    phone.press('[name=password]','Enter')
    phone.wait_for_selector('.phone-capture[open]')
    assert phone.input_value('textarea')=='https://example.org/sign-in?a=b+c&q=1'
    assert phone.url==url+'/'
    phone.click('[data-cancel]')
    context.close()
    context=browser.new_context(viewport={'width':320,'height':640})
    phone=context.new_page()
    phone.goto(url+'/?dest=study#capture=New%20quote%20%26%20comment')
    phone.fill('[name=password]','temporary-fixture')
    phone.press('[name=password]','Enter')
    phone.wait_for_selector('#saveStudy:enabled',timeout=6000)
    assert phone.input_value('textarea')=='New quote & comment'
    assert phone.url==url+'/'
    assert phone.locator('#studyPicker').evaluate('el=>el.scrollWidth<=el.clientWidth')
    context.close()


def check_deadlines(page,go):
    go('today')
    page.evaluate("""()=>{
        const shift=n=>{const d=new Date();d.setDate(d.getDate()+n);return d.toLocaleDateString('sv-SE')};
        const daily=createDailyNoteFor(todayKey());
        db.projects.push({id:'river',name:'Field research',updatedAt:nowISO()});
        const tasks=[
          ['Outline the next study',-2,{priority:'high',noteId:daily.id}],
          ['Review the fieldwork budget',-8,{projectId:'river',subtasks:[{status:'DONE'},{status:'TODO'}]}],
          ['[Mapping coastal rivers](https://example.org/article)',-4,{noteId:'orbit'}],
          ['Send the slides',-1,{}],['Email workshop dates',0,{repeat:'weekly'}],
          ['Backlog item',-3,{status:'BACKLOG'}],['Deleted',-2,{deletedAt:nowISO()}]
        ];
        for(const [title,n,opts] of tasks) db.tasks.push({id:'due'+n,title,due:shift(n),status:'TODO',updatedAt:nowISO(),...opts});
        window.fixtureDue=shift(-8);
        render();
    }""")
    if page.get_attribute('[data-focus=late]','aria-expanded')!='true':
        page.click('[data-focus=late]')
    assert page.inner_text('[data-focus=late] strong')=='4'
    assert page.locator('.deadline').count()==3
    assert '8 days late' in page.locator('.deadline').first.inner_text()
    assert 'Field research' in page.locator('.deadline').first.inner_text()
    assert page.get_attribute('.deadline .web-ref a','href')=='https://example.org/article'
    if os.getenv('ULTRA_SHOTS'):
        page.wait_for_timeout(500)
        page.locator('#dueBanner').screenshot(path='/tmp/deadlines.png')
    page.set_viewport_size({'width':375,'height':812})
    page.wait_for_timeout(400)
    if os.getenv('ULTRA_SHOTS'):
        page.evaluate('window.scrollTo(0,0)')
        page.wait_for_timeout(500)
        page.screenshot(path='/tmp/deadlines-mobile.png')
    page.click('[data-more]')
    assert page.locator('.deadline').count()==4
    page.click('[data-less]')
    page.click('[data-sort]')
    assert 'Outline' in page.locator('.deadline').first.inner_text()
    page.click('[data-deadline="due-8"] [data-schedule]')
    page.set_viewport_size({'width':320,'height':760})
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.locator('.deadline-presets button').first.click()
    assert page.inner_text('[data-focus=late] strong')=='3'
    assert page.inner_text('[data-focus=today] strong')=='2'
    page.click('#dueBanner [data-undo]')
    assert page.evaluate("db.tasks.find(t=>t.id==='due-8').due===fixtureDue")
    page.click('[data-deadline="due-8"] [data-schedule]')
    page.fill('.deadline-editor input','2032-06-10')
    page.evaluate('save()')
    page.click('.deadline-editor form button')
    assert page.evaluate("db.tasks.find(t=>t.id==='due-8').due==='2032-06-10'")
    page.click('[data-due-done="due-2"]')
    assert page.is_checked('#taskList [data-id="due-2"]')
    page.click('#dueBanner [data-undo]')
    assert not page.is_checked('#taskList [data-id="due-2"]')
    page.click('[data-focus=today]')
    assert 'Email workshop' in page.inner_text('#deadlineList')
    page.click('[data-due-done="due0"]')
    follow=page.evaluate("db.tasks.find(t=>t.id==='due0').nextTaskId")
    assert follow
    page.click('[data-undo]')
    assert page.evaluate("id=>!!db.tasks.find(t=>t.id===id).deletedAt",follow)
    assert page.evaluate("!db.tasks.find(t=>t.id==='due0').nextTaskId")
    page.click('[data-collapse]')
    assert not page.is_visible('#deadlineList')
    page.click('[data-focus=late]')
    page.click('[data-timeline]')
    assert page.get_attribute('[data-time=late]','aria-pressed')=='true'
    assert 'Email workshop' not in page.inner_text('.studio')
    page.set_viewport_size({'width':1360,'height':900})
    go('today')
    page.click('[data-due-open="due-4"]')
    page.wait_for_function("window._openNoteId==='orbit'")


def check_radar(page,go):
    if page.is_visible('.triage-back'):
        page.click('.triage-back')
    page.evaluate("createLink({title:'Field work',url:'https://www.linkedin.com/posts/example'})")
    go('research')
    page.click('.radar-social summary')
    assert page.is_visible('.radar-social a')
    page.click('.radar-social summary')
    page.wait_for_selector('#researchRadar [data-r=add]')
    page.click('#researchRadar [data-tab=watch]')
    page.select_option('#researchRadar [data-interval]','0')
    page.wait_for_function("document.querySelector('#researchRadar [data-interval]').value==='0'")
    def follow(kind,name,extra=None):
        page.click('#researchRadar [data-r=add]')
        form=page.locator('.radar-dialog')
        form.locator('[name=kind]').select_option(kind)
        form.locator('[name=name]').fill(name)
        if extra:
            extra(form)
        form.locator('[type=submit]').click()
        page.wait_for_selector('.radar-dialog',state='detached')
    def social(form):
        form.locator('[name=linkedin]').fill('https://www.linkedin.com/in/example')
        form.locator('[name=x]').fill('example')
        assert form.locator('[value=x]').is_disabled()
        form.locator('[value=arxiv]').uncheck()
    follow('person','Ada Example',social)
    assert page.is_visible('#researchRadar a[href="https://x.com/example"]')
    assert page.is_visible('#researchRadar a[href="https://www.linkedin.com/in/example"]')
    follow('lab','River Lab')
    follow('topic','Remote sensing',lambda form:form.locator('[value=github]').check())
    page.reload()
    page.wait_for_selector('#nav [data-route=research]')
    go('research')
    page.wait_for_selector('[data-r=scan]')
    assert 'Manual only' in page.inner_text('.radar-head')
    page.click('[data-r=scan]')
    page.wait_for_selector('[data-item]')
    assert page.locator('[data-item]').count()==3
    if os.getenv('ULTRA_SHOTS'):
        page.wait_for_timeout(400)
        page.locator('#researchRadar').screenshot(path='/tmp/radar.png')
    page.set_viewport_size({'width':320,'height':790})
    page.wait_for_timeout(350)
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    page.click('[data-r=add]')
    assert page.evaluate("document.querySelector('.radar-dialog').scrollWidth<=document.querySelector('.radar-dialog').clientWidth")
    page.click('.radar-dialog [data-close]')
    page.set_viewport_size({'width':375,'height':812})
    if os.getenv('ULTRA_SHOTS'):
        page.wait_for_timeout(400)
        page.evaluate('window.scrollTo(0,0)')
        page.screenshot(path='/tmp/radar-phone.png')
    page.select_option('[data-filter=source]','arxiv')
    assert page.locator('[data-item]').count()==1
    page.click('[data-r=task]')
    page.wait_for_function("db.tasks.some(t=>t.tags?.includes('radar'))")
    page.click('[data-r=read]')
    page.wait_for_function("db.links.some(l=>l.tags?.includes('radar'))")
    page.click('[data-tab=saved]')
    page.wait_for_selector('[data-r=dismiss]')
    page.click('[data-r=dismiss]')
    page.wait_for_selector('[data-item]',state='detached')
    page.click('[data-tab=hidden]')
    page.click('[data-r=dismiss]')
    page.wait_for_selector('[data-item]',state='detached')
    page.click('.daily-brief summary')
    page.select_option('[data-brief-hour]','-1')
    page.wait_for_function("async()=> (await (await fetch('/api/radar')).json()).briefHour===-1")
    page.click('[data-r=brief]')
    page.wait_for_selector('[data-pick]')
    page.wait_for_selector('[data-r=brief]:enabled')
    page.wait_for_function("document.querySelector('.daily-brief summary').innerText.includes('picks today')")
    assert 'River Lab' in page.inner_text('.brief-body')
    assert 'Remote sensing' in page.inner_text('.brief-body')
    assert 'Compare picks 1 and 2' in page.inner_text('.brief-body')
    assert page.locator('[data-pick] h3 a').first.get_attribute('href').startswith('https://arxiv.org/')
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    page.set_viewport_size({'width':320,'height':790})
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    if os.getenv('ULTRA_SHOTS'):
        page.set_viewport_size({'width':375,'height':1500})
        page.wait_for_timeout(1500)
        page.locator('.daily-brief').screenshot(path='/tmp/daily-phone.png')
    page.set_viewport_size({'width':1360,'height':900})
    if os.getenv('ULTRA_SHOTS'):
        page.wait_for_timeout(500)
        page.locator('.daily-brief').screenshot(path='/tmp/daily-desktop.png')
    page.click('[data-r=brief-read]')
    page.wait_for_function("db.links.some(l=>l.url==='https://doi.org/10.1000/sample')")
    page.locator('[data-r=brief-task]').last.click()
    page.wait_for_function("db.tasks.some(t=>t.title.includes('https://doi.org/10.1000/sample'))")
    go('today')
    page.click('#todayBrief')
    page.wait_for_selector('.daily-brief[open] [data-pick]')
    page.reload()
    page.wait_for_selector('#nav [data-route=research]')
    go('research')
    page.click('.daily-brief summary')
    page.wait_for_selector('.daily-brief[open] [data-pick]')
    assert page.input_value('[data-brief-hour]')=='-1'
    page.click('[data-tab=watch]')
    lab=page.locator('[data-watch]').filter(has_text='River Lab')
    lab.locator('[data-r=pause]').click()
    page.wait_for_selector('[data-watch] button:text("Resume")')
    lab.locator('[data-r=edit]').click()
    page.fill('.radar-dialog [name=name]','Coastal Lab')
    page.click('.radar-dialog [type=submit]')
    page.wait_for_selector('[data-watch]:has-text("Coastal Lab")')
    page.set_viewport_size({'width':1360,'height':900})


def check_lab(page,go):
    import io
    from reportlab.pdfgen import canvas
    pdf=io.BytesIO()
    c=canvas.Canvas(pdf)
    for line in ['We mapped wetlands using satellite imagery.', 'We evaluated 40 river basins.']:
        c.drawString(40,700,line)
        c.showPage()
    c.save()
    go('library')
    page.click('[id=clearPicked]')
    page.set_input_files('#importPaper',{'name':'Coastal wetland mapping.pdf','mimeType':'application/pdf','buffer':pdf.getvalue()})
    page.fill('dialog[open] [name=author]','A. Chen')
    page.click('dialog[open] form button')
    page.check('[aria-label="Select Coastal wetland mapping"]')
    page.check('[aria-label="Select Orbit"]')
    page.click('#comparePapers')
    page.click('[data-a=clear]')
    assert page.locator('[data-pick]').count()==2
    page.click('[data-record] button:has-text("Read PDF")')
    d=page.locator('dialog.lab[open]')
    def field(name):
        return d.locator('[name='+name+']')
    def save():
        d.locator('footer button').click()
        d.wait_for(state='detached')
    d.locator('[data-text]').click()
    d.locator('[data-search]').fill('basins')
    assert '40 river' in d.locator('[data-body]').input_value()
    d.locator('[data-ai]').click()
    page.wait_for_selector('text=Review the draft against the quotes')
    assert 'p. 2' in field('evidence').input_value()
    assert 'p. 1' in field('method').input_value()
    field('metrics').fill('Intersection over union')
    field('findings').fill('Seasonal variation affects mapped area.')
    field('stage').select_option('Verified')
    save()
    page.click('[data-record] button:has-text("Orbit")')
    field('title').fill('Orbit · floodplain survey')
    field('method').fill('Field surveys')
    field('dataset').fill('12 floodplains')
    field('metrics').fill('Boundary distance')
    field('findings').fill('Boundary estimates vary across seasons.')
    save()
    for i in range(2):
        page.locator('[data-pick]').nth(i).check()
    assert page.locator('.lab-matrix th').count()>=8
    if os.getenv('ULTRA_SHOTS'):
        page.evaluate('window.scrollTo(0,0);content.scrollTop=0')
        page.wait_for_timeout(350)
        page.screenshot(path='/tmp/lab-matrix.png')
    with page.expect_download() as exported:
        page.click('[data-a=export]')
    assert 'Boundary distance' in Path(exported.value.path()).read_text()
    page.click('[data-a=gap]')
    assert 'Check differences' in field('rationale').input_value()
    d.locator('[data-close]').click()
    page.click('[data-a=compare]')
    assert 'seasonal' in field('title').input_value()
    assert d.locator('[name=refs]:checked').count()==2
    save()
    page.click('[data-a=promote]')
    field('title').fill('Does timing affect the mapped shoreline?')
    field('hypothesis').fill('Timing drives boundary error')
    field('prediction').fill('Larger error during flooding')
    save()
    page.click('[data-a=promote]')
    assert field('hypothesis').input_value()=='Timing drives boundary error'
    field('title').fill('Compare seasonal boundaries')
    field('stage').select_option('Running')
    field('entry').fill('Pilot completed')
    field('results').fill('Two matched sites')
    save()
    page.click('[data-a=promote]')
    assert field('outline').input_value()=='Two matched sites'
    field('title').fill('Seasonal mapping')
    field('stage').select_option('Drafting')
    save()
    page.click('[data-a=draft]')
    page.wait_for_function("db.notes.some(n=>n.labPublicationId&&n.id===window._openNoteId&&n.content.includes('Two matched sites'))")
    assert page.evaluate('async()=>await persistDB()')
    page.reload()
    go('lab')
    page.click('#labRoot [data-tab=publication]')
    assert page.inner_text('[data-a=draft]')=='Open draft note'
    page.click('#labRoot [data-tab=review]')
    page.fill('#labGoal','Validate shoreline estimates')
    page.click('[data-a=coach]:not([data-manual])')
    assert field('next').input_value()=='Check pilot data'
    save()
    page.click('[data-a=task]')
    page.click('[data-a=task]')
    assert page.evaluate("db.tasks.filter(t=>t.title==='Check pilot data').length")==1
    assert page.evaluate('async()=>await persistDB()')
    page.reload()
    go('lab')
    page.click('#labRoot [data-tab=experiment]')
    page.click('[data-record] [data-id]')
    assert 'Pilot completed' in d.text_content()
    d.locator('[data-archive]').click()
    page.wait_for_selector('text=Create an experiment')
    page.click('#labArchive')
    page.click('[data-a=restore]')
    page.wait_for_selector('text=Archive is empty')
    page.click('#labRoot [data-tab=review]')
    page.set_viewport_size({'width':375,'height':812})
    page.wait_for_timeout(300)
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    if os.getenv('ULTRA_SHOTS'):
        page.evaluate('window.scrollTo(0,0);content.scrollTop=0')
        page.wait_for_timeout(350)
        page.screenshot(path='/tmp/lab-coach.png')
    page.click('[data-manual]')
    assert d.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
    d.locator('[data-close]').click()
    page.click('#labRoot [data-tab=paper]')
    for i in range(2):
        page.locator('[data-pick]').nth(i).check()
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    page.click('#labImport')
    d.locator('[data-filter]').fill('Coastal wetland')
    d.locator('[name=refs]:visible').first.check()
    save()
    assert page.locator('[data-pick]').count()==2
    assert page.locator('[data-pick]:checked').count()==1
    print('Lab passed')


def check_writing(page):
    original=page.input_value('#contentBox')
    assert page.locator('#content #save').count()==1
    page.fill('#contentBox','one\ntwo')
    page.press('#contentBox','Control+a')
    page.keyboard.press('Control+Shift+8')
    assert page.input_value('#contentBox')=='- one\n- two'
    page.keyboard.press('Control+Shift+8')
    assert page.input_value('#contentBox')=='one\ntwo'
    page.eval_on_selector('#contentBox','el=>el.setSelectionRange(0,3)')
    page.keyboard.press('Control+b')
    assert page.input_value('#contentBox')=='**one**\ntwo'
    page.keyboard.press('Control+b')
    assert page.input_value('#contentBox')=='one\ntwo'
    page.keyboard.press('Control+z')
    assert page.input_value('#contentBox')=='**one**\ntwo'
    page.click('#toggleModeBtn [data-view=split]')
    assert page.is_visible('#markdownPreview strong')
    page.click('#toggleModeBtn [data-view=preview]')
    assert page.is_hidden('#contentBox')
    page.click('#toggleModeBtn [data-view=edit]')
    assert page.eval_on_selector('#contentBox', """el=>el.dispatchEvent(new KeyboardEvent('keydown',
      {key:'V',code:'KeyV',ctrlKey:true,shiftKey:true,bubbles:true,cancelable:true}))""")
    page.press('#contentBox','Control+f')
    assert page.is_visible('[data-searchbox]')
    page.keyboard.press('Escape')
    assert page.is_hidden('[data-searchbox]')
    # An asynchronous upload should neither steal focus nor undo an explicit removal.
    page.evaluate("""async()=>{
        const upload=window.uploadAttachmentFile;
        const ta=document.querySelector('#contentBox');
        try{
          let finish;
          window.uploadAttachmentFile=()=>new Promise(resolve=>{finish=resolve});
          const start=()=>_uploadAndInsertImage({type:'image/png',name:'figure.png'},ta);
          ta.value='End';ta.setSelectionRange(0,0);
          let done=start();
          ta.setSelectionRange(ta.value.length,ta.value.length);
          finish({id:'figure1'});await done;
          if(!ta.value.includes('figure1')||ta.selectionStart!==ta.value.length)throw Error('caret moved');
          const before=ta.value;
          done=start();ta.value=before;
          const title=document.querySelector('#title');
          title.focus();
          finish({id:'figure2'});await done;
          if(ta.value!==before||document.activeElement!==title)throw Error('removed image reinserted');
        }finally{window.uploadAttachmentFile=upload;}
    }""")
    lines=['## Retry demonstrations','The robot recovered after a failed grasp. Is the new policy learning **recovery steps**?', '', '## Next experiment','- [x] Collect new demonstrations','- [ ] Compare both policies on 100 unseen scenes','See [experiment notes](https://example.org) and [[Lab record]].','```python','x = **raw**','```']
    text='\n'.join(lines)
    page.fill('#contentBox',text)
    page.click('.ub-toggle')
    page.wait_for_selector('.ub-doc strong')
    assert page.input_value('#contentBox')==text
    page.click('.ub-toggle')
    assert page.input_value('#contentBox')==text
    page.click('.ub-toggle')
    page.locator('.ub-body').nth(1).click()
    page.keyboard.press('Home')
    page.keyboard.press('Shift+End')
    page.click('.ub-format [data-ub-action=italic]')
    assert '*The robot' in page.input_value('#contentBox')
    page.keyboard.press('Control+z')
    assert page.input_value('#contentBox')==text
    page.locator('.ub-body').nth(5).click()
    page.wait_for_timeout(130)
    page.keyboard.press('Alt+ArrowUp')
    assert page.input_value('#contentBox').splitlines()[4]==lines[5]
    page.keyboard.press('Control+z')
    assert page.input_value('#contentBox')==text
    page.locator('.ub-grip').nth(4).drag_to(page.locator('.ub-body').nth(6),target_position={'x':1,'y':1})
    page.wait_for_timeout(120)
    assert page.input_value('#contentBox').splitlines()[4]==lines[5]
    page.keyboard.press('Control+z')
    page.locator('.ub-body').nth(5).click()
    page.keyboard.press('End')
    page.keyboard.type(' today')
    assert page.input_value('#contentBox')==text.replace('scenes','scenes today')
    page.locator('.ub-format input[type=file]').set_input_files(str(root/'ultranote-32.png'))
    page.wait_for_selector('.ub-doc img[src]')
    assert '/api/attachments/' in page.input_value('#contentBox')
    page.click('.ub-toggle')
    assert page.is_visible('#contentBox')
    first=['## Setup','**Read** this','### Details','- [x] Done','#### Notes','Keep me']
    second=['## Results','Summary']
    third=['# References','[link](https://example.org)']
    text='\n'.join(first+second+third)
    reordered='\n'.join(second+first+third)
    page.fill('#contentBox',text)
    page.click('.ub-toggle')
    editor=page.locator('#contentBoxVisual')
    grips=editor.get_by_role('button',name='Move section')
    assert grips.count()==5
    assert page.is_disabled('[data-ub-action=undo]')
    assert page.is_hidden('label[for=noteInlineImageFile]')
    grips.first.drag_to(editor.locator('h2').nth(1))
    assert page.input_value('#contentBox')==reordered,page.input_value('#contentBox')
    page.click('[data-ub-action=undo]')
    assert page.input_value('#contentBox')==text
    page.click('[data-ub-action=redo]')
    assert page.input_value('#contentBox')==reordered
    editor.locator('h2').nth(1).click()
    page.keyboard.press('Alt+ArrowUp')
    assert page.input_value('#contentBox')==text
    grips.first.drag_to(editor.locator('h3'))
    assert page.input_value('#contentBox')==text
    editor.locator('h2').first.click()
    page.keyboard.press('Alt+ArrowDown')
    assert page.input_value('#contentBox')==reordered
    assert page.get_attribute('[data-ub-action=heading]','aria-pressed')=='true'
    editor.locator('a').click()
    page.click('[data-ub-action=link]')
    assert page.input_value('.ub-link input').startswith('https://example.org')
    page.fill('.ub-link input','https://example.net/new')
    page.press('.ub-link input','Enter')
    assert '[link](https://example.net/new)' in page.input_value('#contentBox')
    page.click('[data-ub-action=link]')
    page.click('.ub-link button:text("Remove link")')
    assert page.input_value('#contentBox').endswith('link')
    page.keyboard.press('Control+f')
    page.fill('[data-searchbox] input[type=search]','Read')
    page.click('.writing-tools [data-next]')
    page.fill('[data-searchbox] input[type=text]','Study')
    page.click('[data-replace]')
    assert editor.is_visible() and '**Study** this' in page.input_value('#contentBox')
    page.click('[data-find]')
    before=page.input_value('#contentBox')
    for action in ('#back','#duplicate'):
        page.click(action)
        page.wait_for_selector('.app-question')
        page.keyboard.press('Escape')
        page.wait_for_selector('.app-question',state='detached')
        assert page.input_value('#contentBox')==before
    page.evaluate('''()=>{
        (db.templates??=[]).push({id:'test-append',name:'Trial',content:'## Follow up'});
        document.querySelector('#noteApplyTemplate').add(new Option('Trial','test-append'));
    }''')
    for key in ('Escape','Append'):
        page.eval_on_selector('#noteApplyTemplate',"el=>{el.value='test-append';el.dispatchEvent(new Event('change'))}")
        page.wait_for_selector('.app-question')
        if key=='Escape':page.keyboard.press(key)
        else:page.click('#modalOk')
        page.wait_for_selector('.app-question',state='detached')
        if key=='Append':
            assert page.input_value('#contentBox')==before+'\n\n## Follow up'
            page.click('[data-ub-action=undo]')
        assert page.input_value('#contentBox')==before
    page.evaluate("db.templates=db.templates.filter(t=>t.id!=='test-append')")
    page.click('.ub-toggle')
    fixtures=root/'tests'/'fixtures'
    sample=(fixtures/'chat-equations.txt').read_text().strip()
    page.fill('#contentBox','')
    page.click('.ub-toggle')
    page.eval_on_selector('#contentBoxVisual',(fixtures/'chat-paste.js').read_text(),sample)
    page.keyboard.press('Control+z')
    assert editor.locator('math').count()==9 and editor.locator('table').count()==0
    page.keyboard.press('Control+Shift+z')
    page.click('#contentBoxVisual td')
    assert page.is_hidden('#contentBoxVisual table')
    page.click('#contentBoxVisual h2')
    assert page.is_visible('#contentBoxVisual table')
    page.click('.ub-toggle')
    page.fill('#contentBox',sample)
    page.click('.ub-toggle')
    assert editor.locator('math').count()==9
    assert page.input_value('#contentBox')==sample
    page.click('#toggleModeBtn [data-view=preview]')
    assert page.locator('#markdownPreview .katex-display').count()==9
    page.click('#toggleModeBtn [data-view=edit]')
    page.click('.ub-toggle')
    legacy='\\---\n\n\\| A | B |\n\n\\| --- | --- |\n\n\\| a \\| b | **value** |'
    page.fill('#contentBox',legacy)
    page.click('.ub-toggle')
    assert editor.locator('td strong').inner_text()=='value'
    assert editor.locator('td').first.inner_text()=='a | b'
    assert editor.locator('hr').count()==1
    page.click('#toggleModeBtn [data-view=preview]')
    assert page.locator('#markdownPreview td strong').inner_text()=='value'
    page.click('#toggleModeBtn [data-view=edit]')
    page.click('.ub-toggle')
    assert page.input_value('#contentBox')==legacy
    page.fill('#contentBox',original)


def check_upgrades(page,go):
    def shot(name):
        page.evaluate("window.scrollTo(0,0);content.scrollTop=0")
        page.wait_for_timeout(250)
        if os.getenv('ULTRA_SHOTS'):
            page.screenshot(path='/tmp/next-'+name+'.png')
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), name
    def phone(name):
        page.set_viewport_size({'width':375,'height':812})
        shot(name+'-mobile')
        page.set_viewport_size({'width':1360,'height':900})
    page.set_viewport_size({'width':1360,'height':900})
    assert page.evaluate("document.querySelector('.brand img').naturalWidth>0")
    go('research')
    page.click('.research-guide summary')
    shot('guide')
    page.click('[data-guide=people]')
    page.click('#pplNew')
    page.fill('#pplNewName','Maya Chen')
    page.fill('#pplNewAffil','River Research Center')
    page.fill('#pplNewRole','Researcher')
    page.fill('#pplNewTags','hydrology')
    page.click('#pplAdd')
    page.click('[data-person=Star]')
    page.click('[data-person=Met]')
    page.click('[data-person=watch]')
    assert page.input_value('.radar-dialog [name=name]')=='Maya Chen'
    assert page.input_value('.radar-dialog [name=kind]')=='person'
    page.click('.radar-dialog [data-close]')
    page.click('[data-person=task]')
    page.press('#modalInput','Enter')
    page.wait_for_selector('.person-task')
    page.click('#pplTogglePaste')
    page.fill('#pplPasteInput','# Sam Rivera\n**Role:** Professor\n**Affiliation:** Coastal Lab\n## Topics\n- Remote sensing\n## Currently working on\n- Seasonal variation\n## Online\n- GitHub: https://github.com/example')
    page.click('#pplPasteCreate')
    page.wait_for_selector('#contentBox')
    go('people')
    page.fill('#pplSearch','seasonal')
    assert page.locator('.person').count()==1
    assert page.evaluate('document.activeElement.id')=='pplSearch'
    page.click('#pplReset')
    shot('people')
    phone('people')
    page.select_option('#pplView','role')
    page.click('#pplDue')
    assert page.locator('.person').count()==1
    page.click('[data-person=open]')
    assert '**Met:** yes' in page.input_value('#contentBox')
    page.click('#back')
    page.evaluate("""()=>{
      createLink({title:'River basin field report',url:'https://example.org/shorelines',description:'Shoreline basins and seasonal timing'});
      for(let i=0;i<7;i++)for(let j=0;j<(i*3)%5;j++){
        const t=createTask({title:'Field observation '+j});
        const d=new Date(); d.setDate(d.getDate()-i);
        t.status='DONE';t.completedAt=d.toISOString();
      }
      createTask({title:'Review basin estimate',priority:'high',due:todayKey()});
      createTask({title:'Check rainfall series',due:'2025-01-01'});
      createTask({title:'Review pilot protocol',status:'TODO'}).status='BACKLOG';
    }""")
    assert page.evaluate('async()=>await persistDB()')
    go('review')
    shot('review')
    phone('review')
    page.select_option('#rvRange','30')
    assert page.locator('[data-day]').count()==30
    page.click('.rv-bars button:nth-last-child(2)')
    page.wait_for_selector('#rvDay [data-view-task]')
    page.click('[data-queue=today]')
    page.fill('#rvSearch','basin estimate')
    page.click('[data-done]')
    page.click('[data-queue=done]')
    page.fill('#rvSearch','basin estimate')
    page.click('[data-restore]')
    page.click('[data-queue=late]')
    page.fill('#rvSearch','rainfall')
    page.click('[data-tomorrow]')
    assert page.locator('#rvTasks .rv-line').count()==0
    page.click('[data-rv-tab=cleanup]')
    page.wait_for_selector('#emptyTrashBtn',state='attached')
    page.click('[data-rv-tab=activity]')
    phone('activity')
    page.click('[data-rv-tab=research]')
    page.wait_for_selector('[data-record-id]')
    phone('research')
    page.click('[data-reflect]')
    page.wait_for_selector('#excerpts input')
    assert 'prioritize' in page.input_value('#question')
    page.click('#askReset')
    page.fill('#question','basins seasonal')
    page.click('#assistant form button')
    page.wait_for_selector('#excerpts input')
    for item in ('Lab ·','PDF','Reading'):
        assert item in page.inner_text('#excerpts'),item
    selected=page.locator('#excerpts article:has(input:checked)').all_text_contents()
    for term in ['p. 2 · Coastal','Research Lab','Shoreline basins']:
        assert any(term in row for row in selected), [term, [row[:70] for row in selected]]
    page.click('#sendQuestion')
    page.wait_for_selector('#answer pre')
    assert 'Selected evidence' in page.inner_text('#answer pre')
    shot('ask')
    phone('ask')
    page.click('#excerpts article:has(summary span:text-is("PDF")) button')
    assert page.input_value('dialog[open] input[name=page]')=='2'
    page.click('dialog[open] [data-close]')
    page.select_option('#askScope','lab')
    page.fill('#question','Pilot completed')
    page.click('#assistant form button')
    page.click('.ask-row:has-text("Lab · experiment") button')
    page.wait_for_selector('dialog.lab [name=protocol]')
    page.click('dialog.lab [data-close]')
    go('review')
    page.click('#rvNote')
    page.wait_for_selector('#contentBox')
    check_writing(page)
    page.click('[data-format]')
    page.click('[data-style]')
    page.select_option('.writing-tools select','serif')
    page.click('[data-larger]')
    page.click('[data-style]')
    page.click('[data-find]')
    page.fill('[aria-label="Find exact text"]','Wins')
    page.click('.writing-tools [data-next]')
    page.fill('input[aria-label="Replace with"]','Highlights')
    page.click('[data-replace]')
    assert '## Highlights' in page.input_value('#contentBox')
    page.click('[data-find]')
    page.click('.writing-tools [data-focus]')
    page.click('#focusExitBtn')
    page.click('.writing-tools [data-commit]')
    shot('editor')
    phone('editor')
    page.click('#askNote')
    page.wait_for_selector('#excerpts input')
    assert 'Highlights' in page.locator('#excerpts pre').first.text_content()
    go('vault')
    page.fill('#vaultFilter','Highlights')
    page.click('#sortAZ')
    assert page.input_value('#vaultFilter')=='Highlights'
    page.locator('.vault-note [data-choose]').first.check()
    page.fill('#vaultFilter','')
    shot('notes')
    phone('notes')
    page.click('#vaultAsk')
    page.wait_for_selector('#excerpts input')
    assert 'Highlights' in page.locator('#excerpts pre').first.text_content()
    go('links')
    page.locator('[data-ask-link]').first.click()
    page.wait_for_selector('#excerpts input')
    assert 'Reading' in page.inner_text('#excerpts')
    go('today')
    page.click('#dailyModeToggle')
    page.click('#dailyToolbarRow [data-format]')
    page.wait_for_selector('#dailyToolbarRow [data-idx]')
    assert page.is_visible('#dailyContent')
    page.click('#dailyToolbarRow [data-commit]')
    print('Workspace upgrades passed')



def check_notebooks(page,go):
    def shot(name):
        page.evaluate("window.scrollTo(0,0);content.scrollTop=0")
        page.wait_for_timeout(200)
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"),name
        if os.getenv('ULTRA_SHOTS'):
            page.screenshot(path='/tmp/nb-'+name+'.png')
    def mobile(name):
        page.set_viewport_size({'width':375,'height':812})
        shot(name+'-phone')
        page.set_viewport_size({'width':1360,'height':900})
    go('notebooks')
    page.click('#newNotebook')
    page.fill('.book-dialog [name=title]','Robot learning')
    page.fill('.book-dialog [name=description]','Corrections, retention and policy evaluation')
    page.select_option('.book-dialog [name=color]','Ocean')
    page.select_option('.book-dialog [name=starter]','research')
    page.click('.book-dialog .acc')
    page.wait_for_selector('#bookOverview')
    assert page.locator('.book-entry').count()==3
    page.click('.book-entry:has-text("Experiment log") [data-visit]')
    page.fill('#pgTitle','Intervention study')
    page.fill('#pgContent','## Trial 01\nCompare 12 trajectories with human corrections.\n\n## Next steps\n- [ ] Measure retention\n- [ ] Repeat the baseline')
    page.click('#pgFollowupsSection [data-pg-fup-promote]')
    page.click('[data-pg-fup-promote]')
    page.click('#pgAddSubpage')
    page.fill('#pgTitle','Notes from the lab')
    page.fill('#pgTags','#pilot #bimanual')
    page.fill('#pgContent','Recovery took two attempts. Compare the left gripper.')
    page.click('.nb-toc-chevron')
    assert not page.is_visible('.nb-toc-item[data-depth="1"]')
    page.fill('#nbTocFilter','#bimanual')
    page.wait_for_selector('.nb-toc-item[data-depth="1"]')
    page.fill('#nbTocFilter','')
    assert not page.is_visible('.nb-toc-item[data-depth="1"]')
    page.click('.nb-toc-chevron')
    page.click('.nb-toc-item:has-text("Intervention study") .nb-toc-title')
    assert 'Measure retention' in page.input_value('#pgContent')
    page.fill('#pgTags','#learning #policy')
    page.click('[data-overview]')
    page.click('.book-entry:has-text("Intervention study") [data-pin-page]')
    page.select_option('#bookTags','policy')
    assert page.locator('.book-entry').count()==1
    page.check('#bookPages [data-pick-page]')
    page.select_option('#bookTags','')
    page.check('.book-entry:has-text("Notes from the lab") [data-pick-page]')
    page.click('#bookLink')
    page.fill('.book-dialog [name=search]','Orbit')
    page.select_option('.book-dialog [name=source]','notes:orbit')
    page.click('.book-dialog .acc')
    page.check('#linkedSources [data-pick-page]')
    shot('overview')
    mobile('overview')
    page.set_viewport_size({'width':375,'height':812})
    page.click('[data-jump=bookSourcePanel]')
    assert page.locator('#sourceAsk').is_visible()
    page.click('[data-jump=bookTaskPanel]')
    assert page.is_visible('.book-task-list')
    page.set_viewport_size({'width':1360,'height':900})
    page.click('#bookAsk')
    page.wait_for_selector('#excerpts input')
    assert page.locator('#excerpts input:checked').count()==3
    assert 'left gripper' in page.locator('#excerpts').text_content()
    go('notebooks')
    page.click('.book-card:has-text("Robot learning") [data-pin-book]')
    shot('home')
    mobile('home')
    page.fill('#bookSearch','left gripper')
    page.click('.book-hits [data-visit]')
    page.click('[data-copy]')
    assert page.input_value('#pgTitle')=='Notes from the lab (copy)'
    page.fill('#pgTitle','Follow-up')
    page.click('[data-overview]')
    assert page.is_visible('.book-entry:has-text("Follow-up")')
    page.click('#bookOverview [data-done]')
    assert page.locator('.book-task').count()==1
    with page.expect_download() as download:
        page.click('#nbExportMd')
    md=Path(download.value.path()).read_text()
    assert '### Follow-up' in md and '## Intervention study' in md
    page.click('[data-template=meeting]')
    assert '## Decisions' in page.input_value('#pgContent')
    page.fill('#pgTitle','Reading group')
    page.fill('#pgContent','## Decisions\nTrack generalization across changes in viewpoint.')
    go('notebooks')
    page.fill('#bookSearch','')
    page.click('.book-card:has-text("Robot learning") [data-open-nb]')
    assert 'Orbit' in page.inner_text('#linkedSources')
    page.click('#linkedSources [data-unlink]')
    assert page.evaluate("db.notes.some(n=>n.id==='orbit' && !n.deletedAt)")
    page.click('.book-entry:has-text("Reading group") [data-visit]')
    assert 'generalization' in page.input_value('#pgContent')
    page.click('.nb-toc-item:has-text("Reading group") .nb-toc-star')
    page.click('#newPage')
    assert 'generalization' in page.input_value('#pgContent')
    page.fill('#pgTitle','Reading group 2')
    page.click('.nb-toc-item:has-text("Intervention study") .nb-toc-title')
    page.set_viewport_size({'width':375,'height':812})
    page.click('#nbTocToggle')
    shot('editor-phone')
    page.click('[data-move]')
    page.select_option('.book-dialog [name=book]','a')
    page.click('.book-dialog .acc')
    assert page.input_value('#pgTitle')=='Intervention study'
    assert page.evaluate("getNotebookPages('a').filter(p=>p.parentPageId===currentPageId).length")==2
    page.click('[data-overview]')
    assert page.locator('.book-task').count()==1
    assert page.evaluate('async()=>await persistDB()')
    page.reload()
    page.wait_for_selector('#bookOverview')
    assert page.locator('.book-entry').count()==3
    page.set_viewport_size({'width':1360,'height':900})
    print('Notebooks passed')



def check_insights(page,go,save):
    go('today')
    page.evaluate("""()=>{
      db.monthly.push({id:'habit-ted',title:'TEDx',month:todayKey().slice(0,7),days:[],createdAt:nowISO(),updatedAt:nowISO()});
      window._recurringCollapsed=false;
      render();
    }""")
    save()
    button='[data-insight-task=habit-ted]'
    dialog=page.locator('#insightCapture')
    page.fill('#scratch','Draft stays on Today')
    page.click(button)
    assert 'TEDx Lessons' in dialog.locator('summary strong').inner_text()
    dialog.locator('textarea').fill('Test the smallest version of an idea first.')
    dialog.locator('[name=source]').fill('TEDx · Notes on experimentation')
    if os.getenv('ULTRA_SHOTS'):
        page.screenshot(path='/tmp/insight-wide.png')
    page.keyboard.press('Control+s')
    dialog.wait_for(state='detached')
    assert not page.is_checked('[data-rec-id=habit-ted]')
    assert page.input_value('#scratch')=='Draft stays on Today'
    page.click(button)
    dialog.locator('.insight-recent summary').click()
    assert 'smallest version' in dialog.locator('.insight-recent').inner_text()
    dialog.locator('[data-insight=Reflection]').click()
    dialog.locator('.insight-target summary').click()
    dialog.locator('[name=page]').select_option('')
    dialog.locator('[name=pageTitle]').fill('Experiments')
    dialog.locator('textarea').fill('Test the camera with fewer samples.')
    dialog.locator('[type=submit]').click()
    dialog.wait_for(state='detached')
    page.reload()
    page.wait_for_selector('.agenda')
    page.click(button)
    dialog.locator('[data-insight=Reflection]').click()
    assert 'Experiments' in dialog.locator('summary strong').inner_text()
    page.keyboard.press('Escape')
    dialog.wait_for(state='detached')
    page.set_viewport_size({'width':360,'height':740})
    page.click('#mbCaptureFab')
    page.fill('#qcInput','Practice makes progress.')
    page.click('#quickCapturePanel [data-insight=Quote]')
    assert dialog.locator('textarea').input_value()=='Practice makes progress.'
    assert 'Quotes worth remembering' in dialog.locator('summary strong').inner_text()
    assert dialog.evaluate('el=>el.scrollWidth<=el.clientWidth')
    if os.getenv('ULTRA_SHOTS'):
        page.screenshot(path='/tmp/insight-phone.png')
    def drop_reply(route):
        assert route.fetch().ok
        route.abort()
    page.route('**/api/insights',drop_reply,times=1)
    dialog.locator('[type=submit]').click()
    dialog.locator('[role=alert]').wait_for()
    assert dialog.locator('textarea').input_value()=='Practice makes progress.'
    dialog.locator('[type=submit]').click()
    dialog.wait_for(state='detached')
    page.reload()
    page.wait_for_selector('.agenda')
    assert page.evaluate("""()=>db.notes.find(p=>p.title==='Quotes worth remembering').content.split('> Practice makes progress.').length===2""")
    page.click(button)
    assert dialog.is_visible()
    assert dialog.evaluate('el=>el.scrollWidth<=el.clientWidth')
    page.keyboard.press('Escape')
    page.set_viewport_size({'width':1360,'height':900})
    # An open laptop editor saves after a phone appends to the same page.
    page.evaluate("""()=>{
      db.settings.noteViewMode='edit';
      Notebooks.visit(db.notes.find(p=>p.title==='TEDx Lessons'));
    }""")
    page.wait_for_selector('#pgContent')
    page_id=page.evaluate('currentPageId')
    payload={'requestId':'f'*32,'taskId':'habit-ted','kind':'Insight','day':page.evaluate('todayKey()'),
             'pageId':page_id,'text':'Entry from the phone'}
    assert page.request.post(page.evaluate('location.origin')+'/api/insights',data=payload).status==403
    response=page.evaluate("""async payload=>(await fetch('/api/insights',{method:'POST',
      headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},body:JSON.stringify(payload)})).json()""",payload)
    assert response['ok']
    page.fill('#pgContent',page.input_value('#pgContent')+'\n\nEdited on laptop')
    page.evaluate('window._pgFlush()')
    save()
    assert 'Entry from the phone' in page.input_value('#pgContent')
    # Quick Capture can also target the currently open page with pending edits.
    page.fill('#pgContent',page.input_value('#pgContent')+'\n\nOne more edit')
    page.evaluate("openQuickCapture('In the editor')")
    page.click('#quickCapturePanel [data-insight=Insight]')
    dialog.locator('.insight-target summary').click()
    dialog.locator('[name=page]').select_option(page_id)
    dialog.locator('[type=submit]').click()
    dialog.wait_for(state='detached')
    final=page.input_value('#pgContent')
    for fragment in ['Edited on laptop','Entry from the phone','One more edit','In the editor']:
        assert final.count(fragment)==1, final
    assert page.evaluate("""async id=>(await fetch('/api/db').then(r=>r.json())).notes.find(p=>p.id===id).content""",page_id)==final
    print('Today insight captures passed')


def check_work_log(page,go,save):
    go('today')
    page.evaluate("""()=>{
      db.projects.push({id:'calibration',name:'Digital Twin',createdAt:nowISO(),updatedAt:nowISO()});
      render();
    }""")
    save()
    page.click('#journalTab')
    page.fill('#journalContent','Private journal phrase')
    page.click('#moodRow [data-label=Good]')
    page.click('#journalSave')
    page.click('#workTab')
    assert not page.is_visible('#journalContent')
    assert page.is_disabled('#workGenerate')
    form=page.locator('#workForm')
    form.locator('[name=project]').select_option('calibration')
    form.locator('[name=kind]').select_option('Experiment')
    form.locator('textarea').fill('Tested registration with the new camera mount.')
    form.locator('[type=time]').fill('09:15')
    page.press('#workForm textarea','Control+s')
    page.wait_for_selector('#workTimeline article')
    form.locator('[name=kind]').select_option('Result')
    form.locator('textarea').fill('Calibration error fell to 2.3 mm.')
    form.locator('[type=time]').fill('11:25')
    page.click('#workAdd')
    page.wait_for_selector('#workTimeline article:nth-of-type(2)')
    assert 'Digital Twin' in page.inner_text('#workTimeline')
    page.click('#summaryOpen')
    page.click('#workGenerate')
    page.wait_for_selector('#workReport summary')
    assert '2.3 mm' in page.inner_text('#workReport')
    page.click('#workReport details summary')
    assert '11:25' in page.inner_text('#workReport')
    page.click('#workReport details summary')
    page.click('#workReport .btn')
    page.wait_for_selector('#qcToast.show')
    page.click('[data-scope=weekly]')
    assert '2 entries' in page.inner_text('#workRange')
    page.click('#workGenerate')
    page.wait_for_selector('#workReport summary')
    assert 'This week' in page.inner_text('#workReport')
    page.click('#summaryClose')
    log_height=page.locator('#dailyLog').evaluate('el=>el.offsetHeight')
    page.click('#summaryOpen')
    page.click('#workReport summary')
    assert page.locator('#dailyLog').evaluate('el=>el.offsetHeight')==log_height
    page.click('#summaryClose')
    if os.getenv('ULTRA_SHOTS'):
        page.wait_for_timeout(2150)
        page.locator('#dailyLog').screenshot(path='/tmp/work-wide.png')
    page.set_viewport_size({'width':360,'height':740})
    page.wait_for_timeout(400)
    page.click('#dailyLogJump')
    page.wait_for_function("document.activeElement.id==='workTab'")
    assert page.locator('#dailyLog').evaluate('el=>el.scrollWidth<=el.clientWidth+1')
    phone_height=page.locator('#dailyLog').evaluate('el=>el.offsetHeight')
    # Exercise the real report renderer with a long weekly result. Only modify
    # the in-memory fixture, then restore the original report before saving.
    page.evaluate("""()=>{
      const weekly=db.workLog.reports.find(r=>r.scope==='weekly');
      window.testItems=weekly.items;
      weekly.items=Array.from({length:45},(_,i)=>({...weekly.items[0],text:'Experiment '+i+' · '+weekly.items[0].text}));
      WorkLog.mount(todayKey());
    }""")
    page.click('#summaryOpen')
    assert page.locator('#workSummary').evaluate('el=>el.scrollWidth<=el.clientWidth+1 && el.clientHeight<=innerHeight')
    assert page.locator('#workSummary .wh-body').evaluate('el=>el.scrollHeight>el.clientHeight')
    page.locator('#workReport summary').last.click()
    assert page.is_visible('#workReport details:last-child p')
    assert page.locator('#dailyLog').evaluate('el=>el.offsetHeight')==phone_height
    page.click('#summaryClose')
    page.evaluate("""()=>{
      db.workLog.reports.find(r=>r.scope==='weekly').items=window.testItems;
      delete window.testItems;
      WorkLog.mount(todayKey());
    }""")
    assert page.locator('#workForm [name=kind]').evaluate('el=>el.clientWidth>=140')
    if os.getenv('ULTRA_SHOTS'):
        page.set_viewport_size({'width':360,'height':1190})
        page.wait_for_timeout(500)
        page.locator('#dailyLog').evaluate("el=>el.scrollIntoView({block:'center'})")
        page.wait_for_timeout(300)
        page.locator('#dailyLog').screenshot(path='/tmp/work-phone.png',style='#mobileBar{visibility:hidden}')
        page.set_viewport_size({'width':360,'height':740})
    form.locator('textarea').fill('Draft for later')
    page.click('#journalTab')
    assert page.input_value('#journalContent')=='Private journal phrase'
    assert page.is_visible('.mood-btn--active[data-label=Good]')
    page.click('#workTab')
    assert form.locator('textarea').input_value()=='Draft for later'
    page.click('#workCancel')
    save()
    page.reload()
    page.click('#summaryOpen')
    page.wait_for_selector('#workReport summary')
    page.keyboard.press('Escape')
    assert page.evaluate('db.workLog.reports.length')==2
    page.click('#journalTab')
    assert page.input_value('#journalContent')=='Private journal phrase'
    page.click('#workTab')
    page.locator('[data-edit-work]').first.click()
    form.locator('textarea').fill('Corrected result')
    page.click('#workAdd')
    page.wait_for_selector('#workTimeline :text("Corrected result")')
    assert page.evaluate('db.workLog.reports.length')==0
    page.locator('[data-edit-work]').first.click()
    page.click('#workDelete')
    page.click('#modalOk')
    page.wait_for_function("document.querySelectorAll('#workTimeline article').length===1")
    page.set_viewport_size({'width':1360,'height':900})
    print('Work log and journal passed')


def check_compact(page,go,save):
    go('today')
    page.evaluate("""()=>{
      db.projects.push({id:'compact',name:'Perception',createdAt:nowISO(),updatedAt:nowISO()});
      render();
    }""")
    save()
    page.set_viewport_size({'width':360,'height':740})
    page.wait_for_timeout(400)
    def add(first,last):
        page.evaluate("""async ([first,last])=>{
          for(let i=first;i<=last;i++){
            const text=i===30?'Camera clock drift':('Prototype '+i+' · '+'Long measurement. '.repeat(79)+'END');
            await WorkLog.post('',{action:'add',id:WorkLog.newId(),day:todayKey(),kind:i===30?'Blocker':'Experiment',
              time:(i===30?'23':i===29?'15':'10')+':'+String(i).padStart(2,'0'),projectId:i===29?'':'compact',text});
          }
        }""",[first,last])
    add(1,3)
    page.wait_for_selector('#workTimeline article:nth-of-type(3)')
    size=lambda:page.locator('#workTimeline').evaluate('el=>el.offsetHeight')
    before=size()
    add(4,30)
    assert size()<=before+8 and size()<270
    assert page.locator('#workTimeline article').count()==3
    assert page.locator('#workTimeline').evaluate('el=>el.scrollWidth<=el.clientWidth')
    page.select_option('#workTimeline select','compact')
    page.click('#workTimeline .wh-history')
    page.wait_for_selector('.wh-sheet[open]')
    assert page.locator('.wh-sheet .wh-row').count()==29
    assert page.locator('.wh-sheet').evaluate('el=>el.scrollWidth<=el.clientWidth')
    page.select_option('.wh-sheet [data-project]','*')
    for group in ['Morning','Afternoon','Evening']:
        assert group in page.inner_text('.wh-sheet .wh-body')
    page.fill('.wh-tools input','Prototype 21')
    assert page.locator('.wh-sheet .wh-row').count()==1
    page.click('.wh-sheet .wh-preview')
    assert page.locator('.wh-sheet[open]').last.locator('p').inner_text().endswith('END')
    assert page.locator('.wh-sheet[open]').last.evaluate('el=>el.offsetHeight<=innerHeight')
    page.keyboard.press('Escape')
    page.keyboard.press('Escape')
    page.wait_for_selector('.wh-sheet',state='detached')
    page.locator('#workTimeline .wh-preview').first.click()
    page.click('button:text("Resolve blocker")')
    page.fill('.wh-sheet textarea','Resynced the camera clock')
    page.click('button:text("Mark resolved")')
    page.wait_for_selector('.wh-sheet',state='detached')
    assert 'Resolved' in page.inner_text('#workTimeline')
    page.set_viewport_size({'width':1360,'height':900})
    page.wait_for_timeout(400)
    go('ask')
    page.select_option('#askScope','work')
    page.fill('#question','Camera clock drift')
    page.click('button:text("Find sources")')
    page.locator('#excerpts [data-source-index]').first.click()
    assert 'Resynced' in page.inner_text('.wh-sheet')
    page.click('.wh-head button')
    page.evaluate("""()=>{
      for(let i=0;i<16;i++){
        createNote({title:'Device '+i,content:'Experiment record '+i,projectId:'compact',type:'note'});
        createTask({title:'Test protocol '+i,projectId:'compact',priority:'medium'});
      }
      openProjectContext('compact');
    }""")
    assert page.locator('#projectWork .wh-row').count()==2
    page.click('#projectWork .btn')
    assert page.locator('.wh-sheet .wh-row').count()==30
    page.click('.wh-head button')
    def preview(selector,count):
        panel=page.locator(selector)
        assert panel.evaluate("""(el,n)=>{
          el.scrollTop=0;
          const top=el.getBoundingClientRect().top;
          const bottom=top+el.clientHeight+el.clientTop;
          const rows=[...el.children].filter(row=>row.matches('.card,.row'));
          if(rows.length<=n || el.scrollHeight<=el.clientHeight ||
             rows[n-1].getBoundingClientRect().bottom>bottom+1 ||
             rows[n].getBoundingClientRect().top<bottom-1) return false;
          el.scrollTop=el.scrollHeight;
          return el.scrollTop>0 && rows.at(-1).getBoundingClientRect().bottom<=bottom+1;
        }""",count),selector
    preview('#notes',3)
    preview('#taskList',5)
    assert page.locator('.project-columns').evaluate("""el=>{
      const [a,b]=[...el.children].map(c=>c.getBoundingClientRect());
      return Math.abs(a.width-b.width)<2 && Math.abs(a.bottom-b.bottom)<2;
    }""")
    page.click('[data-full=notes]')
    page.fill('.project-reader input[type=search]','record 15')
    assert page.locator('.project-reader #notes > .card:visible').count()==1
    page.click('.project-reader [data-pin]:visible')
    page.click('.project-reader .wh-head button')
    page.wait_for_selector('.project-reader',state='detached')
    assert 'Device 15' in page.locator('#notes .card').first.inner_text()
    assert page.locator('#notes').evaluate('el=>el.scrollTop>0')
    page.set_viewport_size({'width':360,'height':740})
    page.wait_for_timeout(400)
    page.click('[data-full=taskList]')
    page.fill('.project-reader input[type=search]','protocol 12')
    assert not page.is_visible('.project-reader #taskList .row:visible [data-edit]')
    page.click('.project-reader .phone-only:visible')
    assert page.is_visible('.project-reader #taskList [data-edit]:visible')
    page.check('.project-reader #taskList input:visible')
    assert page.evaluate("db.tasks.find(t=>t.title==='Test protocol 12').status==='DONE'")
    page.click('.project-reader .wh-head button')
    page.wait_for_selector('.project-reader',state='detached')
    preview('#taskList',5)
    preview('#notes',3)
    page.set_viewport_size({'width':1360,'height':900})
    print('Compact work logs, local Ask and project readers passed')


def check_lists(page,go,save):
    go('today')
    page.evaluate("""()=>{
      const now=nowISO(), day=todayKey(), daily=db.notes.find(n=>n.dateIndex===day&&n.type==='daily'&&!n.deletedAt);
      const base={createdAt:now,updatedAt:now,tags:[],content:''};
      if(!_peopleNotebookId()) db.notebooks.push({...base,id:'test-people',name:'People'});
      vaultSelected.clear();
      window._vaultStatusFilter='';
      Object.assign(_peopleFilters,{q:'',role:'',topic:'',starOnly:false,metOnly:false,followOnly:false});
      for(let i=1;i<=16;i++){
        const row={...base,title:'Compact study '+i};
        db.notes.push({...row,type:'idea',id:'idea'+i,tags:['paper']},
          {...row,type:'page',id:'person'+i,notebookId:_peopleNotebookId(),content:'Role: Scientist'},
          {...row,type:'daily',id:'old'+i,dateIndex:'2015-01-'+String(i).padStart(2,'0'),journal:'Day '+i+' entry'});
        db.tasks.push({...row,id:'task'+i,noteId:daily.id,priority:'medium',status:'TODO'});
        db.links.push({...row,id:'read'+i,url:'https://example.org/compact/'+i});
        db.monthly.push({...row,title:'Monthly check '+i,id:'habit'+i,month:day.slice(0,7),days:[0,1,2,3,4,5,6]});
        db.notebooks.push({...row,id:'book'+i,name:row.title});
      }
      window._tasksCollapsed=window._recurringCollapsed=false;
      currentNotebookId=null;
      document.getElementById('q').value='';
      render();
    }""")
    def visit(route):
        page.evaluate("name=>{route=name;render()}",route)
    def fits(name):
        page.wait_for_timeout(120)
        width=page.evaluate("()=>[innerWidth,document.documentElement.scrollWidth,content.clientWidth,content.scrollWidth]")
        assert width[1]<=width[0]+1 and width[3]<=width[2]+1,(name,width)
        if os.getenv('ULTRA_SHOTS'):
            page.screenshot(path='/tmp/lists-'+name+'.png')
    def bar(name):
        return page.locator('.compact-controls[aria-label="'+name+'"]:visible')
    page.set_viewport_size({'width':360,'height':740})
    page.wait_for_timeout(400)
    fits('today')
    assert page.locator('#taskList input[data-id]:visible').count()==4
    assert page.locator('[data-rec-id^=habit]:visible').count()>=16
    assert not bar('recurring tasks').count()
    page.fill('#recurringFilter','Monthly check 16')
    assert page.locator('[data-rec-id]:visible').count()==1
    page.check('[data-rec-id=habit16]')
    assert page.is_checked('[data-rec-id=habit16]')
    page.fill('#recurringFilter','')
    assert page.locator('[data-rec-id^=habit]:visible').count()>=16
    page.fill('#taskTitle','Newly added study')
    page.click('#taskAddBtn')
    assert page.locator('#taskList .row:visible').filter(has_text='Newly added study').count()
    page.locator('#taskList .row:visible').filter(has_text='Newly added study').locator('[data-id]').first.check()
    assert page.evaluate("db.tasks.find(t=>t.title==='Newly added study').status==='DONE'")
    page.fill('#workForm textarea','Keep this draft')
    page.click('#summaryOpen')
    assert page.is_visible('#workSummary[open]')
    page.click('#summaryClose')
    assert page.input_value('#workForm textarea')=='Keep this draft'
    page.fill('#workForm textarea','')
    visit('ideas')
    fits('ideas')
    assert page.locator('#ideaList .card:visible').count()==5
    bar('ideas').locator('[data-next]').click()
    assert bar('ideas').inner_text().startswith('6–10')
    bar('ideas').locator('[data-all]').click()
    assert page.locator('#ideaList .card:visible').count()>10
    assert page.locator('#ideaList').evaluate('el=>el.scrollHeight>el.clientHeight')
    bar('ideas').locator('input').fill('compact study 15')
    assert page.locator('#ideaList .card:visible').count()==1
    bar('ideas').locator('[data-all]').click()
    assert bar('ideas').inner_text().startswith('6–10')
    page.click('#menuToggle')
    page.uncheck('[data-mirror="#compactLists"]')
    assert page.locator('#ideaList .card:visible').count()>10
    assert not bar('ideas').count()
    page.check('[data-mirror="#compactLists"]')
    page.click("#nav [data-route=library]")
    assert not page.is_visible('#clearPicked')
    page.click('#content .compact-tools')
    page.click('#clearPicked')
    page.select_option('#libraryTag','')
    page.fill('#libraryQuery','Compact study')
    page.click('#content .compact-tools')
    fits('library')
    page.locator('#sources input').first.check()
    bar('library sources').locator('[data-next]').click()
    page.locator('#sources input').first.check()
    assert page.inner_text('#picked')=='2 selected'
    bar('library sources').locator('[data-prev]').click()
    assert page.locator('#sources input').first.is_checked()
    page.fill('#libraryQuery','Compact study 16')
    assert not bar('library sources').count()
    page.fill('#libraryQuery','')
    visit('vault')
    page.fill('#vaultFilter','Compact study')
    fits('vault')
    page.locator('.vault-grid [data-choose]:visible').first.check()
    page.locator('#content .compact-controls:visible [data-next]').first.click()
    page.locator('.vault-grid [data-choose]:visible').first.check()
    assert '2/6' in page.inner_text('#vaultAsk')
    page.fill('#vaultFilter','')
    visit('journal')
    fits('journal')
    bar('journal entries').locator('[data-next]').click()
    page.fill('#jhSearch','Day 12 entry')
    assert not bar('journal entries').count()
    page.click('#jhList .jh-toggle')
    assert 'Day 12 entry' in page.inner_text('#jhList')
    visit('planner')
    page.click('[data-mode=Timeline]')
    page.click('[data-time=""]')
    fits('timeline')
    assert page.locator('#planBody .work-task:visible').count()==3
    bar('timeline').locator('[data-next]').click()
    page.click('[data-mode=Board]')
    fits('board')
    assert page.locator('[data-lane=TODO] .work-task:visible').count()==3
    page.click('[data-lane=TODO] [data-next]')
    page.locator('[data-lane=TODO] [data-move]:visible').first.select_option('DONE')
    for name in ['people','notebooks','monthly','links','review','ask','lab','map','research']:
        visit(name)
        fits(name)
        if name=='people':
            page.select_option('#pplView','role')
            assert page.locator('.people-grid .person:visible').count()==3
            bar('people').locator('[data-next]').click()
            page.fill('#pplSearch','Compact study 14')
            assert page.locator('.person:visible').count()==1
        if name=='monthly':
            assert not bar('monthly tasks').count()
            total=page.locator('.monthly-task-item').count()
            assert total>=16 and page.locator('.monthly-task-item:visible').count()==total
            page.fill('#monthlyFilter','Monthly check 16')
            assert page.locator('.monthly-task-item:visible').count()==1
            page.click('#monthlyViewGrid')
            assert page.locator('.monthly-task-item:visible').count()==1
            page.fill('#monthlyFilter','')
            assert page.locator('.monthly-task-item:visible').count()==total
            page.click('#monthlyViewList')
            assert page.locator('.monthly-task-item:visible').count()==total
        if name=='links':
            assert bar('reading entries').count()==1
            page.evaluate("Ask.openSource({id:'links:read15'})")
            assert page.is_visible('[data-reading=read15]')
    page.set_viewport_size({'width':320,'height':680})
    for name in ['today','planner','monthly','people','journal','library','notebooks','vault','links','review','research','lab','ask','ideas','map']:
        visit(name)
        fits(name+'-320')
    page.set_viewport_size({'width':1360,'height':900})
    page.wait_for_timeout(400)
    visit('ideas')
    assert page.locator('#ideaList .card:visible').count()==8
    visit('today')
    def aligned(busy):
        return page.locator('.today-grid').evaluate("""(grid,busy)=>{
          const [left,right,log]=[...grid.children].map(el=>el.getBoundingClientRect());
          const box=grid.getBoundingClientRect();
          const same=(a,b)=>Math.abs(a-b)<2;
          return same(left.left,box.left) && same(right.right,box.right)
            && same(left.width,right.width) && same(left.top,right.top)
            && same(log.right,box.right) && same(log.top-right.bottom,right.left-left.right)
            && (busy ? same(log.left,right.left) && same(log.bottom,left.bottom)
                     : same(log.left,left.left) && same(right.bottom,left.bottom));
        }""",busy)
    page.fill('#scratch','Keep the draft while resizing')
    for width in (1024,1360,1536,1920,2560):
        page.set_viewport_size({'width':width,'height':950})
        fits('desktop-'+str(width))
        assert aligned(True),width
        assert page.locator('[data-rec-id^=habit]:visible').count()>=16
    page.click('#summaryOpen')
    assert aligned(True)
    page.click('#summaryClose')
    page.click('#journalTab')
    assert aligned(True)
    page.click('#workTab')
    page.click('#recurringHeader')
    page.click('#tasksHeader')
    assert aligned(False)
    assert page.input_value('#scratch')=='Keep the draft while resizing'
    visit('monthly')
    assert page.locator('.monthly-task-item:visible').count()==total
    assert not page.locator('#content .compact-controls').count()
    page.click('#monthlyViewGrid')
    assert page.locator('.monthly-task-item:visible').count()==total
    print('Compact lists passed')


def check_reading_titles(page,go,save):
    page.set_viewport_size({'width':1360,'height':900})
    go('today')
    name='Reproducing visuomotor policies with a low cost robot arm and a wrist-mounted camera'
    address='https://www.youtube.com/watch?v=Foobar98765&t=210s'
    page.fill('#taskTitle','(556) '+name+' — '+address)
    page.press('#taskTitle','Enter')
    chip=page.locator('#taskList .web-ref').filter(has=page.locator('a[href="'+address+'"]'))
    assert '(556)' not in chip.locator('..').inner_text()
    chip.locator('.save-ref').click()
    assert page.evaluate('url=>db.links.find(l=>l.url===url).title',address)==name
    go('links')
    page.fill('#linksFilter','wrist-mounted')
    assert page.locator('#linksList bdi').inner_text()==name
    assert page.locator('#linksList .web-ref a').get_attribute('href')==address
    assert not page.is_visible('#findTitles')
    # Simulate a bookmark saved by an older build and a link with no local name.
    page.evaluate("""url=>{
      const row=db.links.find(l=>l.url===url);
      updateLink(row.id,{title:url,status:'READING',description:'Keep this note'});
      createLink({url:'https://example.org/missing-titles',title:'https://example.org/missing-titles'});
    }""",address)
    save()
    go('today')
    go('links')
    page.fill('#linksFilter','wrist-mounted')
    assert page.locator('#linksList bdi').inner_text()==name
    assert 'Keep this note' in page.inner_text('#linksList')
    page.fill('#linksFilter','missing-titles')
    page.wait_for_selector('#linksList [data-refresh]')
    page.get_by_text('No public preview available.',exact=True).wait_for()
    page.set_viewport_size({'width':375,'height':812})
    page.click('[data-fold=capture]')
    page.click('#findTitles')
    page.click('.app-question #modalOk')
    page.wait_for_function("document.querySelector('#linksList bdi')?.textContent==='Tracking river changes from space'")
    page.fill('#linksFilter','changes from space')
    assert page.locator('#linksList bdi').count()>=1
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    page.fill('#linksFilter','wrist-mounted')
    assert page.locator('#linksList bdi').inner_text()==name
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    if os.getenv('ULTRA_SHOTS'):
        page.screenshot(path='/tmp/reading-names.png')
    page.set_viewport_size({'width':1360,'height':900})
    print('Reading titles passed')


def copy_figure(panel,label):
    panel.evaluate("""async label=>{
      const c=document.createElement('canvas');
      c.width=720;c.height=110;
      const g=c.getContext('2d');
      g.fillStyle='white';g.fillRect(0,0,c.width,c.height);
      g.font='bold 50px sans-serif';g.fillStyle='black';g.fillText(label,30,75);
      const blob=await new Promise(resolve=>c.toBlob(resolve));
      await (window.sampleClipboard||navigator.clipboard).write([new ClipboardItem({'image/png':blob})]);
    }""",label)


def copy_rich(panel):
    panel.evaluate("""async ()=>{
      const html='<h2>Results</h2><p><strong>Baseline</strong> <em>loss</em> <a href="https://example.org/data">Data</a></p>'+
        '<ul><li>Train</li><li>Validate</li></ul><table><tr><th>Model</th><th>Score</th></tr>'+
        '<tr><td>Ultra</td><td>85</td></tr></table>';
      await (window.sampleClipboard||navigator.clipboard).write([new ClipboardItem({
        'text/html':new Blob([html],{type:'text/html'}),
        'text/plain':new Blob(['Results Baseline loss Data Train Validate Model Score Ultra 85'],{type:'text/plain'})
      })]);
    }""")


def check_browser_capture(page,go,url):
    from urllib.parse import quote
    go('research')
    link=page.locator('.research-bookmarklet')
    link.wait_for(state='attached')
    assert '📥 Capture to UltraNote' in link.inner_text()
    setup=page.locator('.research-card-body:has(.research-bookmarklet) details')
    assert url in setup.text_content() and 'chrome-extension-agent-capture' in setup.text_content()
    assert setup.locator('a[download]').get_attribute('href')=='/api/extension/chrome.zip'
    code=link.get_attribute('href')
    video='https://www.youtube.com/watch?v=dgs9UzfB6Ao&list=R%2BX#paper'
    site=page.context.new_page()
    site.route('**/*',lambda route:route.fulfill(content_type='text/html',body="""
        <title>(556) Learning &amp; control - YouTube</title><video></video>
        <pre>Highlight &amp; quote
Second line https://example.org/path</pre>"""))
    site.goto(video)
    # Headless Chromium can ignore popup coordinates. Check the actual request
    # made by the generated bookmarklet, then let Chromium open the real picker.
    site.evaluate("""()=>{
      const original=window.open;
      window.open=(url,target,options)=>{
        window.placement=Object.fromEntries(options.split(',').map(part=>part.split('=')));
        if(window.probe) return;
        return original.call(window,url,target,options);
      };
      window.probe=true;
    }""")
    site.evaluate('(code)=>location.href=code',code)
    site.wait_for_function("window.placement!==undefined")
    assert site.evaluate("""()=>{
      const {left,top,width,height}=placement;
      return Math.abs(left-(screenX+(outerWidth-width)/2))<=1 &&
        Math.abs(top-(screenY+(outerHeight-height)/2))<=1;
    }""")
    site.evaluate("""()=>{
      const pre=document.querySelector('pre');
      pre.style.cssText='position:absolute;right:15px;bottom:15px;margin:0';
      getSelection().selectAllChildren(pre);
      window.placement=null;
    }""")
    site.evaluate('(code)=>location.href=code',code)
    site.wait_for_function("window.placement!==null")
    assert site.evaluate("""()=>{
      const {left,top,width,height}=placement;
      const r=Array.from(getSelection().getRangeAt(0).getClientRects()).at(-1);
      return +left>=0 && Number(left)+Number(width)<r.left && Number(top)+Number(height)<=screen.availHeight;
    }""")
    site.evaluate("""()=>{
      window.probe=false;
      document.querySelector('pre').style.cssText='position:absolute;left:100px;top:480px;margin:0';
      document.querySelector('video').currentTime=194.9;
      getSelection().selectAllChildren(document.querySelector('pre'))
    }""")
    def open_clip():
        with page.context.expect_page(timeout=4000) as popup:
            site.evaluate('(code)=>location.href=code',code)
        child=popup.value
        child.set_default_timeout(4500)
        child.on('pageerror',lambda err:print(err))
        child.wait_for_selector('#quick')
        assert child.url==url+'/clip' and child.evaluate('window.opener===null')
        assert child.input_value('#headline')=='Learning & control'
        assert child.input_value('#annotation').startswith('Highlight & quote\nSecond line')
        assert '03:14' in child.inner_text('#moment')
        assert child.locator('.bookmark-icon:visible').all_inner_texts()==['✅','🔖','📥','📝']
        assert child.evaluate('document.documentElement.scrollWidth<=innerWidth && document.documentElement.scrollHeight<=innerHeight')
        return child
    child=open_clip()
    assert site.evaluate("""()=>{
      const {left,top,width,height}=placement;
      const r=Array.from(getSelection().getRangeAt(0).getClientRects()).at(-1);
      return Math.abs(left-(screenX+(outerWidth-innerWidth)/2+r.right+12))<=1 &&
        +top>=0 && +top<r.bottom && Number(left)+Number(width)<=screen.availWidth &&
        Number(top)+Number(height)<=screen.availHeight;
    }""")
    child.check('#resume')
    if os.getenv('ULTRA_SHOTS'):
        child.screenshot(path='/tmp/webclip.png')
    child.click('[data-place=reading]')
    child.wait_for_selector('body.saved')
    child.close()
    db=lambda:page.context.request.get(url+'/api/db').json()
    row=next(l for l in db()['links'] if 'dgs9UzfB6Ao' in l['url'])
    assert row['title']=='Learning & control' and 't=194s' in row['url']
    assert row['description'].endswith('https://example.org/path')
    child=open_clip()
    child.check('#resume')
    child.fill('#annotation','Another quote')
    child.click('[data-place=reading]')
    child.get_by_text('Already in Reading',exact=False).wait_for()
    assert child.input_value('#annotation')=='Another quote'
    child.click('[data-place=note]')
    child.wait_for_selector('body.saved')
    assert 'Study note created' in child.inner_text('#status')
    child.close()
    original=next(n for n in db()['notes'] if 'Another quote' in n['content'] and 't=194s' in n['content'])
    child=open_clip()
    child.fill('#annotation','New observation\nSecond line')
    child.click('[data-place=note]')
    child.wait_for_selector('body.saved')
    assert 'Added to Study note' in child.inner_text('#status')
    child.close()
    study=[n for n in db()['notes'] if 'dgs9UzfB6Ao' in n.get('studyUrl','')]
    assert len(study)==1 and study[0]['id']==original['id']
    assert study[0]['content'].startswith(original['content']) and study[0]['content'].endswith('New observation\nSecond line')
    # An open editor saving pre-highlight text should keep both edits.
    original.update(content=original['content']+'\nMy edit',updatedAt='2090-01-01T00:00:00.000Z')
    response=page.context.request.post(url+'/api/db',data={'notes':[original]},headers={'X-Requested-With':'XMLHttpRequest'})
    assert response.ok and response.json()['rebasedPages']==[original['id']]
    merged=next(n for n in db()['notes'] if n['id']==original['id'])
    assert 'My edit' in merged['content'] and merged['content'].count('New observation')==1

    # Use ordinary paste events from Chromium's clipboard. The bookmarklet
    # works on private HTTP origins even without the async Clipboard API.
    child=open_clip()
    page.context.grant_permissions(['clipboard-read','clipboard-write'])
    child.evaluate("""()=>{
      const clipboard=navigator.clipboard;
      window.sampleClipboard=clipboard;
      window.writeSample=text=>clipboard.writeText(text);
      Object.defineProperty(navigator,'clipboard',{value:undefined});
    }""")
    def paste(text):
        child.evaluate('text=>writeSample(text)',text)
        child.keyboard.press('Control+v')
    if os.getenv('PASTE_SHOTS'):
        child.screenshot(path='/tmp/paste-home.png')
    child.click('#pasteSession')
    child.wait_for_selector('#target:enabled')
    child.select_option('#target','@new')
    child.click('#beginPastes')
    assert child.is_visible('#studyTitle') and 'title' in child.inner_text('#status')
    child.fill('#studyTitle','Diffusion Policy · Reading notes')
    assert not child.inner_text('#status')
    if os.getenv('PASTE_SHOTS'):
        child.screenshot(path='/tmp/paste-setup.png')
    child.press('#studyTitle','Enter')
    assert child.is_hidden('#readOnce')
    paste('First passage\nAnother line')
    child.get_by_text('1 highlight saved',exact=False).wait_for()
    assert child.evaluate("document.activeElement.id==='passage'")
    def lose_reply(route):
        assert route.fetch().ok
        route.abort()
    child.route('**/api/capture',lose_reply,times=1)
    paste('Second passage')
    child.wait_for_selector('#retry:visible')
    assert child.input_value('#passage')=='Second passage'
    child.click('#retry')
    child.get_by_text('2 highlights saved',exact=False).wait_for()
    paste('Third passage')
    child.get_by_text('3 highlights saved',exact=False).wait_for()
    if os.getenv('PASTE_SHOTS'):
        child.screenshot(path='/tmp/paste-live.png')
    book=[n for n in db()['notes'] if n['title']=='Diffusion Policy · Reading notes']
    assert len(book)==1 and not book[0].get('studyUrl')
    assert book[0]['content']=='First passage\nAnother line\n\n---\n\nSecond passage\n\n---\n\nThird passage'
    copy_rich(child)
    child.keyboard.press('Control+v')
    child.get_by_text('4 highlights saved',exact=False).wait_for()
    paste('def predict(x):\n    return x * 2')
    child.get_by_text('5 highlights saved',exact=False).wait_for()
    paste(r'\[\frac{1}{2}x^2\]')
    child.get_by_text('6 highlights saved',exact=False).wait_for()
    child.route('**/api/capture',lose_reply,times=1)
    copy_figure(child,'ROBOT LEARNING')
    child.keyboard.press('Control+v')
    child.wait_for_selector('#retry:visible',timeout=12000)
    child.click('#retry')
    child.get_by_text('7 highlights saved',exact=False).wait_for(timeout=12000)
    body=next(n for n in db()['notes'] if n['id']==book[0]['id'])['content']
    assert body.count('![Study image]')==1 and 'base64' not in body
    if os.getenv('EXPECT_OCR'):
        assert 'ROBOT LEARNING' in body,body
    rendered=page.evaluate("""md=>{
      const t=document.createElement('template');
      t.innerHTML=markdownToHtml(md);
      const root=t.content;
      return [root.querySelector('h2')?.textContent,root.querySelector('strong')?.textContent,
        root.querySelector('em')?.textContent,root.querySelector('a')?.href,
        root.querySelectorAll('li').length,root.querySelector('tbody td')?.textContent,
        !!root.querySelector('pre .language-python'),!!root.querySelector('.katex-display'),
        root.querySelector('img')?.getAttribute('src')];
    }""",body)
    assert rendered[:-1]==['Results','Baseline','loss','https://example.org/data',2,'Ultra',True,True],(rendered,body)
    assert rendered[-1].startswith('/api/attachments/')
    attachment=page.context.request.get(url+rendered[-1])
    assert attachment.ok and attachment.headers['content-type']=='image/png'
    assert not page.context.request.get(url+'/renderer/marked/package.json').ok
    assert child.evaluate(r"""()=>{
      const bad='<p><a href="javascript:bad()">Test</a><img src="https://bad.invalid/test" onerror="bad()"><script>oops</script></p>';
      return StudyClipboard.rich(bad,'Test')==='Test' &&
        StudyClipboard.plain('A\tB\n1\t2')==='| A | B |\n| --- | --- |\n| 1 | 2 |' &&
        StudyClipboard.rich('<math><annotation encoding="application/x-tex">x^2</annotation></math>','x2')==='$x^2$';
    }""")
    assert child.evaluate(r"""()=>{
      const p=document.createElement('p');
      p.innerHTML='<strong>Source</strong> <a href="/experiment">Experiment</a>';
      document.body.append(p);
      getSelection().selectAllChildren(p);
      const page=studyClipboard(true);
      p.remove();
      return page.markdown==='**Source** [Experiment]('+location.origin+'/experiment)' &&
        StudyClipboard.plain('x = \\frac{a}{b}')==='$$\nx = \\frac{a}{b}\n$$';
    }""")
    child.click('#changeNote')
    assert child.input_value('#target')==book[0]['id']
    child.select_option('#target','@page')
    child.click('#beginPastes')
    paste('Fourth passage from the original page')
    child.get_by_text('1 highlight saved',exact=False).wait_for()
    assert next(n for n in db()['notes'] if n['id']==original['id'])['content'].endswith('Fourth passage from the original page')
    child.click('#changeNote')
    child.click('#backToPage')
    assert child.input_value('#annotation').startswith('Highlight & quote\nSecond line')
    child.close()
    site.close()

    signed_out=page.context.browser.new_context(viewport={'width':320,'height':600})
    clip=signed_out.new_page()
    clip.goto(url+'/clip#clip='+quote(json.dumps(dict(url=video,title='Paper',selection='A & B'))))
    clip.fill('[name=password]','temporary-fixture')
    clip.press('[name=password]','Enter')
    clip.wait_for_selector('#quick',timeout=5000)
    assert clip.input_value('#annotation')=='A & B'
    assert clip.evaluate('document.documentElement.scrollWidth<=innerWidth')
    signed_out.close()

    direct=page.context.browser.new_context(viewport={'width':320,'height':600},permissions=['clipboard-read','clipboard-write'])
    panel=direct.new_page()
    panel.set_default_timeout(5500)
    panel.goto(url+'/clip')
    panel.fill('[name=password]','temporary-fixture')
    panel.press('[name=password]','Enter')
    panel.wait_for_selector('#target:enabled')
    assert panel.is_hidden('#quick') and panel.is_hidden('#backToPage')
    assert panel.evaluate('document.documentElement.scrollWidth<=innerWidth')
    panel.select_option('#target',book[0]['id'])
    panel.click('#beginPastes')
    panel.evaluate("navigator.clipboard.writeText('From another app')")
    panel.click('#readOnce')
    panel.get_by_text('1 highlight saved',exact=False).wait_for()
    assert next(n for n in db()['notes'] if n['id']==book[0]['id'])['content'].endswith('From another app')
    direct.close()
    print('Bookmarklet paste sessions passed')


def check_extension(browser,url):
    # Simulate only Chrome APIs. Run the shipped HTML, popup, settings and
    # worker code against the password-protected server with and without a session.
    profile=browser.new_context(viewport={'width':396,'height':600},color_scheme='dark')
    profile.set_default_timeout(5000)
    ext=root/'chrome-extension-agent-capture'
    def serve(route):
        file=ext/route.request.url.split('/')[-1]
        if file.name=='popup.js':
            source=file.read_text().replace("location.protocol==='chrome-extension:'","true")
            return route.fulfill(content_type='text/javascript',body=source)
        return route.fulfill(path=file)
    profile.route(url+'/fixture/*',serve)
    profile.add_init_script("""
      let listener, changed;
      window.commands=[];
      window.feedbackLog={};
      chrome.runtime={
        getManifest:()=>({}),
        onInstalled:{addListener(fn){window.install=fn}},
        onMessage:{addListener(fn){listener=fn}},
        sendMessage:m=>new Promise(resolve=>listener(m,{},resolve))
      };
      chrome.storage={onChanged:{addListener(fn){changed=fn}},local:{
        get:async()=>JSON.parse(localStorage.getItem('settings')||'{}'),
        set:async cfg=>{
          localStorage.setItem('settings',JSON.stringify(cfg));
          changed({un_token:{newValue:cfg.un_token}},'local');
        }
      }};
      chrome.permissions={request:async p=>p.origins[0]==='http://127.0.0.1/*'};
      chrome.contextMenus={
        onClicked:{addListener(fn){window.menuClick=fn}},
        removeAll(cb){window.commands=[];cb()},
        create(command){commands.push(command)}
      };
      chrome.action={
        setBadgeText({tabId,text}){feedbackLog.tabId=tabId;feedbackLog.badge=text},
        setBadgeBackgroundColor(){},
        setTitle({title}){feedbackLog.title=title}
      };
      chrome.tabs={query:async()=>[{id:1}]};
      chrome.scripting={executeScript:async()=>[{result:{
        title:'From Chrome',url:'https://example.org/test-article?one=2&three=4',selection:'First quote'
      }}]};
    """+"(function(){"+(ext/'background.js').read_text().replace("importScripts('study-clipboard.js');",
        (ext/'study-clipboard.js').read_text())+"\n})();")
    settings=profile.new_page()
    settings.goto(url+'/fixture/options.html')
    settings.evaluate('()=>install()')
    commands=settings.evaluate('commands')
    assert len(commands)==1 and commands[0]['title']=='Save highlight to Study note'
    assert commands[0]['contexts']==['selection']
    assert settings.input_value('#defaultKind')=='off'
    study=commands[0]['id']
    address='https://example.org/test-article?one=2&three=4'
    requests=[]
    settings.on('request',lambda r:requests.append(r) if '/api/' in r.url else None)

    def right_click(text,source=address,command=study):
        info=dict(selectionText=text,menuItemId=command,linkUrl='https://example.org/unrelated')
        if source:
            info['pageUrl']=source
        return settings.evaluate("""async info=>{
          window.feedbackLog={};
          await menuClick(info,{id:42,title:'From Chrome',url:'https://example.org/fallback'});
          return feedbackLog;
        }""",info)

    assert right_click('No server')['badge']=='!'
    assert right_click('   ')=={}
    assert right_click('Private','file:///local.pdf')['badge']=='!'
    assert right_click('Hidden','https://user:password@example.org/x')['badge']=='!'
    assert not requests
    settings.fill('#host',url)
    settings.click('#save')
    settings.get_by_text('Saved.',exact=True).wait_for()
    assert right_click('Signed out')['badge']=='IN'
    assert len(profile.pages)==1
    assert requests[-1].url==url+'/api/capture' and 'authorization' not in requests[-1].headers
    settings.fill('#token','wrong')
    settings.click('#save')
    settings.get_by_text('Saved.',exact=True).wait_for()
    settings.click('#test')
    settings.get_by_text('Rejected',exact=False).wait_for()
    settings.fill('#token','temporary-agent')
    settings.click('#save')
    settings.get_by_text('Saved.',exact=True).wait_for()
    settings.click('#test')
    settings.get_by_text('Connected to UltraNote.',exact=True).wait_for()

    def open_popup():
        popup=profile.new_page()
        popup.goto(url+'/fixture/popup.html')
        popup.wait_for_selector('#quick')
        assert popup.input_value('#headline')=='From Chrome'
        assert popup.input_value('#annotation')=='First quote'
        assert popup.evaluate('document.documentElement.scrollWidth<=innerWidth')
        assert popup.is_visible('#studySession')
        return popup
    launch=open_popup()
    launch.evaluate("""()=>{
        chrome.runtime.getURL=name=>location.origin+'/fixture/'+name;
        chrome.runtime.getContexts=async()=>[];
        chrome.windows={create:async opts=>window.created=opts};
        window.close=()=>{};
    }""")
    launch.click('#studySession')
    launch.wait_for_function("window.created?.url.endsWith('/session.html')")
    launch.close()
    popup=open_popup()
    if os.getenv('ULTRA_SHOTS'):
        popup.screenshot(path='/tmp/extpreview.png')
    popup.fill('#annotation','A draft survives sign-in')
    popup.click('[data-place=today]')
    popup.wait_for_selector('#login')
    assert popup.get_attribute('#login','href').startswith(url+'/clip#clip=')
    assert 'draft' in popup.get_attribute('#login','href')
    popup.close()
    profile.request.post(url+'/login',form={'password':'temporary-fixture'})
    settings.fill('#token','')
    settings.click('#save')
    settings.wait_for_function("!JSON.parse(localStorage.settings).un_token")
    result=right_click('First from right-click\nLine two')
    assert result['tabId']==42 and result['badge']=='✓' and 'created' in result['title']
    assert len(profile.pages)==1
    first=requests[-1].post_data_json
    assert first['dest']=='note' and first['clip']['url']==address
    assert first['clip']['title']=='From Chrome'
    assert 'authorization' not in requests[-1].headers
    for text,message in [('Highlight one','Added to Study note'),('Highlight two','Added to Study note')]:
        popup=open_popup()
        popup.fill('#annotation',text)
        popup.click('[data-place=note]')
        popup.wait_for_selector('body.saved')
        assert message in popup.inner_text('#status')
        popup.close()
    settings.fill('#token','temporary-agent')
    settings.select_option('#defaultKind','idea')
    settings.click('#save')
    settings.wait_for_function('commands.length===2')
    assert 'Added' in right_click('Third from menu',address+'#conclusion')['title']
    assert 'authorization' not in requests[-1].headers
    assert first['requestId']!=requests[-1].post_data_json['requestId']
    assert right_click('Tab fallback',None)['badge']=='✓'
    assert requests[-1].post_data_json['clip']['url']=='https://example.org/fallback'
    assert right_click('Text only',command=settings.evaluate('commands[1].id'))['badge']=='✓'
    assert requests[-1].url==url+'/api/agent/capture'
    assert requests[-1].post_data_json=={'kind':'idea','content':'Text only'}
    settings.select_option('#defaultKind','off')
    settings.click('#save')
    settings.wait_for_function('commands.length===1')
    assert settings.evaluate('commands[0].id')==study
    assert len(profile.pages)==1
    settings.route('**/api/capture',lambda route:route.abort(),times=1)
    assert 'unconfirmed' in right_click('Offline')['title']
    assert len(profile.pages)==1
    popup=open_popup()
    popup.click('[data-place=today]')
    popup.wait_for_selector('body.saved')
    popup.close()
    popup=open_popup()
    popup.fill('#annotation','A\nB')
    popup.click('[data-place=research]')
    popup.wait_for_selector('body.saved')
    popup.close()
    popup=open_popup()
    popup.click('#toggle')
    popup.select_option('#kind','task')
    popup.fill('#title','Manual task')
    popup.fill('#content','My details')
    popup.click('#send')
    popup.get_by_text('Saved · Manual task').wait_for()
    data=json.loads((temp/'data.json').read_text())
    highlights=[n for n in data['notes'] if n.get('studyUrl','').startswith(address)]
    assert len(highlights)==1 and 'study' in highlights[0]['tags']
    body=highlights[0]['content']
    assert body.startswith('[From Chrome]('+address+')\n\nFirst from right-click\nLine two')
    assert 'Highlight one' in body and 'Highlight two' in body and body.endswith('Third from menu')
    assert 'Signed out' not in body and 'Offline' not in body
    task=next(t for t in data['tasks'] if 'From Chrome' in t['title'])
    assert task['noteId'] and task['description']=='First quote' and address in task['title']
    assert any('From Chrome — A B — '+address in n['content'] for n in data['notes'])
    assert any(t.get('description')=='My details' and t['title']=='Manual task' for t in data['tasks'])
    # Use Chromium's own clipboard in the isolated test profile. Simulate the
    # extension-only window and tab APIs, never the server or saved notes.
    profile.grant_permissions(['clipboard-read','clipboard-write'])
    panel=profile.new_page()
    panel.set_viewport_size({'width':370,'height':540})
    panel.on('pageerror',lambda error:print(error))
    panel.add_init_script("""
      window.web=false;
      window.granted=true;
      window.scopes=[];
      chrome.permissions={request:async p=>{scopes.push(p.permissions);return granted}};
      chrome.windows={getLastFocused:async()=>({id:42,focused:web})};
      chrome.tabs={query:async()=>[{title:'Changed tab title',url:'https://example.org/test-article?one=2&three=4#methods'}]};
    """)
    panel.goto(url+'/fixture/session.html')
    panel.wait_for_selector('#start:enabled')
    available=profile.request.get(url+'/api/study-notes').json()['notes']
    assert available and all('content' not in n and 'attachments' not in n for n in available)
    assert panel.evaluate('document.documentElement.scrollWidth<=innerWidth')
    if os.getenv('COPY_SHOTS'):
        panel.screenshot(path='/tmp/session-idle.png',full_page=True)
    def copy(text):
        panel.evaluate('text=>navigator.clipboard.writeText(text)',text)
    copy('Existing clipboard ignored')
    panel.evaluate('window.granted=false')
    panel.click('#start')
    assert panel.inner_text('#state')=='Off'
    panel.evaluate('window.granted=true')
    panel.select_option('#target','@new')
    panel.fill('#studyTitle','Lab notebook excerpts')
    panel.click('#start')
    panel.wait_for_selector('body.live')
    panel.wait_for_timeout(550)
    assert panel.inner_text('#count')=='0 saved'
    copy('From a desktop book')
    panel.get_by_text('1 saved',exact=True).wait_for()
    if os.getenv('COPY_SHOTS'):
        panel.screenshot(path='/tmp/session-live.png',full_page=True)
    copy('Another book excerpt')
    panel.get_by_text('2 saved',exact=True).wait_for()
    panel.evaluate('window.web=true')
    copy('Web copy from methods')
    panel.get_by_text('3 saved',exact=True).wait_for()
    panel.evaluate('window.web=false')
    copy('123456')
    panel.get_by_text('Skipped a long',exact=False).wait_for()
    panel.click('#pause')
    copy('Copied while paused')
    panel.click('#pause')
    panel.wait_for_selector('body.live')
    panel.wait_for_timeout(550)
    assert panel.inner_text('#count')=='3 saved'
    def lost(route):
        assert route.fetch().ok
        route.abort()
    panel.route('**/api/capture',lost,times=1)
    copy('Lost reply')
    panel.wait_for_selector('#retry:visible')
    assert panel.inner_text('#state')=='Paused'
    panel.click('#retry')
    panel.get_by_text('4 saved',exact=True).wait_for()
    panel.click('#stop')
    panel.select_option('#target',highlights[0]['id'])
    copy('Choose a specific note')
    panel.click('#once')
    panel.wait_for_function("document.querySelector('#status').textContent.includes('Saved')")
    assert panel.evaluate('scopes.at(-1)')==['clipboardRead']
    # The extension continues the exact note created by the bookmarklet,
    # including Chrome sources when the user opts in.
    bookmark=next(n for n in available if n['title']=='Diffusion Policy · Reading notes')
    panel.select_option('#target',bookmark['id'])
    panel.check('#pin')
    panel.click('#start')
    panel.wait_for_selector('body.live')
    panel.evaluate('window.web=true')
    copy_rich(panel)
    panel.get_by_text('1 saved',exact=True).wait_for()
    panel.evaluate('window.web=false')
    copy_figure(panel,'POLICY NETWORK')
    panel.get_by_text('2 saved',exact=True).wait_for(timeout=12000)
    copy('const steps = 42;')
    panel.get_by_text('3 saved',exact=True).wait_for()
    copy('$$x^2$$')
    panel.get_by_text('4 saved',exact=True).wait_for()
    panel.click('#stop')
    books=[n for n in profile.request.get(url+'/api/db').json()['notes'] if n['title']==bookmark['title']]
    assert len(books)==1 and books[0]['id']==bookmark['id']
    content=books[0]['content']
    assert content.count('![Study image]')==2 and content.count('**Baseline**')==2
    assert content.count('| Ultra | 85 |')==2 and address in content and '```javascript' in content
    assert content.endswith('$$\nx^2\n$$')
    if os.getenv('EXPECT_OCR'):
        assert 'POLICY NETWORK' in content,content
    panel.uncheck('#pin')
    panel.select_option('#target',highlights[0]['id'])
    # Model the extension paste event path when the async Clipboard API
    # refuses to read from an unfocused document.
    panel.evaluate("""()=>{
        navigator.clipboard.read=async()=>{throw new DOMException('No focus','NotAllowedError')};
        navigator.clipboard.readText=async()=>{throw Error('No focus')};
        document.execCommand=action=>{
          if(action!=='paste') return false;
          const data=new DataTransfer();
          data.setData('text/plain',window.testCopy);
          document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data}));
          return true;
        };
        window.testCopy='Before session';
    }""")
    panel.click('#start')
    panel.wait_for_selector('body.live')
    panel.evaluate("window.testCopy='From a desktop editor'")
    panel.get_by_text('1 saved',exact=True).wait_for()
    assert panel.input_value('#paste')==''
    panel.evaluate("Date.now=()=>new Date().getTime()+16*60000")
    panel.wait_for_selector('#start:enabled')
    assert 'Session ended' in panel.inner_text('#status')
    panel.close()
    notes=profile.request.get(url+'/api/db').json()['notes']
    book=[n for n in notes if n['title']=='Lab notebook excerpts']
    assert len(book)==1
    assert book[0]['content']=='From a desktop book\n\n---\n\nAnother book excerpt\n\n---\n\nLost reply'
    web=next(n for n in notes if n['id']==highlights[0]['id'])
    assert 'Web copy from methods' in web['content'] and 'Choose a specific note' in web['content']
    assert web['content'].endswith('From a desktop editor')
    assert not any('Copied while paused' in n.get('content','') for n in notes)
    print('Copy session passed')
    # Drive the shipped editor with temporary per-profile Chrome session storage.
    profile.add_init_script("""
      chrome.storage.session={
        get:async k=>({[k]:JSON.parse(localStorage.getItem(k)||'null')}),
        set:async obj=>Object.entries(obj).forEach(([k,v])=>localStorage.setItem(k,JSON.stringify(v))),
        remove:async k=>localStorage.removeItem(k)
      };
      chrome.runtime.getURL=name=>location.origin+'/fixture/'+name;
      chrome.windows={create:async opts=>window.created=opts};
      window.close=()=>{};
    """)
    write=open_popup()
    write.fill('#annotation','An interrupted draft')
    write.wait_for_function("document.querySelector('#draftInfo').textContent.includes('session')")
    write.reload()
    write.wait_for_selector('#quick')
    assert write.input_value('#annotation')=='An interrupted draft'
    write.click('#blank')
    assert not write.is_checked('#includeLink')
    write.fill('#newNote','Lecture notebook')
    write.uncheck('#includeLink')
    write.click('#detach')
    write.wait_for_function('!!window.created')
    link=write.evaluate('created.url')
    assert 'interrupted' not in link
    write.goto(link)
    write.reload()
    write.wait_for_selector('body.writer')
    assert write.input_value('#annotation')=='An interrupted draft'
    assert not write.is_checked('#includeLink')
    write.press('#annotation','Control+Enter')
    write.wait_for_selector('#trail')
    write.click('#trail summary')
    assert 'interrupted' in write.inner_text('#entries')
    assert write.input_value('#annotation')==''
    write.fill('#annotation','Second observation')
    def lose_writer_reply(route):
        assert route.fetch().ok
        route.abort()
    write.route('**/api/capture',lose_writer_reply,times=1)
    write.click('[data-place=note]')
    write.wait_for_selector('#retry')
    write.reload()
    write.wait_for_selector('#retry')
    write.click('#retry')
    write.wait_for_function("document.querySelector('#annotation').value===''")
    write.click('#insert')
    write.wait_for_function("document.querySelector('#annotation').value==='First quote'")
    write.click('[data-place=note]')
    write.wait_for_function("document.querySelector('#annotation').value===''")
    stored=profile.request.get(url+'/api/db').json()['notes']
    found=[n for n in stored if n['title']=='Lecture notebook']
    assert len(found)==1 and found[0]['content']=='An interrupted draft\n\n---\n\nSecond observation\n\n---\n\nFirst quote'
    profile.grant_permissions(['clipboard-read','clipboard-write'])
    write.focus('#annotation')
    copy_figure(write,'PINNED NOTES')
    write.keyboard.press('Control+v')
    write.wait_for_selector('#figure')
    write.fill('#annotation','Annotated diagram')
    write.click('[data-place=note]')
    write.wait_for_selector('#figure',state='hidden',timeout=15000)
    records=profile.request.get(url+'/api/db').json()['notes']
    entry=next(n for n in records if n['id']==found[0]['id'])
    assert 'Annotated diagram' in entry['content'] and entry['content'].count('![Study image]')==1
    write.close()
    manual=open_popup()
    manual.click('#toggle')
    manual.fill('#content','Advanced draft')
    manual.reload()
    manual.wait_for_selector('#studySession')
    manual.click('#toggle')
    assert manual.input_value('#content')=='Advanced draft'
    manual.close()
    blank=profile.new_page()
    blank.add_init_script("chrome.tabs.query=async()=>[{id:7,url:'chrome://settings'}];chrome.scripting.executeScript=async()=>{throw Error()}")
    blank.goto(url+'/fixture/popup.html')
    blank.wait_for_selector('#quick')
    assert not blank.is_visible('#manual') and not blank.is_visible('[data-place=today]')
    blank.fill('#annotation','From a restricted page')
    blank.click('[data-place=note]')
    blank.wait_for_selector('body.saved')
    blank.close()
    video=profile.new_page()
    video.add_init_script('''chrome.scripting.executeScript=async()=>[{result:{
      url:'https://www.youtube.com/watch?v=WriterTest1',title:'(556) Workshop - YouTube',
      seconds:window.position||7,selection:''}}]''')
    video.goto(url+'/fixture/popup.html')
    video.wait_for_selector('#quick')
    assert video.input_value('#headline')=='Workshop'
    video.evaluate('window.position=73')
    video.click('#stamp')
    video.wait_for_selector('#resume:checked')
    assert '01:13' in video.inner_text('#moment')
    video.fill('#annotation','Timestamped thought')
    video.click('[data-place=note]')
    video.wait_for_selector('body.saved')
    records=profile.request.get(url+'/api/db').json()['notes']
    assert any('t=73s' in n['content'] and 'Timestamped thought' in n['content'] for n in records)
    video.close()
    print('Standalone writer passed')

    profile.close()


def check_source_notes(page,go,save,url):
    page.set_viewport_size({'width':1360,'height':900})
    go('today')
    address='https://www.youtube.com/watch?v=dgs9UzfB6Ax&t=210s'
    page.fill('#taskTitle','Coding Agents for Generalized Task and Motion Planning — '+address)
    page.press('#taskTitle','Enter')
    chip=page.locator('#taskList .web-ref').filter(has=page.locator('a[href="'+address+'"]'))
    def pages():
        return [n for n in page.context.request.get(url+'/api/db').json()['notes'] if n.get('sourceUrl')==address]
    def show_task():
        if not chip.first.is_visible():
            page.click('.compact-controls[aria-label="daily tasks"] [data-all]')
        chip.first.evaluate("el=>el.scrollIntoView({block:'center'})")
    def opened():
        page.wait_for_selector('#sourceText:enabled')
    def done():
        page.click('#sourceNotes [data-close]')
        page.wait_for_selector('#sourceNotes',state='detached')
    chip.locator('.source-open').click()
    opened()
    done()
    assert not pages()
    chip.locator('.source-open').click()
    opened()
    text='Compare the planner with a scripted baseline'
    page.fill('#sourceText',text)
    page.wait_for_function("document.querySelector('#sourceNotes [role=status]').textContent==='Saved'")
    assert len(pages())==1
    page_id=pages()[0]['id']
    page.click('#sourceNotes [data-toggle=time]')
    page.fill('#sourceNotes [name=stamp]','08:45')
    page.click('#sourceNotes [data-extra=time] button')
    page.press('#sourceText','Control+s')
    page.wait_for_function("document.querySelector('#sourceNotes [role=status]').textContent==='Saved'")
    assert 't=525s' in pages()[0]['content']
    page.click('#sourceNotes [data-preview]')
    assert page.locator('#sourceNotes [data-rendered] a').first.get_attribute('href').endswith('t=525s')
    page.click('#sourceNotes [data-read-focus]')
    assert not page.is_visible('#sourceNotes .sn-actions')
    assert page.is_visible('#sourceNotes [data-rendered] a')
    page.keyboard.press('Escape')
    page.wait_for_selector('#sourceNotes .sn-actions')
    page.click('#sourceNotes [data-preview]')
    assert text in page.input_value('#sourceText')
    if os.getenv('ULTRA_SHOTS'): page.screenshot(path='/tmp/src-wide.png')
    page.locator('#sourceText').evaluate('(el,n)=>el.setSelectionRange(0,n)',len(text))
    page.click('#sourceNotes [data-kind=Quote]')
    assert page.input_value('#insightCapture [name=entry]')==text
    assert page.input_value('#insightCapture [name=source]')==address
    page.click('#insightCapture [type=submit]')
    page.wait_for_selector('#insightCapture',state='detached')
    page.click('#sourceNotes [data-toggle=task]')
    page.fill('#sourceNotes [name=followup]','Test a new planner')
    page.click('#sourceNotes [data-extra=task] button')
    page.wait_for_function("document.querySelector('#sourceNotes [role=status]').textContent==='Follow-up added'")
    done()
    assert not chip.first.locator('xpath=ancestor::label/input').is_checked()
    assert page.evaluate("db.tasks.some(t=>t.title.includes('Test a new planner'))")
    save()
    go('links')
    page.fill('#linksFilter','scripted baseline')
    page.click('#otherSourceNotes button')
    opened()
    assert text in page.input_value('#sourceText')
    page.click('#sourceNotes [data-toggle=more]')
    page.click('#sourceNotes [data-reading-save]')
    page.wait_for_function("document.querySelector('#sourceNotes [role=status]').textContent==='Saved to Reading'")
    done()
    page.set_viewport_size({'width':375,'height':812})
    page.click('#linksList [data-source-notes]')
    opened()
    assert text in page.input_value('#sourceText')
    assert page.evaluate("document.querySelector('#sourceNotes').scrollWidth<=innerWidth")
    if os.getenv('ULTRA_SHOTS'): page.screenshot(path='/tmp/src-phone.png')
    page.fill('#sourceText',text+' with ablations')
    done()
    assert len(pages())==1 and pages()[0]['id']==page_id
    if os.getenv('ULTRA_SHOTS'): page.screenshot(path='/tmp/src-reading.png')
    page.set_viewport_size({'width':1360,'height':900})
    go('today')
    page.reload()
    page.wait_for_selector('.agenda')
    show_task()
    chip.first.locator('.source-open').click()
    opened()
    assert page.input_value('#sourceText')==text+' with ablations'
    page.evaluate("db.settings.noteViewMode='edit'")
    page.click('#sourceNotes [data-notebook]')
    assert page.input_value('#pgContent')==text+' with ablations'
    assert page.locator('.book-tools a').get_attribute('href')==address
    page.fill('#pgContent','A result from the notebook editor')
    page.click('#pgSave')
    save()
    go('today')
    show_task()
    chip.first.locator('.source-open').click()
    opened()
    assert page.input_value('#sourceText')=='A result from the notebook editor'
    page.click('#sourceNotes [data-toggle=more]')
    page.click('#sourceNotes [data-ask]')
    page.wait_for_selector('#excerpts .ask-row')
    assert 'A result from the notebook editor' in page.text_content('#excerpts')
    assert 'Summarize' in page.input_value('#question')
    go('links')
    page.fill('#linksFilter','dgs9UzfB6Ax')
    page.click('#linksList [data-source-notes]')
    opened()
    assert page.request.post(url+'/api/source-notes',data={'action':'open','url':address}).status==403
    other=page.evaluate("""async url=>{
      const p=db.notes.find(n=>n.sourceUrl===url);
      const r=await fetch('/api/source-notes',{method:'POST',
        headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},
        body:JSON.stringify({action:'save',url,base:p.updatedAt,pageId:p.id,content:'From laptop'})});
      return r.ok;
    }""",address)
    assert other
    page.fill('#sourceText','From phone')
    page.click('#sourceNotes [data-save]')
    page.click('#sourceNotes [data-combine]')
    done()
    assert pages()[0]['content']=='From laptop\n\nFrom phone'
    go('today')
    page.set_viewport_size({'width':320,'height':640})
    show_task()
    if os.getenv('ULTRA_SHOTS'): page.screenshot(path='/tmp/src-today.png')
    chip.first.locator('.source-open').click()
    opened()
    page.click('#sourceNotes [data-toggle=format]')
    assert page.evaluate("document.querySelector('#sourceNotes').scrollWidth<=innerWidth")
    if os.getenv('ULTRA_SHOTS'): page.screenshot(path='/tmp/src-format.png')
    # A lost acknowledgement must not close the sheet or overwrite the draft.
    page.route('**/api/source-notes',lambda req:req.abort(),times=1)
    page.fill('#sourceText','Retry this draft')
    page.click('#sourceNotes [data-close]')
    page.wait_for_selector('#sourceNotes [data-discard]')
    assert page.input_value('#sourceText')=='Retry this draft'
    assert pages()[0]['content'].endswith('From phone')
    page.click('#sourceNotes [data-save]')
    page.wait_for_function("document.querySelector('#sourceNotes [role=status]').textContent==='Saved'")
    assert pages()[0]['content']=='Retry this draft'
    page.click('#sourceNotes [data-toggle=more]')
    page.click('#sourceNotes [data-research]')
    assert address in page.input_value('.rm-textarea')
    page.click('.rm-cancel')
    page.set_viewport_size({'width':1360,'height':900})
    print('Source notes passed')

def check_deep_reader(page,go,url):
    import io
    from reportlab.pdfgen import canvas
    pdf=io.BytesIO()
    c=canvas.Canvas(pdf,pagesize=(550,690))
    for i in [1,2]:
        c.setFont('Helvetica-Bold',10);c.setFillColorRGB(.13,.39,.43)
        c.drawString(48,642,'ROBOT LEARNING     /     TECHNICAL NOTE                                 0'+str(i))
        c.setFillColorRGB(.1,.14,.2)
        c.setFont('Helvetica-Bold',23)
        c.drawString(48,580,'Learning from visual feedback')
        c.setFont('Helvetica',14)
        c.drawString(48,544,'A camera records each motion during the demonstration.')
        c.drawString(48,518,'The reward model evaluates the recorded actions.')
        for j,text in enumerate(['Camera','Reward','Policy']):
            c.setFillColorRGB(.86,.94,.94)
            c.roundRect(48+j*158,382,128,66,10,fill=1,stroke=0)
            c.setFillColorRGB(.10,.33,.36)
            c.setFont('Helvetica-Bold',15)
            c.drawCentredString(112+j*158,409,text)
            if j<2:c.line(177+j*158,415,205+j*158,415)
        c.setFont('Helvetica-Oblique',11)
        c.drawString(48,350,'Figure 1. Signals available to the policy trainer.')
        c.showPage()
    c.save()
    go('today')
    page.reload()
    page.wait_for_selector('.agenda')
    page.set_viewport_size({'width':1350,'height':820})
    go('library')
    page.set_input_files('#importPaper',{'name':'Visual feedback for robot learning.pdf','mimeType':'application/pdf','buffer':pdf.getvalue()})
    page.click('dialog[open] [data-close]')
    page.fill('#libraryQuery','Visual feedback for robot learning')
    row=page.locator('#sources [data-source]').filter(has_text='Visual feedback for robot learning').first
    id=row.get_attribute('data-source')
    row.locator('[data-deep]').click()
    reader=page.locator('#deepReader')
    def btn(target): return reader.locator('[data-'+target+']')
    def wait_page(number):
        page.wait_for_function('n=>document.querySelector("#deepReader [data-number]")?.value===String(n)&&document.querySelector(".dr-textLayer span")&&document.querySelector("#deepReader [data-pdf-message]").textContent===""',arg=number,timeout=12000)
    wait_page(1)
    btn('next').click()
    wait_page(2)
    def select():
        page.evaluate("""()=>{
          const span=[...document.querySelectorAll('.dr-textLayer span')].find(el=>el.textContent.startsWith('The reward model'));
          getSelection().selectAllChildren(span);
        }""")
        reader.locator('[data-highlight]:enabled').wait_for()
    select()
    btn('highlight').click()
    reader.locator('[data-marks] i').first.wait_for()
    assert 'recorded actions' in page.input_value('#deepText')
    select()
    btn('explain').click()
    assert 'reward model' in btn('passage').input_value()
    btn('send').click()
    btn('insert').click()
    assert 'The model scores recorded actions. The passage does not specify what makes an action successful.' in page.input_value('#deepText')
    btn('crop').click()
    box=btn('sheet').bounding_box()
    page.mouse.move(box['x']+box['width']*.07,box['y']+box['height']*.32)
    page.mouse.down()
    page.mouse.move(box['x']+box['width']*.93,box['y']+box['height']*.47,steps=7)
    page.mouse.up()
    page.wait_for_function("document.querySelector('#deepText').value.includes('![Study image]')",timeout=13000)
    btn('sources').click()
    address='https://example.org/study-visual'
    btn('link').locator('input').fill(address)
    btn('link').locator('button').click()
    btn('links').locator('a').wait_for()
    btn('tab="write"').click()
    btn('preview').click()
    reader.locator('[data-rendered] img').first.wait_for()
    if os.getenv('READER_SHOTS'): page.screenshot(path='/tmp/reader-desktop.png')
    btn('preview').click()
    api=page.context.request
    def send(path,payload):
        response=api.post(url+path,data=payload,headers={'X-Requested-With':'XMLHttpRequest'})
        assert response.ok,response.text()
        return response.json()
    assert any(n['id']==id for n in api.get(url+'/api/study-notes').json()['notes'])
    assert send('/api/source-notes',dict(action='open',url=address))['page']['id']==id
    page.fill('#deepText',page.input_value('#deepText')+'\nMy interpretation')
    send('/api/capture',dict(requestId='eda1'*8,dest='note',clip=dict(url=address,title='Related project',note='Captured via web')))
    page.press('#deepText','Control+s')
    page.wait_for_function("document.querySelector('#deepText').value.includes('Captured via web')")
    assert 'My interpretation' in page.input_value('#deepText')
    for kind in ['question','experiment','task']:
        btn('action="'+kind+'"').click()
        btn('follow').locator('[name=title]').fill('Visual feedback '+kind)
        btn('follow').locator('button').first.click()
        page.wait_for_selector('#deepText:visible')
    btn('done').click()
    reader.wait_for(state='detached')
    remote=api.get(url+'/api/db').json()
    paper=next(n for n in remote['notes'] if n['id']==id)
    assert paper['reader']['position']['page']==2 and len(paper['annotations'])==1
    assert any(t['title']=='Visual feedback task' for t in remote['tasks'])
    records=api.get(url+'/api/lab').json()['records']
    key=next(r['id'] for r in records if r.get('source')=='note:'+id)
    assert {r['kind'] for r in records if key in r['refs']}=={'question','experiment'}
    page.set_viewport_size({'width':375,'height':750})
    row.locator('[data-deep]').click()
    wait_page(2)
    assert reader.evaluate('d=>d.scrollWidth<=innerWidth')
    if os.getenv('READER_SHOTS'): page.screenshot(path='/tmp/reader-phone.png')
    btn('side="notes"').click()
    assert 'Captured via web' in page.input_value('#deepText')
    assert reader.evaluate('d=>d.scrollWidth<=innerWidth')
    if os.getenv('READER_SHOTS'): page.screenshot(path='/tmp/reader-mobile.png')
    btn('done').click()
    reader.wait_for(state='detached')
    page.set_viewport_size({'width':1360,'height':900})
    go('today')
    page.fill('#taskTitle','Robot learning '+address)
    page.press('#taskTitle','Enter')
    chip=page.locator('#taskList .web-ref').filter(has=page.locator('a[href="'+address+'"]'))
    if not chip.first.is_visible():
        page.click('.compact-controls[aria-label="daily tasks"] [data-all]')
    chip.first.locator('.source-open').click()
    page.wait_for_selector('#sourceText:enabled')
    assert 'Captured via web' in page.input_value('#sourceText')
    page.click('#sourceNotes [data-deep]')
    wait_page(2)
    btn('done').click()
    reader.wait_for(state='detached')
    go('research')
    page.locator('[data-deep-id="'+id+'"]').first.click()
    wait_page(2)
    btn('done').click()
    reader.wait_for(state='detached')
    go('library')
    page.fill('#libraryQuery','Visual feedback for robot learning')
    row.locator('[data-read]').click()
    page.click('#noteDeep')
    wait_page(2)
    page.fill('#deepText',page.input_value('#deepText')+'\nRead through Library')
    btn('done').click()
    reader.wait_for(state='detached')
    assert 'Read through Library' in page.input_value('#contentBox')
    # A phone link with no note can start in Today and still be edited in its notebook.
    go('today')
    project='https://example.org/unseen-project'
    page.fill('#taskTitle','Project site '+project)
    page.press('#taskTitle','Enter')
    site=page.locator('#taskList .web-ref').filter(has=page.locator('a[href="'+project+'"]')).first
    if not site.is_visible():
        page.click('.compact-controls[aria-label="daily tasks"] [data-all]')
    site.locator('.source-open').click()
    page.click('#sourceNotes [data-deep]')
    page.click('#sourceNotes [data-begin]')
    btn('sources').click()
    btn('template').click()
    page.wait_for_function("document.querySelector('#deepText')?.value.includes('## Method')")
    btn('sources').click()
    btn('upload').set_input_files({'name':'project.pdf','mimeType':'application/pdf','buffer':pdf.getvalue()})
    wait_page(1)
    btn('done').click()
    reader.wait_for(state='detached')
    site.locator('.source-open').click()
    page.click('#sourceNotes [data-notebook]')
    page.click('#pgDeep')
    wait_page(1)
    page.fill('#deepText',page.input_value('#deepText')+'\nNotebook evidence')
    page.press('#deepText','Control+s')
    btn('done').click()
    reader.wait_for(state='detached')
    assert 'Notebook evidence' in page.input_value('#pgContent')
    go('links')
    page.fill('#linksFilter','Notebook evidence')
    page.click('#otherSourceNotes button')
    page.click('#sourceNotes [data-deep]')
    wait_page(1)
    assert 'Notebook evidence' in page.input_value('#deepText')
    # Reuse the existing picker while the paper is open. The clipboard has no URL.
    target=send('/api/source-notes',dict(action='open',url=project))['page']['id']
    page.context.grant_permissions(['clipboard-read','clipboard-write'])
    paste=page.context.new_page()
    paste.goto(url+'/clip')
    paste.wait_for_selector('#target:enabled')
    paste.select_option('#target',target)
    paste.click('#beginPastes')
    paste.evaluate("navigator.clipboard.writeText('Evidence from a desktop PDF')")
    paste.keyboard.press('Control+v')
    paste.get_by_text('1 highlight saved',exact=False).wait_for()
    paste.close()
    page.bring_to_front()
    page.wait_for_function("document.querySelector('#deepText').value.includes('Evidence from a desktop PDF')",timeout=12000)
    # A competing rewrite must offer a choice and preserve both versions.
    captured=send('/api/reader',dict(action='open',id=target))['note']
    page.fill('#deepText',page.input_value('#deepText')+'\nLocal draft')
    send('/api/reader',dict(action='save',id=target,before=captured['content'],content='Remote edit\n'+captured['content']))
    page.press('#deepText','Control+s')
    btn('both').click()
    assert all(t in page.input_value('#deepText') for t in ['Remote edit','Local draft'])
    btn('done').click()
    reader.wait_for(state='detached')
    print('Deep reader passed')



def check_day_review(page,go,url):
    go('today')
    page.set_viewport_size({'width':1360,'height':920})
    page.evaluate("""async()=>{
      const day=todayKey(), old=DayPlan.shift(day,-34), yesterday=DayPlan.shift(day,-1);
      const daily=createDailyNoteFor(day);
      for(const [id,title] of [['focus','Measure gripper accuracy'],['robot','Review simulation results'],['paper','[Reward learning](https://example.org/rl-grasp)'],['watch','[Policy demo](https://example.org/robot-demo)'],['later','Reset camera calibration'],['idea','Compare three policies'],['omit','Obsolete plan']]){
        const note=id==='later'?createDailyNoteFor(old):id==='omit'?createDailyNoteFor(yesterday):daily;
        const t=createTask({title,noteId:note.id,description:'Original context'});
        t.id='day-'+id;t.captured=['paper','watch'].includes(id);
      }
      window._tasksCollapsed=window._capturesCollapsed=false;
      await persistDB();render();
    }""")
    def task(name):
        return next(t for t in page.context.request.get(url+'/api/db').json()['tasks'] if t['id']=='day-'+name)
    page.fill('#scratch','Preserve scratch notes')
    page.fill('#workForm textarea','Draft for work')
    if not page.locator('[data-star="day-focus"]').is_visible():
        page.click('.compact-controls[aria-label="daily tasks"] [data-all]')
    page.locator('[data-star="day-focus"]').click()
    page.wait_for_selector('.day-focus [data-id="day-focus"]')
    assert task('focus')['focusDay']==page.evaluate('todayKey()')
    if os.getenv('DAY_SHOTS'): page.locator('.today-tasks').screenshot(path='/tmp/day-tasks.png')
    page.set_viewport_size({'width':375,'height':900})
    page.wait_for_function("document.querySelector('aside').getBoundingClientRect().right<=1")
    page.locator('.day-focus .task-more').click()
    assert page.is_visible('.day-focus [data-star]') and page.is_visible('.day-focus [data-b]')
    page.locator('.day-focus .task-more').click()
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    if os.getenv('DAY_SHOTS'):
        page.locator('.today-tasks').evaluate("el=>el.scrollIntoView({block:'center'})")
        page.wait_for_timeout(2100)
        page.locator('.today-tasks').screenshot(path='/tmp/day-tasks-phone.png')
    page.set_viewport_size({'width':1360,'height':920})
    page.click('#dayOpen')
    panel=page.locator('#dayReview')
    def el(key): return panel.locator('[data-'+key+']')
    def check(title): panel.locator('.day-item').filter(has_text=title).locator('input').check()
    def act(name,reason=None):
        el('action="'+name+'"').click()
        if reason: el('reason').fill(reason)
        el('apply').click()
        panel.locator('form').wait_for(state='hidden')
        assert 'saved' in el('message').inner_text()
    check('Reset camera')
    for width,height in [(1360,820),(375,710),(320,568),(740,360)]:
        page.set_viewport_size({'width':width,'height':height})
        assert panel.evaluate('''p=>{
          const list=p.querySelector('[data-list]');
          list.scrollTop=list.scrollHeight;
          const controls=[...p.querySelectorAll('[data-message],[data-action]')];
          return controls.length===11 && controls.every(el=>{
            const r=el.getBoundingClientRect();
            return r.top>=0 && r.bottom<=innerHeight && r.left>=0 && r.right<=innerWidth &&
              (el.hasAttribute('data-action')?r.height>=44:r.height>0) && el.scrollWidth<=el.clientWidth+1 &&
              el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
          });
        }'''),(width,height)
        if os.getenv('DAY_SHOTS'): panel.screenshot(path=f'/tmp/actions-{width}.png')
    page.set_viewport_size({'width':1360,'height':920})
    el('filter').select_option('weekly')
    check('Reset camera')
    act('tomorrow')
    assert task('later')['due']==page.evaluate('DayPlan.shift(todayKey(),1)')
    el('filter').select_option('links')
    el('search').fill('example.org/')
    check('Reward learning')
    check('Policy demo')
    if os.getenv('DAY_SHOTS'): panel.screenshot(path='/tmp/day-desktop.png')
    for width in [375,320]:
        page.set_viewport_size({'width':width,'height':710})
        assert panel.evaluate('p=>p.scrollWidth<=innerWidth&&p.scrollHeight<=innerHeight+1')
        if width==375 and os.getenv('DAY_SHOTS'): panel.screenshot(path='/tmp/day-phone.png')
    act('reading')
    for name in ('paper','watch'):
        t=task(name)
        assert t['status']=='FILED' and not t['completedAt'] and t['description']=='Original context'
    el('search').fill('')
    el('filter').select_option('all')
    check('Compare three policies')
    el('ai').click()
    el('tip').first.wait_for()
    assert task('idea')['status']=='TODO'
    el('tip').first.click()
    el('apply').click()
    panel.locator('form').wait_for(state='hidden')
    assert task('idea')['filed']['destination']=='research'
    check('Obsolete plan')
    act('drop','No longer relevant')
    assert task('omit')['status']=='DROPPED'
    el('close').click()
    panel.wait_for(state='detached')
    assert page.input_value('#scratch')=='Preserve scratch notes'
    assert page.input_value('#workForm textarea')=='Draft for work'
    page.set_viewport_size({'width':1360,'height':900})
    go('review')
    page.click('[data-rv-tab=tasks]')
    page.click('[data-queue=filed]')
    page.locator('#rvTasks [data-restore="day-paper"]').click()
    page.wait_for_selector('#rvTasks [data-restore="day-paper"]',state='detached')
    assert page.evaluate("db.tasks.find(t=>t.id==='day-paper').status==='TODO'")
    print('Daily review passed')



def exercise(browser, url):
    check_signed_out_capture(browser,url)
    context = browser.new_context(viewport={"width": 1360, "height": 900})
    page = context.new_page()
    page.set_default_timeout(6500)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on('dialog',lambda d:(errors.append(d.type),d.dismiss()))
    page.on("console", lambda m: print(m.text[:150]) if m.type == 'error' and 'net::ERR_' not in m.text else None)
    page.route("https://**", lambda r: r.abort())
    assert context.request.get(url + '/api/db').status == 401
    assert context.request.get(url + '/api/extension/chrome.zip').status == 401
    page.goto(url)
    page.fill('[name=password]', 'temporary-fixture')
    page.press('[name=password]', 'Enter')
    page.wait_for_selector('.agenda')
    assert browser.new_context().request.get(url + '/api/db').status == 401

    def go(name):
        page.click('#nav [data-route=' + name + ']')

    def save():
        assert page.evaluate('async () => await persistDB()')

    page.click('#workspaceTools summary')
    with page.expect_download() as download:
        page.click('#workspaceTools a[download]')
    with zipfile.ZipFile(download.value.path()) as archive:
        manifest=json.loads(archive.read('chrome-extension-agent-capture/manifest.json'))
        assert manifest['homepage_url']==url+'/'
        assert manifest['host_permissions']==['http://127.0.0.1/*']
        assert download.value.suggested_filename=='UltraNote-Capture-'+manifest['version']+'.zip'
        assert archive.testzip() is None
    check_appearance(page)
    go('planner')
    page.fill('#planNew [name=title]', 'Read Orbit')
    page.fill('#planNew [name=due]', '2027-01-31')
    page.click('#planNew button')
    # Friday and month-start research rituals can precede the new task.
    task_id=page.evaluate("db.tasks.find(t=>t.title==='Read Orbit').id")
    page.click(f'[data-edit="{task_id}"]')
    page.select_option('#taskRepeat', 'monthly')
    page.click('#taskSave')
    page.select_option(f'[data-move="{task_id}"]', 'DONE')
    assert page.evaluate("db.tasks.some(t=>t.due==='2027-02-28')")
    next_id=page.evaluate("id=>db.tasks.find(t=>t.id===id).nextTaskId",task_id)
    page.select_option(f'[data-lane=TODO] [data-move="{next_id}"]', 'DONE')
    assert page.evaluate("db.tasks.some(t=>t.due==='2027-03-31')")
    page.click('[data-mode=Calendar]')
    page.fill('#planMonth', '2027-03')
    page.wait_for_selector('.month-grid [data-edit]')
    page.click('[data-mode=Timeline]')
    page.wait_for_selector('.timeline')
    page.click('[data-mode=Progress]')
    assert page.locator('progress').first.get_attribute('value') == '2'
    page.click('[data-mode=Board]')
    if os.getenv('ULTRA_SHOTS'):
        page.wait_for_timeout(350)
        page.screenshot(path='/tmp/board.png')
    assert page.locator('.studio h2').bounding_box()['y'] >= 63
    go('notebooks')
    page.click('[data-parent=a]')
    page.select_option('dialog[open] select', 'b')
    page.click('dialog[open] [value=move]')
    page.wait_for_selector('text=Parent / Child')
    go('library')
    page.click('[data-cite]')
    page.fill('[name=author]', 'Sample Author')
    page.click('dialog[open] form button')
    with page.expect_download() as download:
        page.click('#bib')
    assert 'Sample Author' in Path(download.value.path()).read_text()
    page.set_input_files('#importPaper', {'name': 'Paper.pdf', 'mimeType':'application/pdf',
                                         'buffer': b'%PDF-1.4\n%%EOF'})
    page.click('dialog[open] [data-close]')
    page.click('[data-pdf]')
    page.fill('[name=comment]', 'Synthetic observation')
    page.click('dialog[open] form button')
    page.wait_for_selector('[data-page]')
    page.click('dialog[open] [data-close]')
    # Closing the annotation dialog rebuilds the library search index.
    page.wait_for_selector('dialog .paper-reader',state='detached')
    save()
    page.fill('#libraryQuery', 'observation')
    assert page.locator('[data-source]').count() == 1, (page.inner_text('#libraryStatus'),errors)
    page.click('[data-source] input')
    page.click('#synthesis')
    assert 'Synthetic observation' in page.input_value('#contentBox')
    go('ask')
    page.fill('#question', 'Orbit')
    page.click('#assistant form button')
    page.wait_for_selector('#excerpts input')
    assert page.input_value('#provider') == 'studio'
    page.click('#sendQuestion')
    page.wait_for_selector('#answer pre')
    assert page.inner_text('#answer pre') == 'Blue [1]'
    page.wait_for_timeout(350)
    assert page.locator('.studio h2').bounding_box()['y'] >= 63
    if os.getenv('ULTRA_SHOTS'):
        page.wait_for_timeout(350)
        page.screenshot(path='/tmp/ask.png')
    for name in ('ask','planner','library','today'):
        go(name)
        page.set_viewport_size({'width':375,'height':812})
        if os.getenv('ULTRA_SHOTS'):
            page.wait_for_timeout(350)
            page.screenshot(path='/tmp/mobile-'+name+'.png')
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), name
        page.set_viewport_size({'width':1360,'height':900})
    check_links(page, go)
    check_radar(page,go)
    check_deadlines(page,go)
    page.evaluate("updateNote('orbit',{content:'A new version'})")
    save()
    page.evaluate("openNote('orbit')")
    page.click('#noteHistory')
    page.wait_for_selector('[data-recover]')
    page.click('[data-recover]')
    assert page.evaluate("window._openNoteId!=='orbit'")
    save()
    page.evaluate("openNote('orbit')")
    page.click('#keepOffline')
    page.click('.app-question #modalCancel')
    assert page.evaluate("!Object.keys(localStorage).some(k=>k.startsWith('ultraDraft:'))")
    page.click('#keepOffline')
    page.click('.app-question #modalOk')
    page.wait_for_function("Object.keys(localStorage).some(k=>k.startsWith('ultraDraft:'))")
    page.wait_for_function("navigator.serviceWorker.controller!==null")
    context.set_offline(True)
    page.goto(url + '/')
    page.fill('#body','Offline edit')
    context.set_offline(False)
    page.click('#publish')
    page.wait_for_selector('text=Published as a separate note', state='visible')
    page.click('#publish')
    page.wait_for_function("!document.querySelector('#publish').disabled")
    notes = context.request.get(url+'/api/db').json()['notes']
    assert len([n for n in notes if n.get('content')=='Offline edit'])==1
    assert next(n for n in notes if n['id']=='orbit')['content']=='A new version'
    check_phone(context,url)
    page.goto(url)
    check_lab(page,go)
    check_upgrades(page,go)
    check_notebooks(page,go)
    check_insights(page,go,save)
    check_work_log(page,go,save)
    check_compact(page,go,save)
    check_lists(page,go,save)
    check_reading_titles(page,go,save)
    check_source_notes(page,go,save,url)
    check_browser_capture(page,go,url)
    check_extension(browser,url)
    check_deep_reader(page,go,url)
    print("Chrome captures passed")
    check_day_review(page,go,url)
    assert not errors, errors
    print('Workspace passed')
    context.close()


with tempfile.TemporaryDirectory() as directory:
    temp = Path(directory)
    for pattern in ['*.js','*.html','*.css','ultranote*.png','ultranote.svg','manifest.json','quotes.json']:
        for file in root.glob(pattern):
            shutil.copy(file, temp)
    for folder in ['node_modules','fonts','chrome-extension-agent-capture']:
        (temp/folder).symlink_to(root/folder)
    data=json.loads((root/'data.template.json').read_text())
    data['settings']['seenTip'] = True
    # Keep deadline totals deterministic on Fridays and the first of a month.
    today = date.today()
    data['settings']['researchRituals'] = dict(lastWeekly=today.strftime('%G-W%V'), lastMonthly=today.strftime('%Y-%m'))
    data.update(notes=[dict(id='orbit',title='Orbit',content='Test paper',type='note',tags=['paper'])],
                notebooks=[dict(id='a',title='Child'),dict(id='b',title='Parent')])
    (temp/'data.json').write_text(json.dumps(data))
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0))
        port=sock.getsockname()[1]
    env=dict(PATH=os.environ['PATH'],HOST='127.0.0.1',PORT=str(port),APP_PASSWORD='temporary-fixture',AGENT_API_TOKEN='temporary-agent',LM_STUDIO_MODEL='fixture',ULTRA_LINK_METADATA='1')
    (temp/'mock-local.cjs').write_text("""
      require('node:dns').promises.resolve4=async()=>['8.8.8.8'];
      let firstVisit=true;
      require('node:https').get=(url,opts,cb)=>{
        if(url.pathname==='/missing-titles' && firstVisit){
          firstVisit=false;
          throw Error('Offline during original save');
        }
        const html='<title>Tracking river changes from space</title><meta name="citation_author" content="A. Chen"><meta name="description" content="Satellite imagery reveals new river channels.">';
        const stream=require('stream').Readable.from([Buffer.from(html)]);
        stream.headers={'content-type':'text/html'};
        stream.statusCode=200;
        cb(stream);
        return stream;
      };
      global.fetch=async (url,opts)=>{
        if(url.startsWith('https://export.arxiv.org/api/query')) return new Response('<feed><entry><title>Mapping seasonal changes in coastal wetlands</title><id>http://arxiv.org/abs/2612.01234v1</id><updated>2026-12-11</updated><summary>Comparing satellite observations across wet and dry seasons.</summary></entry></feed>');
        if(url.startsWith('https://api.crossref.org/works?')) return Response.json({message:{items:[{title:['How rivers reshape urban floodplains'],DOI:'10.1000/sample',author:[{given:'A.',family:'Chen'}],published:{'date-parts':[[2026,12,10]]}}]}});
        if(url.startsWith('https://api.github.com/search/repositories')) return Response.json({items:[{full_name:'river-lab / imagery',html_url:'https://github.com/example/imagery',pushed_at:'2026-12-09',description:'Tools for aligning and comparing remote sensing data.'}]});

        if (url!=='http://127.0.0.1:1234/v1/chat/completions') throw Error('unexpected URL');
        const data=JSON.parse(opts.body);
        const prompt=data.messages[0].content;
        const reply=value=>Response.json({choices:[{message:{content:JSON.stringify(value)}}]});
        if(prompt.includes('Suggest a daily review')) return reply({suggestions:[{task:0,action:'research',reason:'A possible research question'}]});
        if(prompt.includes('Explain the selected passage')) return reply({answer:'The model scores recorded actions. The passage does not specify what makes an action successful.'});
        if(prompt.includes('engineering work summary')){
          const input=JSON.parse(data.messages[1].content);
          if(JSON.stringify(data).includes('Private journal phrase') || input.entries.length!==2) throw Error('invalid work context');
          const prefix=input.scope==='weekly'?'This week':'Today';
          return reply({progress:[{text:prefix+', calibration error fell to 2.3 mm after testing the new camera mount.',sources:[1,2]}],blockers:[],next:[]});
        }
        if(prompt.includes('literature matrix')) return reply({facts:[
          {field:'method',quote:'using satellite imagery',value:'Satellite mapping'},
          {field:'dataset',quote:'40 river basins',value:'40 river basins'}]});
        if(prompt.includes('Compare the supplied')) return reply({title:'Do seasonal effects transfer?',comparison:'Methods differ',rationale:'The data cover different sites.',next:'Check sampling dates',sources:[1,2]});
        if(prompt.includes('Coach the researcher')) return reply({progress:'Pilot completed',obstacle:'Small sample',plan:'Check seasonal alignment and validate the site pairs.',next:'Check pilot data',sources:[1]});
        if(data.messages[0].content.includes('research briefing')){
          const list=JSON.parse(data.messages[1].content);
          const source=part=>list.find(i=>i.title.includes(part)).source;
          const paper=source('wetlands'),flood=source('floodplains');
          const content=JSON.stringify({picks:[
            {source:paper,why:'The seasonal comparison could help you choose when to collect wetland imagery.',question:'How did the authors separate seasonal changes from sensor differences?'},
            {source:flood,why:'This study offers a second setting for testing how well your mapping approach transfers.',question:'Are the boundaries in this study defined by water extent or by terrain?'}],
            connection:{sources:[paper,flood],insight:'Compare how the two studies define a changing shoreline before reusing a wetland method on urban rivers.'}});
          return Response.json({choices:[{message:{content}}]});
        }
        if(data.messages[1].content.includes('basins seasonal')){
          const input=data.messages[1].content;
          if(!input.includes('Research Lab')||!input.includes('p. 2 · Coastal')||!input.includes('40 river basins')||!input.includes('Shoreline basins')) throw Error('missing evidence');
          return Response.json({choices:[{message:{content:'Selected evidence [1]'}}]});
        }
        if(data.messages[1].content.includes('Satellite imagery')){
          const content=JSON.stringify({summary:'Satellite images show how river channels change over time.',tags:['Hydrology','Satellites']});
          return Response.json({choices:[{message:{content}}]});
        }
        if (data.model!=='fixture' || !data.messages[1].content.includes('Orbit')) throw Error('invalid context');
        return Response.json({choices:[{message:{content:'Blue [1]'}}]});
      };
    """)
    server=subprocess.Popen(['node','--require','./mock-local.cjs','server.js'],cwd=temp,env=env,stdout=subprocess.PIPE)
    try:
        assert server.stdout.readline()
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=shutil.which('chromium'))
            exercise(browser, 'http://127.0.0.1:'+str(port))
            browser.close()
    finally:
        server.terminate()
        server.wait()
