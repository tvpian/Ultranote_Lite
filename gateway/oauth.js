const { randomBytes } = require('node:crypto');
const {
  InvalidGrantError,
  InvalidClientMetadataError,
  InvalidScopeError,
  InvalidTargetError,
  InvalidTokenError,
  InvalidRequestError,
} = require('@modelcontextprotocol/sdk/server/auth/errors.js');
const opaque = () => randomBytes(32).toString('base64url');
const read = 'ultranote.read',
  write = 'ultranote.capture';
function oauth({ origin, chromeIds, redirect, claude, allowCapture, consume, clock = Date.now }) {
  const resource = new URL('/mcp', origin);
  const clients = new Map(),
    pending = new Map(),
    codes = new Map(),
    tokens = new Map(),
    refresh = new Map();
  const scopes = allowCapture ? [read, write] : [read];
  const get = (map, key) => {
    const row = map.get(key);
    if (row && row.until > clock()) return row;
    map.delete(key);
  };
  function put(map, data, seconds) {
    for (const [id, row] of map) if (row.until <= clock()) map.delete(id);
    if (map.size >= 512) throw new InvalidRequestError('Too many active requests');
    const id = opaque();
    map.set(id, { ...data, until: clock() + seconds * 1000 });
    return id;
  }
  if (chromeIds.length)
    clients.set('ultranote-chrome', {
      client_id: 'ultranote-chrome',
      redirect_uris: chromeIds.map((id) => 'https://' + id + '.chromiumapp.org/mcp'),
      token_endpoint_auth_method: 'none',
    });
  function checkResource(value) {
    if (value && value.href !== resource.href) throw new InvalidTargetError('Invalid resource');
  }
  function grant(map, client, key) {
    const item = get(map, key);
    if (!item || item.clientId !== client.client_id) throw new InvalidGrantError('Expired or invalid grant');
    return item;
  }
  function revoke(family) {
    for (const map of [refresh, tokens]) for (const [key, t] of map) if (t.family === family) map.delete(key);
  }
  function mint({ clientId, scopes, family = opaque(), deadline = clock() + 7 * 86400000 }) {
    const data = { clientId, scopes, family, deadline };
    const seconds = Math.min(600, Math.floor((deadline - clock()) / 1000));
    if (seconds <= 0) throw new InvalidGrantError('Reconnect');
    return {
      token_type: 'Bearer',
      access_token: put(tokens, data, seconds),
      expires_in: seconds,
      refresh_token: put(refresh, data, (deadline - clock()) / 1000),
      scope: scopes.join(' '),
    };
  }
  const provider = {
    clientsStore: {
      getClient: async (id) => clients.get(id),
      ...((redirect || claude) && {
        registerClient: async (info) => {
          if (
            clients.size >= 128 ||
            info.redirect_uris.length !== 1 ||
            ![redirect,claude].filter(Boolean).includes(info.redirect_uris[0]) ||
            !['client_secret_post', 'none', undefined].includes(info.token_endpoint_auth_method)
          )
            throw new InvalidClientMetadataError(
              'Use the configured provider callback and supported token authentication.',
            );
          clients.set(info.client_id, info);
          return info;
        },
      }),
    },
    async authorize(client, p, res) {
      checkResource(p.resource);
      const kind = client.client_id === 'ultranote-chrome' ? 'chrome' : claude && p.redirectUri===claude ? 'claude' : 'chatgpt';
      if (
        !p.state ||
        p.state.length > 2048 ||
        !/^[A-Za-z0-9_-]{43}$/.test(p.codeChallenge) ||
        !client.redirect_uris.includes(p.redirectUri)
      )
        throw new InvalidRequestError('Check state, redirect and PKCE');
      const requested = p.scopes?.filter(Boolean) || [];
      if (requested.some((s) => !scopes.includes(s))) throw new InvalidScopeError('Unsupported scope');
      const capture = allowCapture && requested.includes(write);
      const id = put(
        pending,
        {
          kind,
          clientId: client.client_id,
          callback: p.redirectUri,
          state: p.state,
          challenge: p.codeChallenge,
          capture,
        },
        300,
      );
      res.type('html')
        .send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Connect UltraNote</title><style>body{color-scheme:dark;background:#10151c;color:#eef4ff;font:16px/1.55 system-ui;margin:9vh auto;max-width:30rem;padding:20px}code,input,button{box-sizing:border-box;display:block;width:100%;padding:12px;margin:12px 0;border-radius:9px;border:1px solid #556477;overflow-wrap:anywhere}button{background:#abe9dc;color:#0d2624;font-weight:bold}small{overflow-wrap:anywhere;color:#b4c7da}</style>
<h1>Connect ${kind === 'chrome' ? 'Chrome' : kind === 'claude' ? 'Claude' : 'ChatGPT'}</h1>
<p>This client can read live notes (including daily note content), tasks, projects and Reading links. Personal journal fields, Work Log and file downloads are excluded. Shared content may reach a cloud provider.</p>
<small>Return to ${p.redirectUri}</small>
<form action="/approve" method="post" autocomplete="off"><input type="hidden" name="ticket" value="${id}">
${capture ? '<label><input style="width:auto;display:inline" type="checkbox" name="capture" value="yes"> Also allow adding tasks, chat notes, study notes, ideas, paper summaries and source highlights for this connection</label>' : ''}
<p>Only continue if you started this connection. Run on your Linux server in a private terminal.</p><code>node gateway/approve.js ${kind}</code>
${capture ? '<p>Add <b>--capture</b> only if you checked the box above.</p>' : ''}
<label>One-time approval code<input type="password" name="proof" required maxlength="24" autocomplete="off"></label>
<button>Approve connection</button></form><p>Close this window to cancel. Access lasts up to seven days.</p>`);
    },
    async challengeForAuthorizationCode(c, key) {
      return grant(codes, c, key).challenge;
    },
    async exchangeAuthorizationCode(c, key, _, callback, aud) {
      checkResource(aud);
      const item = grant(codes, c, key);
      if (item.callback !== callback) throw new InvalidGrantError('Redirect mismatch');
      codes.delete(key);
      return mint(item);
    },
    async exchangeRefreshToken(c, key, requested, aud) {
      checkResource(aud);
      const item = grant(refresh, c, key);
      if (item.used) {
        revoke(item.family);
        throw new InvalidGrantError('Reconnect');
      }
      if (requested?.length && (!requested.includes(read) || requested.some((s) => !item.scopes.includes(s))))
        throw new InvalidScopeError('Cannot expand scope');
      item.used = true;
      item.until = clock() + 600000;
      return mint({ ...item, scopes: requested?.length ? requested : item.scopes });
    },
    async verifyAccessToken(token) {
      const item = get(tokens, token);
      if (!item) throw new InvalidTokenError('Authorization required');
      return {
        token,
        clientId: item.clientId,
        scopes: item.scopes,
        resource,
        expiresAt: Math.floor(item.until / 1000),
      };
    },
    async revokeToken(c, { token }) {
      const item = get(tokens, token) || get(refresh, token);
      if (item?.clientId === c.client_id) revoke(item.family);
    },
  };
  function approve(req, res) {
    const { ticket, proof, capture } = req.body || {};
    const flow = get(pending, ticket),
      edit = capture === 'yes';
    if (req.headers.origin !== origin || !flow || (edit && !flow.capture) || !consume(flow.kind, edit, proof))
      return res.status(403).send('Approval failed or expired. Start again from the client.');
    pending.delete(ticket);
    const url = new URL(flow.callback);
    url.searchParams.set('state', flow.state);
    url.searchParams.set('code', put(codes, { ...flow, scopes: edit ? [read, write] : [read] }, 60));
    res.redirect(303, url.href);
  }
  return { provider, approve, scopes, resource };
}
module.exports = { oauth, read, write };
