"""Run with Python Playwright and Chromium. All API traffic stays in memory."""
import json
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]


def serve(route):
    request = route.request
    if not request.url.startswith("http://ultranote.test/"):
        return route.abort()
    path = request.url.split("/", 3)[-1].split("?")[0]
    if path.startswith("api/"):
        if path == "api/db" and request.method == "GET":
            data = json.loads((root / "data.template.json").read_text())
            data["settings"]["seenTip"] = True
            return route.fulfill(json=data)
        return route.fulfill(json={"ok": True})
    file = root / (path or "index.html")
    if file.is_file() and file.suffix in (".html", ".css", ".js", ".woff2"):
        return route.fulfill(path=file)
    return route.fulfill(status=404)


def check_http_copy(page, mobile):
    # Real non-secure origin like a LAN server. Verify the clipboard by pasting
    # into the editor, without granting the app permission to read it.
    address = 'https://example.org/studies/robot-learning?set=train&fold=2#overview'
    assert page.evaluate("!isSecureContext && !navigator.clipboard")
    page.fill('#taskTitle',address)
    page.press('#taskTitle','Enter')
    button=page.locator('#taskList .copy-ref')
    button.tap() if mobile else button.click()
    page.wait_for_selector('#taskList .copy-ref.copied')
    page.focus('#taskTitle')
    page.keyboard.press('Control+v')
    assert page.input_value('#taskTitle') == address
    assert not page.is_checked('#taskList [data-id]')
    assert len(page.context.pages)==1

    # If both methods are blocked, keep the address selected within the UI.
    page.evaluate("() => {document.execCommand=()=>false}")
    button.tap() if mobile else button.click()
    field=page.locator('#copyAddress')
    assert field.input_value()==address
    assert not page.locator('.copy-ref.copied, #qcToast.show').count()
    assert field.evaluate("el=>el.selectionStart===0 && el.selectionEnd===el.value.length")
    assert page.locator('#manualLinkCopy').evaluate("el=>el.getBoundingClientRect().right<=innerWidth")
    assert not page.is_checked('#taskList [data-id]')
    page.keyboard.press('Escape')
    assert not field.count()
    assert len(page.context.pages)==1
    page.reload()
    page.wait_for_selector('#nav button')


def check(browser, mobile):
    page = browser.new_page(viewport={"width": 375 if mobile else 1280, "height": 800},
                            has_touch=mobile, service_workers="block")
    page.set_default_timeout(4000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda d:(errors.append(d.type),d.dismiss()))
    page.route("**/*", serve)
    page.goto("http://ultranote.test/")
    page.wait_for_selector("#nav button")
    check_http_copy(page,mobile)
    if not mobile:
        reads = []
        page.on("request", lambda r: reads.append(r.url) if r.method == "GET" and r.url.endswith("/api/db") else None)
        with page.expect_response("**/api/db"):
            page.click("#syncNowBtn")
        assert len(reads) == 1
    page.evaluate("""() => {
      db.settings.theme = innerWidth < 600 ? 'light' : 'dark';
      applyTheme();
      for (let i=0; i<600; i++) {
        db.notes.push({id:'n'+i, title:'Sample '+i, content:'Example'});
        db.tasks.push({id:'t'+i, title:'Work '+i, status:'TODO'});
      }
      db.tasks.push({id:'hidden', title:'Work 599', status:'DONE'});
      db.notes.push({id:'trash', title:'Sample 599', deletedAt:'2026-01-01'});
      db.projects.push({id:'proj', name:'Quartz'});
      db.notebooks.push({id:'book', title:'Obsidian'});
    }""")
    assert page.evaluate("""async () => {
      const previous = window.fetch;
      // The setup save must not clear the simulated failure before the retry click.
      clearTimeout(_saveTimer);
      const original = db.notes.find(n => n.id === 'n0');
      original.updatedAt = '2026-01-02';
      window.fetch = async () => Response.json({db: {notes: [
        {id:'n0', updatedAt:'2026-01-03', title:'Fresh'},
        {id:'n0', updatedAt:'2026-01-01', title:'Stale'},
        {id:'remote', title:'Added'}
      ]}});
      try {
        await persistDB();
        return original.title === 'Fresh' && db.notes.includes(original)
          && db.notes.some(n => n.id === 'remote');
      } finally {
        window.fetch = previous;
      }
    }""")
    assert page.evaluate("""async () => {
      const previous = window.fetch;
      const stamp = localStorage.getItem(storeKey + ':lastSync');
      window.fetch = async () => new Response('Unavailable', {status:503});
      try {
        return await persistDB() === false &&
          !document.getElementById('retrySave').hidden &&
          localStorage.getItem(storeKey + ':lastSync') === stamp;
      } finally { window.fetch = previous; }
    }""")
    page.click('#retrySave')
    page.wait_for_selector('#retrySave', state='hidden')
    search = page.locator(".cmdk-input")
    rows = page.locator(".cmdk-item")
    trigger = page.locator("#paletteTrigger")
    trigger.tap() if mobile else trigger.click()
    page.locator('[data-scope="Note"]').click()
    assert rows.count() == 40
    assert page.locator(".cmdk-panel").evaluate("el => el.scrollWidth <= el.clientWidth")
    search.fill("Sample 599")
    assert rows.count() == 1
    search.fill("Work 599")
    assert rows.count() == 0
    page.locator('[data-scope="Task"]').click()
    assert rows.count() == 1
    search.press("Escape")
    assert trigger.evaluate("el => el === document.activeElement")
    page.keyboard.press("Control+k")
    search.fill("Work 59")
    search.press("ArrowDown")
    assert search.get_attribute("aria-activedescendant") == "palette-1"
    target = rows.nth(2)
    title = target.locator(".cmdk-label").inner_text()
    target.tap() if mobile else target.click()
    assert page.input_value("#taskEditTitle") == title
    page.click("#taskCancel")
    for query in ("Quartz", "Obsidian", "Sample 599"):
        page.keyboard.press("Control+k")
        search.fill(query)
        search.press("Enter")
        if query == "Quartz":
            assert page.input_value("#projectSelector") == "proj"
        elif query == "Obsidian":
            assert page.inner_text("#bookOverview .book-mast h2") == query
            page.click("#backToNbs")
            page.wait_for_selector("#newNotebook")
        else:
            assert page.evaluate("window._openNoteId") == "n599"
    assert not errors, errors
    page.close()


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=shutil.which("chromium"))
    for mobile in (False, True):
        check(browser, mobile)
        print("Passed", "mobile" if mobile else "desktop")
    browser.close()
