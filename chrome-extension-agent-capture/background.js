// Background service worker for the UltraNote Capture extension.
//
// Quick saves and Study highlights use the signed-in browser session.
// Two entry points use the original token-based POST /api/agent/capture:
//  1. The optional text-only selection command.
//  2. Messages forwarded from popup.js (the manual paste-and-send form).
//
// All network calls live here (not in popup.js / content scripts) so there
// is exactly one place that knows about the host/token and one place that
// needs the granted host permission — see options.js for how that
// permission is requested per-host at save time.

importScripts('study-clipboard.js');

chrome.commands?.onCommand.addListener((name, tab)=>{
  if(name==='open-notes' && chrome.sidePanel?.open && tab?.windowId>=0)
    chrome.sidePanel.open({windowId:tab.windowId}).catch(()=>{});
});

const MENU_ID = 'send-selection-to-ultranote';
const STUDY_ID = 'save-highlight-to-study-note';

// Chrome groups multiple commands under a submenu. Keep just one command
// unless the user has configured the older token-based destination.
async function installMenus() {
  const {token, defaultKind} = await getConfig();
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: STUDY_ID, title: 'Save highlight to Study note', contexts: ['selection'],
      documentUrlPatterns: ['http://*/*','https://*/*'],
    });
    if (token && defaultKind !== 'off') chrome.contextMenus.create({
      id: MENU_ID, title: 'Send selection to UltraNote (text only)', contexts: ['selection'],
    });
  });
}
// Only the in-app ZIP supplies a homepage and matching Chrome host permission.
// Never redirect an existing installation or pair an old token with a new host.
chrome.runtime.onInstalled.addListener(async () => {
  try {
    const manifest = chrome.runtime.getManifest();
    if (!manifest.homepage_url) return;
    const url = new URL(manifest.homepage_url);
    const pattern = url.protocol + '//' + url.hostname + '/*';
    if (!['http:', 'https:'].includes(url.protocol) || !manifest.host_permissions?.includes(pattern)) return;
    const { un_host, un_token } = await chrome.storage.local.get(['un_host', 'un_token']);
    if (!un_host && !un_token) await chrome.storage.local.set({ un_host: url.origin });
  } finally {
    await installMenus();
  }
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.un_token || changes.un_defaultKind)) installMenus();
});

async function getConfig() {
  const cfg = await chrome.storage.local.get(['un_host', 'un_token', 'un_defaultKind']);
  return {
    host: (cfg.un_host || '').replace(/\/+$/, ''),
    token: cfg.un_token || '',
    defaultKind: cfg.un_defaultKind || (cfg.un_token ? 'note' : 'off'),
  };
}

// Core capture call, shared by the context menu handler and the popup.
async function captureToUltraNote(payload, config) {
  const { host, token } = config || await getConfig();
  const quick=payload.kind==='web-clip';
  if (!host) return {ok:false,error:'Set your server address in Settings.'};
  if (!quick && !token) return {ok:false,error:'Add an agent token in Settings for manual saves.'};
  try {
    // Only a signed-in session can append to a Study note or the inbox.
    // The legacy agent token remains create-only.
    const endpoint=quick?'/api/capture':'/api/agent/capture';
    const res = await fetch(host+endpoint, {
      method: 'POST', credentials:quick?'include':'omit', redirect:'error', signal:AbortSignal.timeout(12000),
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...(quick?{}:{Authorization:'Bearer '+token}),
      },
      body: JSON.stringify(payload),
    });
    const body = await res.json().catch(() => null);
    if (res.status===401 && quick) return {
      login:true,host,error:'Continue in UltraNote to sign in, then choose where to save.'
    };
    if (res.status===401) return {ok:false,error:'Check your agent token in Settings.'};
    if (!res.ok) return {ok:false,error:body?.error||'Could not save (HTTP '+res.status+').'};
    if (!body?.ok || (!quick&&!body.record?.id)) {
      return {ok:false,unconfirmed:true,error:'The server did not confirm the save.'};
    }
    return {ok:true,record:body.record,duplicate:body.duplicate,study:body.study,studyId:body.studyId,ocr:body.ocr};
  } catch {
    return {ok:false,unconfirmed:true,error:'Check the connection to UltraNote.'};
  }
}

