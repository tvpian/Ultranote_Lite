const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const JSZip = require('jszip');
const { bundle } = require('../extension-download');

test('Chrome ZIP mirrors the installed runtime files and excludes local extras', async (t) => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ultranote-zip-'));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));
  const folder = 'chrome-extension-agent-capture';
  const source = path.join(__dirname, '..', folder);
  const expected = (await fs.readdir(source)).filter((name) =>
    /\.(js|css|html|png)$|^manifest\.json$/.test(name),
  );
  for (const name of expected) await fs.copyFile(path.join(source, name), path.join(tmp, name));
  for (const name of ['.env', 'my-local-fix.js', 'data.json', 'debug.log', 'private.png'])
    await fs.writeFile(path.join(tmp, name), 'Do not ship');
  const { bytes, version } = await bundle(tmp);
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
  assert.equal(version, require('../chrome-extension-agent-capture/manifest.json').version);
  assert.deepEqual(
    Object.keys(zip.files).sort(),
    ['INSTALL.txt', folder + '/', ...expected.map((n) => folder + '/' + n)].sort(),
  );
  for (const name of expected)
    assert.deepEqual(
      await zip.file(folder + '/' + name).async('nodebuffer'),
      await fs.readFile(path.join(source, name)),
    );
  await fs.unlink(path.join(tmp, 'popup.js'));
  await assert.rejects(bundle(tmp));
  await fs.symlink(path.join(tmp, '.env'), path.join(tmp, 'popup.js'));
  await assert.rejects(bundle(tmp));
});

test('personalized ZIP uses only the download origin and preserves existing Chrome settings', async () => {
  const { downloadOrigin } = require('../extension-download');
  const request = (host, referer) => ({
    protocol: 'http',
    get: (key) => ({ host, referer, 'x-forwarded-host': 'other.test' })[key],
  });
  const origin = downloadOrigin(request('100.64.1.2:3366', 'https://other.test/page'));
  assert.equal(origin, 'http://100.64.1.2:3366');
  assert.equal(
    downloadOrigin(request('notes.test', 'https://notes.test/posts?private=secret')),
    'https://notes.test',
  );
  for (const host of ['user@host', '*.test', 'bad/path', 'host?secret', 'host:99999', undefined]) {
    assert.throws(() => downloadOrigin(request(host)));
  }
  const { bytes } = await bundle(undefined, origin);
  const zip = await JSZip.loadAsync(bytes);
  const read = (name) => zip.file('chrome-extension-agent-capture/' + name).async('string');
  const manifest = JSON.parse(await read('manifest.json'));
  assert.equal(manifest.homepage_url, origin + '/');
  assert.deepEqual(manifest.host_permissions, ['http://100.64.1.2/*']);
  let install;
  const noop = { addListener() {} };
  const settings = {};
  const chrome = {
    runtime: {
      getManifest: () => manifest,
      onInstalled: { addListener: (fn) => (install = fn) },
      onMessage: noop,
    },
    contextMenus: { onClicked: noop, removeAll: (cb) => cb(), create() {} },
    storage: {
      onChanged: noop,
      local: {
        get: async () => ({ ...settings }),
        set: async (patch) => Object.assign(settings, patch),
      },
    },
  };
  require('node:vm').runInNewContext(await read('background.js'), {
    chrome,
    URL,
    importScripts() {},
  });
  await install();
  assert.deepEqual(settings, { un_host: origin });
  settings.un_host = 'https://saved.test';
  await install();
  assert.equal(settings.un_host, 'https://saved.test');
  delete settings.un_host;
  settings.un_token = 'existing';
  await install();
  assert.deepEqual(settings, { un_token: 'existing' });
});
