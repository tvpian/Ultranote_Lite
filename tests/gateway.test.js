const test = require('node:test'),
  assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { once } = require('node:events');
const { createHash, randomBytes } = require('node:crypto');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
const { createGateway, configuration } = require('../gateway/server');
const { project } = require('../gateway-projection');
const origin = 'https://remote.example.org';
const redirect = 'https://chatgpt.com/connector/oauth/test_id';
const chromeId = 'a'.repeat(32);
const claude='https://claude.ai/api/mcp/auth_callback';
const env = { ULTRA_CHROME_ID: chromeId, ULTRA_GATEWAY_ORIGIN: origin, ULTRA_CHATGPT_REDIRECT: redirect };
const db = {
  notes: [
    {
      id: '1',
      title: 'Robot',
      content: 'Trajectory',
      journal: 'private',
      attachments: [{ name: 'private' }],
    },
    { id: '2', title: 'private', deletedAt: 'today' },
  ],
  links: [{ id: '3', title: 'Robotics', url: 'https://example.org' }],
  workLog: { entries: [{ text: 'private' }] },
};
async function start(t, enable = false, ids = chromeId) {
  let now = Date.now(),
    grants = ['workspace', 'edit'];
  const calls = [];
  const app = createGateway(
    { ...env, ULTRA_CLAUDE_REDIRECT:claude, ULTRA_CHROME_ID: ids, ULTRA_REMOTE_CAPTURE: enable ? '1' : '0' },
    {
      grants: () => grants,
      clock: () => now,
      consume: (client, capture, proof) => proof === client + (capture ? 'save' : 'read'),
      call: async (body) => {
        calls.push(body);
        return body.action === 'gateway-read' ? project(db, body) : { ok: true };
      },
    },
  );
  const server = createServer((req, res) => {
    if (!req.headers['bad-host']) req.headers.host = new URL(origin).host;
    app(req, res);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const request = (path, options = {}) => fetch(base + path, { redirect: 'manual', ...options });
  const form = (path, data) =>
    request(path, { method: 'POST', headers: { origin }, body: new URLSearchParams(data) });
  const register = async (uri) =>
    request('/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ redirect_uris: [uri], token_endpoint_auth_method: 'none' }),
    });
  async function login(kind, edit, extension = chromeId) {
    const chrome = kind === 'chrome';
    const callback=kind==='claude'?claude:redirect;
    const client_id = chrome ? 'ultranote-chrome' : (await (await register(callback)).json()).client_id;
    assert(client_id);
    const redirect_uri = chrome ? 'https://' + extension + '.chromiumapp.org/mcp' : callback;
    const verifier = randomBytes(32).toString('base64url');
    const auth = {
      response_type: 'code',
      client_id,
      redirect_uri,
      code_challenge_method: 'S256',
      state: 'one',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      resource: origin + '/mcp',
      scope: edit ? 'ultranote.read ultranote.capture' : 'ultranote.read',
    };
    const page = await request('/authorize?' + new URLSearchParams(auth));
    const html = await page.text();
    assert.equal(page.status, 200, html);
    const ticket = html.match(/name="ticket" value="([^"]+)"/)[1];
    assert.equal((await form('/approve', { ticket, proof: 'invalid' })).status, 403);
    const approval = { ticket, proof: kind + (edit ? 'save' : 'read'), capture: edit ? 'yes' : '' };
    const response = await form('/approve', approval);
    assert.equal(response.status, 303);
    assert.equal((await form('/approve', approval)).status, 403);
    const result = new URL(response.headers.get('location'));
    assert.equal(result.origin + result.pathname, redirect_uri);
    assert.equal(result.searchParams.get('state'), 'one');
    const body = {
      client_id,
      redirect_uri,
      code: result.searchParams.get('code'),
      code_verifier: verifier,
      grant_type: 'authorization_code',
      resource: origin + '/mcp',
    };
    for (const change of [
      { resource: origin + '/api/db' },
      { code_verifier: 'x'.repeat(43) },
      { redirect_uri: origin },
    ]) {
      assert.equal((await form('/token', { ...body, ...change })).status, 400);
    }
    const exchanged = await form('/token', body);
    const token = await exchanged.json();
    assert.equal(exchanged.status, 200, JSON.stringify(token));
    assert.equal((await form('/token', body)).status, 400);
    return { ...token, client_id };
  }
  async function client(token) {
    const c = new Client({ name: 'test', version: '1' });
    await c.connect(
      new StreamableHTTPClientTransport(new URL(base + '/mcp'), {
        requestInit: { headers: { Authorization: 'Bearer ' + token } },
      }),
    );
    t.after(() => c.close());
    return c;
  }
  return {
    request,
    form,
    register,
    login,
    client,
    calls,
    tick: () => (now += 601000),
    disable: () => (grants = []),
  };
}
test('gateway isolates routes and clients, issues narrow read tokens and denies undeclared calls', async (t) => {
  for (const config of [
    { ULTRA_GATEWAY_ORIGIN: 'http://localhost' },
    { ULTRA_CHROME_ID: '*' },
    { ULTRA_CHROME_ID: chromeId + ',*' },
    { ULTRA_CHATGPT_REDIRECT: 'https://evil.example/' },
  ])
    assert.throws(() => configuration({ ...env, ...config }));
  const { request, register, login, client, calls, tick } = await start(t);
  for (const path of [
    '/api/db',
    '/api/actions',
    '/api/extension/chrome.zip',
    '/login',
    '/data.json',
    '/api/attachments/1',
    '/',
  ])
    assert.equal((await request(path)).status, 404);
  assert.equal((await request('/mcp', { headers: { origin: 'https://bad.example' } })).status, 403);
  assert.equal((await request('/mcp', { headers: { 'bad-host': '1' } })).status, 421);
  const challenge = await request('/mcp');
  assert.equal(challenge.status, 401);
  assert.match(challenge.headers.get('www-authenticate'), /oauth-protected-resource\/mcp/);
  const metadata = await (await request('/.well-known/oauth-protected-resource/mcp')).json();
  assert.equal(metadata.resource, origin + '/mcp');
  assert.deepEqual(metadata.scopes_supported, ['ultranote.read']);
  assert.equal((await register(redirect + 'x')).status, 400);
  const token = await login('chatgpt', false);
  const c = await client(token.access_token);
  assert.deepEqual(
    (await c.listTools()).tools.map((t) => t.name),
    ['search', 'fetch'],
  );
  const search = await c.callTool({ name: 'search', arguments: { query: 'robot' } });
  assert.equal(search.structuredContent.results.length, 2);
  const item = await c.callTool({ name: 'fetch', arguments: { id: 'notes:1' } });
  assert.equal(item.structuredContent.text, 'Trajectory');
  assert(!JSON.stringify(item).includes('private'));
  assert((await c.callTool({ name: 'fetch', arguments: { id: 'notes:2' } })).isError);
  const count = calls.length;
  for (const name of ['capture_task', 'save_chat', 'record_trash', 'records_list'])
    assert((await c.callTool({ name, arguments: {} })).isError);
  assert.equal(calls.length, count);
  tick();
  assert.equal(
    (await request('/mcp', { headers: { Authorization: 'Bearer ' + token.access_token } })).status,
    401,
  );
});
test('Chrome capture requires opt-in, grants are live, and refresh rotation detects reuse', async (t) => {
  const { login, client, request, form, calls, disable } = await start(t, true);
  const token = await login('chrome', true);
  const c = await client(token.access_token);
  assert.equal((await c.listTools()).tools.length, 5);
  const args = {
    day: '2026-12-20',
    text: 'test',
    requestId: '5'.repeat(32),
    url: 'https://example.org/paper',
  };
  const response = await c.callTool({ name: 'save_highlight', arguments: args });
  assert(response.structuredContent.ok);
  assert.deepEqual(calls[0], { action: 'append', ...args });
  const chat={title:'Workshop',text:'Approved text',requestId:'6'.repeat(32),destination:'study'};
  assert((await c.callTool({name:'save_chat',arguments:chat})).structuredContent.ok);
  assert.deepEqual(calls[1],{action:'workspace',name:'save_chat',input:chat});
  assert((await c.callTool({name:'save_chat',arguments:{...chat,destination:'project'}})).isError);
  assert(
    (await c.callTool({ name: 'save_highlight', arguments: { ...args, url: 'file:///tmp/home' } })).isError,
  );
  const refresh = {
    client_id: token.client_id,
    refresh_token: token.refresh_token,
    grant_type: 'refresh_token',
  };
  assert.equal((await form('/token', { ...refresh, scope: 'admin' })).status, 400);
  const next = await (await form('/token', refresh)).json();
  assert(next.access_token);
  const check = (token) => request('/mcp', { headers: { Authorization: 'Bearer ' + token } });
  assert.equal((await check(next.access_token)).status, 405);
  assert.equal((await form('/token', refresh)).status, 400);
  assert.equal((await check(next.access_token)).status, 401);
  const read = await login('chrome', false);
  assert.equal((await (await client(read.access_token)).listTools()).tools.length, 2);
  disable();
  assert.equal((await check(read.access_token)).status, 405);
  assert.equal(
    (
      await request('/mcp', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + read.access_token, 'content-type': 'application/json' },
        body: '{}',
      })
    ).status,
    503,
  );
  await form('/revoke', { client_id: read.client_id, token: read.refresh_token });
  assert.equal((await check(read.access_token)).status, 401);
});

