const $ = (id) => document.getElementById(id);

async function load() {
  const cfg = await chrome.storage.local.get(['un_host', 'un_token', 'un_defaultKind']);
  $('host').value = cfg.un_host || '';
  $('token').value = cfg.un_token || '';
  $('defaultKind').value = cfg.un_defaultKind || (cfg.un_token ? 'note' : 'off');
}
load();

function setStatus(ok, text) {
  const el = $('status');
  el.textContent = text;
  el.className = ok ? 'ok' : 'err';
}

$('save').addEventListener('click', async () => {
  const host = $('host').value.trim().replace(/\/+$/, '');
  const token = $('token').value.trim();
  const defaultKind = $('defaultKind').value;

  if (!host || !/^https?:\/\//i.test(host)) {
    setStatus(false, 'Host must start with http:// or https://');
    return;
  }
  // Ask Chrome for the configured scheme and hostname only on Save.
  let granted;
  try {
    const server=new URL(host);
    if(server.username || server.password || server.search || server.hash) throw Error();
    // Match patterns omit ports. Fetch still uses the saved server port.
    const origin=server.protocol+'//'+server.hostname+'/*';
    granted=await chrome.permissions.request({origins:[origin]});
  } catch {
    setStatus(false,'Check the server address and Chrome site permissions.');
    return;
  }
  if (!granted) {
    setStatus(false, 'Permission to access that host was not granted — cannot save.');
    return;
  }

  await chrome.storage.local.set({ un_host: host, un_token: token, un_defaultKind: defaultKind });
  setStatus(true, 'Saved.');
});

$('test').addEventListener('click', async () => {
  const cfg=await chrome.storage.local.get(['un_host','un_token']);
  if(cfg.un_host!==$('host').value.trim().replace(/\/+$/,'') || cfg.un_token!==$('token').value.trim()){
    return setStatus(false,'Save these settings before testing.');
  }
  if (!cfg.un_token) return setStatus(false,'Quick saves only need your browser sign-in.');
  setStatus(true, 'Testing…');
  const resp = await chrome.runtime.sendMessage({ type: 'un-test-connection' });
  if (resp && resp.ok) setStatus(true, 'Connected to UltraNote.');
  else setStatus(false, `${(resp && resp.error) || 'Failed'}`);
});