// Use the page where the selection was made, even if the user has since
// switched tabs or selected text inside a hyperlink.
async function studyHighlight(info, tab) {
  let source;
  try { source = new URL(info.pageUrl || tab?.url); } catch {}
  if (!source || !['http:', 'https:'].includes(source.protocol) || source.username || source.password) {
    return {ok:false, error:'Select text on a web page with a shareable address.'};
  }
  let note = info.selectionText.trim();
  if (note.length > 100000) return {ok:false, error:'Select up to 100,000 characters.'};
  // Only trust a rich selection when both the source and text still match
  // the click. Restricted viewers can always use the menu's original text.
  try{
    const [frame]=await chrome.scripting.executeScript({
      target:{tabId:tab.id,frameIds:[info.frameId||0]},func:studyClipboard,args:[true]
    });
    const page=frame?.result;
    if(page?.url===source.href&&page?.selection?.trim()===note&&page.markdown?.length<=100000){
      note=page.markdown;
    }else note=StudyClipboard.plain(note);
  }catch{ /* The active tab may already have changed. */ }
  const title = (tab?.title || '').replace(/\s+/g, ' ').trim().slice(0,500) || source.hostname;
  return captureToUltraNote({
    kind:'web-clip', dest:'note', requestId:crypto.randomUUID().replaceAll('-',''),
    clip:{url:source.href, title, note},
  });
}

// Feedback stays on the originating tab. Keep failures visible until the
// next attempt so the user can read the reason by hovering over the icon.
const badgeTimers = new Map();
function updateBadge(tabId, text, title, color) {
  // The source tab may have closed while the server was saving.
  return Promise.allSettled([
    chrome.action.setTitle({tabId,title}),
    chrome.action.setBadgeBackgroundColor({tabId,color}),
    chrome.action.setBadgeText({tabId,text}),
  ]);
}
function feedback(tabId, result) {
  clearTimeout(badgeTimers.get(tabId));
  badgeTimers.delete(tabId);
  const message = result.login ? 'Sign in to UltraNote and save the highlight again.'
    : result.unconfirmed ? 'Save unconfirmed. Check Vault before trying again.'
    : result.error || (result.study === 'appended' ? 'Added to Study note' :
      result.study === 'created' ? 'Study note created' : 'Saved');
  updateBadge(tabId,result.ok?'✓':result.login?'IN':'!','UltraNote · '+message,result.ok?'#2e7d32':'#c62828');
  if (result.ok) badgeTimers.set(tabId,setTimeout(() => {
    badgeTimers.delete(tabId);
    updateBadge(tabId,'','Send to UltraNote','#2e7d32');
  },3000));
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!info.selectionText?.trim()) return;
  if (info.menuItemId === STUDY_ID) {
    feedback(tab?.id, await studyHighlight(info, tab));
  } else if (info.menuItemId === MENU_ID) {
    const config = await getConfig();
    if (config.defaultKind === 'off') return;
    feedback(tab?.id, await captureToUltraNote({kind:config.defaultKind, content:info.selectionText}, config));
  }
});

// Messages from popup.js
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === 'un-capture') {
    getConfig().then(config=>{
      if(msg.expectedHost!==undefined && msg.expectedHost!==config.host)
        return {error:'Server changed. Reopen Capture before saving.'};
      return captureToUltraNote(msg.payload,config);
    }).then(sendResponse);
    return true; // keep the message channel open for the async response
  }
  if (msg && msg.type === 'un-test-connection') {
    (async () => {
      const { host, token } = await getConfig();
      if (!host || !token) return sendResponse({ ok: false, error: 'Host/token not configured.' });
      try {
        // /api/search is on the server's agent-token allow-list and is
        // read-only, so this proves host+token both work without writing
        // any test data.
        const res = await fetch(`${host}/api/search?q=__connection_test__`, {
          credentials:'omit',redirect:'error',signal:AbortSignal.timeout(8000),
          headers: { 'Authorization': `Bearer ${token}` },
        });
        if (res.status === 401) return sendResponse({ ok: false, error: 'Rejected: invalid token.' });
        if (!res.ok) return sendResponse({ ok: false, error: `HTTP ${res.status}` });
        const data=await res.json().catch(()=>null);
        if (!Array.isArray(data?.results)) return sendResponse({ok:false,error:'This address did not return UltraNote search results.'});
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ ok: false, error: String((e && e.message) || e) });
      }
    })();
    return true;
  }
});
