'use strict';
const $ = (id) => document.getElementById(id);
const store = chrome.storage.session;
const status = (text) => ($('status').textContent = text);
const encode = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));
const client_id = 'ultranote-chrome';
let session;
function show(s) {
  session = s;
  $('setup').hidden = !!s;
  $('disconnect').hidden = $('tools').hidden = !s;
  $('save').hidden = !s?.scope?.split(' ').includes('ultranote.capture');
  $('results').replaceChildren();
  status(s ? 'Connected to ' + s.origin : 'Disconnected');
}
async function token(origin, params) {
  const response = await fetch(origin + '/token', {
    method: 'POST',
    redirect: 'error',
    credentials: 'omit',
    body: new URLSearchParams({ client_id, resource: origin + '/mcp', ...params }),
  });
  if (!response.ok) throw Error('Authorization failed. Reconnect.');
  const grant = await response.json();
  if (!grant.access_token || !grant.refresh_token) throw Error('Incomplete token response.');
  const s = { ...grant, origin, expires: Date.now() + grant.expires_in * 1000 };
  await store.set({ gatewaySession: s });
  show(s);
}
async function connect() {
  const origin = $('origin').value.trim().replace(/\/$/, '');
  if (!/^https:\/\/[a-z0-9.-]+$/.test(origin) || new URL(origin).origin !== origin)
    throw Error('Enter a dedicated HTTPS origin.');
  if (!(await chrome.permissions.request({ permissions: ['identity'], origins: [origin + '/*'] })))
    throw Error('Gateway permission declined.');
  const redirect_uri = chrome.identity.getRedirectURL('mcp'),
    state = random(),
    code_verifier = random();
  const code_challenge = encode(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code_verifier)),
  );
  const scope = $('capture').checked ? 'ultranote.read ultranote.capture' : 'ultranote.read';
  const params = new URLSearchParams({
    client_id,
    redirect_uri,
    response_type: 'code',
    code_challenge_method: 'S256',
    code_challenge,
    state,
    scope,
    resource: origin + '/mcp',
  });
  const url = new URL(
    await chrome.identity.launchWebAuthFlow({ url: origin + '/authorize?' + params, interactive: true }),
  );
  const code = url.searchParams.get('code');
  if (url.origin + url.pathname !== redirect_uri || url.searchParams.get('state') !== state || !code)
    throw Error('Authorization canceled.');
  await token(origin, { grant_type: 'authorization_code', code, code_verifier, redirect_uri });
  await chrome.storage.local.set({ gatewayOrigin: origin });
}
async function disconnect() {
  const old = (await store.get('gatewaySession')).gatewaySession;
  await store.remove('gatewaySession');
  show(null);
  if (!old) return;
  const response = await fetch(old.origin + '/revoke', {
    method: 'POST',
    redirect: 'error',
    credentials: 'omit',
    body: new URLSearchParams({ client_id, token: old.refresh_token }),
  });
  if (!response.ok) throw Error('Local session cleared. Restart the gateway to revoke all access.');
}
async function invoke(name, args) {
  await navigator.locks.request('gateway-session', async () => {
    const current = (await store.get('gatewaySession')).gatewaySession;
    if (!current || current.origin !== session?.origin) throw Error('Session changed. Reopen Remote MCP.');
    session = current;
    if (Date.now() + 30000 >= session.expires)
      await token(session.origin, { grant_type: 'refresh_token', refresh_token: session.refresh_token });
  });
  async function rpc(method, params, id) {
    const response = await fetch(session.origin + '/mcp', {
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      headers: {
        Authorization: 'Bearer ' + session.access_token,
        Accept: 'application/json, text/event-stream',
        'Content-Type': 'application/json',
        'MCP-Protocol-Version': '2025-06-18',
      },
      body: JSON.stringify({ jsonrpc: '2.0', method, params, id }),
    });
    if (!response.ok) throw Error('Gateway unavailable or authorization expired. Check before retrying.');
    if (!id) return;
    const message = await response.json();
    if (message.error || message.result?.isError)
      throw Error('Action unavailable. Check access and the destination before retrying.');
    return message.result;
  }
  await rpc(
    'initialize',
    {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'ultranote-chrome', version: '1' },
    },
    1,
  );
  await rpc('notifications/initialized', {});
  const result = await rpc('tools/call', { name, arguments: args }, 2);
  return result.structuredContent;
}
function run(fn) {
  return async () => {
    for (const b of document.querySelectorAll('button')) b.disabled = true;
    try {
      await fn();
    } catch (e) {
      status(e.message || 'Connection failed');
    } finally {
      for (const b of document.querySelectorAll('button')) b.disabled = false;
    }
  };
}
$('connect').onclick = run(connect);
$('disconnect').onclick = run(disconnect);
$('search').onclick = run(async () => {
  const query = $('query').value.trim();
  if (!query) throw Error('Enter a search term.');
  if (query.startsWith(session.origin + '/reference#')) {
    const id = decodeURIComponent(new URL(query).hash.slice(1));
    const item = await invoke('fetch', { id });
    const detail = document.createElement('p');
    detail.style.whiteSpace = 'pre-wrap';
    detail.style.overflowWrap = 'anywhere';
    detail.textContent = item.text;
    $('results').replaceChildren(detail);
    status(item.title);
    return;
  }
  const { results } = await invoke('search', { query });
  $('results').replaceChildren();
  status(results.length + ' matches');
  for (const item of results) {
    const button = document.createElement('button'),
      detail = document.createElement('p');
    button.className = 'text';
    button.textContent = item.title;
    detail.textContent = item.snippet;
    button.style.whiteSpace = 'normal';
    detail.style.whiteSpace = 'pre-wrap';
    detail.style.overflowWrap = 'anywhere';
    button.onclick = run(async () => {
      detail.textContent = (await invoke('fetch', { id: item.id })).text;
    });
    $('results').append(button, detail);
  }
});
for (const [id, name] of [
  ['highlight', 'save_highlight'],
  ['task', 'capture_task'],
]) {
  $(id).onclick = run(async () => {
    const now = new Date(),
      day = new Date(+now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const text = $('text').value.trim();
    if (!text) throw Error('Enter text to save.');
    const input = { requestId: crypto.randomUUID().replaceAll('-', ''), text, day };
    if (id === 'highlight') input.url = $('url').value.trim();
    if ((await invoke(name, input)).ok) {
      status(id === 'highlight' ? 'Study highlight saved.' : 'Added to Today.');
      $('text').value = '';
    }
  });
}
(async () => {
  $('extensionId').textContent = chrome.runtime.id;
  const key = location.hash.slice(1);
  if (/^gateway-[a-f0-9-]{36}$/.test(key)) {
    const data = (await store.get(key))[key];
    await store.remove(key);
    $('query').value = (data?.url?.includes('/reference#') ? data.url : data?.title || '').slice(0, 300);
    $('text').value = data?.text || '';
    $('url').value = data?.url || '';
  }
  $('origin').value = (await chrome.storage.local.get('gatewayOrigin')).gatewayOrigin || '';
  show((await store.get('gatewaySession')).gatewaySession);
})();
