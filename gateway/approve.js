// One short-lived owner proof. No password, browser session or API token is reused.
const fs = require('node:fs');
const { join } = require('node:path');
const { homedir } = require('node:os');
const { randomBytes, createHash, timingSafeEqual } = require('node:crypto');
const dir = join(homedir(), '.config', 'ultranote-gateway');
const digest = (s) => createHash('sha256').update(s).digest();
function privateDir() {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const d = fs.lstatSync(dir);
  if (!d.isDirectory() || d.uid !== process.getuid() || d.mode & 0o077)
    throw Error('Gateway directory must be owner-only.');
}
function issue(client, capture) {
  if (!['chatgpt', 'chrome', 'claude'].includes(client)) throw Error('Choose chatgpt, claude or chrome');
  privateDir();
  const proof = randomBytes(18).toString('base64url');
  const tmp = join(dir, randomBytes(18).toString('hex'));
  fs.writeFileSync(
    tmp,
    JSON.stringify({ digest: digest(proof).toString('hex'), client, capture, expires: Date.now() + 300000 }),
    { flag: 'wx', mode: 0o600 },
  );
  fs.renameSync(tmp, join(dir, 'approval'));
  return proof;
}
function consume(client, capture, proof) {
  if (typeof proof !== 'string' || proof.length !== 24) return false;
  try {
    privateDir();
    const file = join(dir, 'approval'),
      a = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (
      a.client !== client ||
      capture !== a.capture ||
      a.expires <= Date.now() ||
      !timingSafeEqual(digest(proof), Buffer.from(a.digest, 'hex'))
    )
      return false;
    fs.unlinkSync(file);
    return true;
  } catch {
    return false;
  }
}
if (require.main === module) {
  const [, , client, flag] = process.argv;
  if (!process.stdout.isTTY || process.argv.length > 4 || (flag && flag !== '--capture'))
    throw Error('Use a private terminal. Run node gateway/approve.js chatgpt|claude|chrome [--capture]');
  console.log('Enter only on your own gateway page within five minutes. Never paste into chat or logs.');
  console.log(issue(client, !!flag));
}
module.exports = { issue, consume };
