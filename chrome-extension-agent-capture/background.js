// Background service worker for the UltraNote Capture extension.
//
// Quick saves use the browser session, just like the bookmarklet.
// Two entry points use the original token-based POST /api/agent/capture:
//  1. Right-click "Send selection to UltraNote…" on any highlighted text
//     on any page (see contextMenus below).
//  2. Messages forwarded from popup.js (the manual paste-and-send form).
//
// All network calls live here (not in popup.js / content scripts) so there
// is exactly one place that knows about the host/token and one place that
// needs the granted host permission — see options.js for how that
// permission is requested per-host at save time.

const MENU_ID = 'send-selection-to-ultranote';

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: MENU_ID,
    title: 'Send selection to UltraNote…',
    contexts: ['selection'],
  });
});

async function getConfig() {
  const cfg = await chrome.storage.local.get(['un_host', 'un_token', 'un_defaultKind']);
  return {
    host: (cfg.un_host || '').replace(/\/+$/, ''),
    token: cfg.un_token || '',
    defaultKind: cfg.un_defaultKind || 'note',
  };
}

// Core capture call, shared by the context menu handler and the popup.
async function captureToUltraNote(payload) {
  const { host, token } = await getConfig();
  const quick=payload.kind==='web-clip';
  if (!host) return {ok:false,error:'Set your server address in Settings.'};
  if (!quick && !token) return {ok:false,error:'Add an agent token in Settings for manual saves.'};
  try {
    // The agent token is create-only. Only an authenticated workspace
    // session can append to the Research inbox. Never send both credentials.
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
    return {ok:true,record:body.record,duplicate:body.duplicate,study:body.study};
  } catch {
    return {ok:false,unconfirmed:true,error:'Check the connection to UltraNote.'};
  }
}

// Lightweight, asset-free feedback for the context-menu flow (avoids needing
// the "notifications" permission + a bundled icon just for a checkmark).
function flashBadge(ok) {
  chrome.action.setBadgeText({ text: ok ? '\u2713' : '\u00d7' });
  chrome.action.setBadgeBackgroundColor({ color: ok ? '#2e7d32' : '#c62828' });
  setTimeout(() => chrome.action.setBadgeText({ text: '' }), 3000);
}

chrome.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId !== MENU_ID || !info.selectionText) return;
  const { defaultKind } = await getConfig();
  const result = await captureToUltraNote({ kind: defaultKind, content: info.selectionText });
  flashBadge(result.ok);
  if (!result.ok) console.warn('UltraNote capture failed:', result.error);
});

// Messages from popup.js
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === 'un-capture') {
    captureToUltraNote(msg.payload).then(sendResponse);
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
