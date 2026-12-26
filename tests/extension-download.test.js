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