test('one-time owner proof is bound to both client and scope', (t) => {
  const fs = require('node:fs');
  const home = fs.mkdtempSync('/tmp/un-owner-');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  require('node:child_process').execFileSync(
    process.execPath,
    [
      '-e',
      `
  const {issue,consume}=require('./gateway/approve');
  const assert=require('node:assert/strict');
  const proof=issue('chrome',false);
  assert.equal(consume('chatgpt',false,proof),false);
  assert.equal(consume('chrome',true,proof),false);
  assert.equal(consume('chrome',false,proof),true);
  assert.equal(consume('chrome',false,proof),false);
 `,
    ],
    { cwd: require('node:path').resolve(__dirname, '..'), env: { HOME: home } },
  );
});

test('multiple Chrome installations use independent exact redirects with no wildcard', async (t) => {
  const second = 'b'.repeat(32),
    other = 'c'.repeat(32);
  const { request, login } = await start(t, false, chromeId + ', ' + second);
  for (const id of [chromeId, second]) {
    assert((await login('chrome', false, id)).access_token);
    assert.equal((await request('/mcp', { headers: { origin: 'chrome-extension://' + id } })).status, 401);
  }
  assert.equal((await request('/mcp', { headers: { origin: 'chrome-extension://' + other } })).status, 403);
  const params = new URLSearchParams({
    client_id: 'ultranote-chrome',
    redirect_uri: 'https://' + other + '.chromiumapp.org/mcp',
    response_type: 'code',
    code_challenge_method: 'S256',
    state: 'one',
    code_challenge: 'a'.repeat(43),
  });
  assert.equal((await request('/authorize?' + params)).status, 400);
});

test('Claude requires the configured exact callback and capture approval',async t=>{
  assert.throws(()=>configuration({...env,ULTRA_CLAUDE_REDIRECT:claude+'?redirect=bad'}));
  const {login,client,register}=await start(t,true);
  assert.equal((await register(claude+'/extra')).status,400);
  const token=await login('claude',true);
  const c=await client(token.access_token);
  assert((await c.listTools()).tools.some(tool=>tool.name==='save_chat'));
});
