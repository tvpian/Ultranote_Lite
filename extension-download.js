// Package only shipped assets. Never walk the installation, browser profile or workspace.
const fs = require('node:fs/promises');
const path = require('node:path');
const assets = [
  'manifest.json',
  'background.js',
  'capture.css',
  'popup.html',
  'popup.js',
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

async function bundle(directory = path.join(__dirname, 'chrome-extension-agent-capture')) {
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
  const { version } = JSON.parse(files[0]);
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
      '4. Pin UltraNote Capture. Open Settings and enter the address you use to open UltraNote.',
      '5. Save, grant site access and sign in to UltraNote in this Chrome profile.',
      '',
      'Updates: replace the files in the same folder and click Reload on chrome://extensions.',
      'Remote MCP is optional. If your extension ID changes, approve the new ID on your gateway.',
    ].join('\r\n'),
  );
  return { version, bytes: await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }) };
}

async function download(req, res) {
  res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
  try {
    const { version, bytes } = await bundle();
    res.attachment('UltraNote-Capture-' + version + '.zip').send(bytes);
  } catch {
    res
      .status(503)
      .type('text/plain')
      .send('Extension download unavailable. Check the installation files and dependencies.');
  }
}
module.exports = { bundle, download };
