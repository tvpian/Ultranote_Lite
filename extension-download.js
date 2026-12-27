// Package only shipped assets. Never walk the installation, browser profile or workspace.
const fs = require('node:fs/promises');
const path = require('node:path');
const assets = [
  'manifest.json',
  'background.js',
  'capture.css',
  'popup.html',
  'popup.js',
  'panel.html',
  'panel.css',
  'panel.js',
  'writing.js',
  'blocks.js',
  'blocks.css',
  'options.html',
  'options.js',
  'session.html',
  'session.css',
  'session.js',
  'study-clipboard.js',
  'study-picker.js',
  'gateway.html',
  'gateway.js',
  'ultranote-32.png',
  'ultranote-192.png',
];

// Use the browser-facing host, never a query parameter or an untrusted forwarded host.
function downloadOrigin(req) {
  const host = req.get('host');
  if (!/^(?:[a-z0-9._-]+|\[[a-f0-9:]+\])(?::\d{1,5})?$/i.test(host || ''))
    throw Error('Invalid download host');
  const server = new URL(req.protocol + '://' + host);
  // Preserve HTTPS when a TLS reverse proxy terminates the connection.
  const ref = req.get('referer');
  if (ref?.startsWith('https://')) {
    const page = new URL(ref);
    if (page.host === new URL('https://' + host).host) return page.origin;
  }
  return server.origin;
}

async function bundle(directory = path.join(__dirname, 'chrome-extension-agent-capture'), origin) {
  const JSZip = require('jszip');
  const zip = new JSZip();
  const folder = zip.folder('chrome-extension-agent-capture');
  const files = await Promise.all(
    assets.map(async (name) => {
      const file = path.join(directory, name);
      if (!(await fs.lstat(file)).isFile()) throw Error('Expected regular extension file.');
      return fs.readFile(file);
    }),
  );
  const manifest = JSON.parse(files[0]);
  const { version } = manifest;
  if (origin) {
    const url = new URL(origin);
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== origin || url.hostname.includes('*'))
      throw Error('Invalid extension origin');
    manifest.homepage_url = url.href;
    manifest.host_permissions = [url.protocol + '//' + url.hostname + '/*'];
    files[0] = JSON.stringify(manifest, null, 2);
  }
  if (!/^\d+(?:\.\d+){0,3}$/.test(version)) throw Error('Invalid extension version.');
  assets.forEach((name, i) => folder.file(name, files[i]));
  zip.file(
    'INSTALL.txt',
    [
      'UltraNote Capture ' + version + ' for desktop Chrome',
      '',
      '1. Extract this ZIP to a permanent folder. Keep the extracted files after setup.',
      '2. Open chrome://extensions and turn on Developer mode.',
      '3. Click Load unpacked. Choose chrome-extension-agent-capture, the folder containing manifest.json.',
      origin
        ? '4. Your default UltraNote server is ' + origin + '. Keep this ZIP private.'
        : '4. Enter your UltraNote address in Settings.',
      '5. Allow site access if prompted, pin UltraNote Capture and sign in to UltraNote in this Chrome profile.',
      '',
      'Change servers in Settings. Updates preserve your saved address. To update, replace the files in the same folder and click Reload on chrome://extensions.',
      'Remote MCP is optional. If your extension ID changes, approve the new ID on your gateway.',
    ].join('\r\n'),
  );
  return {
    version,
    bytes: await zip.generateAsync({
      type: 'nodebuffer',
      compression: 'DEFLATE',
    }),
  };
}

async function download(req, res) {
  res.set({
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  try {
    const { version, bytes } = await bundle(undefined, downloadOrigin(req));
    res.attachment('UltraNote-Capture-' + version + '.zip').send(bytes);
  } catch {
    res
      .status(503)
      .type('text/plain')
      .send('Extension download unavailable. Check the installation files and dependencies.');
  }
}
module.exports = { bundle, download, downloadOrigin };
