// Public boundary test. Never request a record or supply credentials.
const { configuration } = require('./server');
async function check(origin) {
  const request = (path, method = 'GET') =>
    fetch(origin + path, { method, redirect: 'manual', signal: AbortSignal.timeout(10000) });
  for (const path of ['/', '/api/db', '/api/actions', '/login', '/api/attachments/test', '/data.json']) {
    const response = await request(path, 'HEAD');
    if (response.status !== 404)
      throw Error(path + ' did not return 404. Stop the tunnel and verify its target.');
  }
  const challenge = await request('/mcp');
  if (
    challenge.status !== 401 ||
    !challenge.headers.get('www-authenticate')?.includes(origin + '/.well-known/oauth-protected-resource/mcp')
  )
    throw Error('Missing authenticated MCP challenge.');
  const resource = await (await request('/.well-known/oauth-protected-resource/mcp')).json();
  const issuer = await (await request('/.well-known/oauth-authorization-server')).json();
  if (
    resource.resource !== origin + '/mcp' ||
    issuer.authorization_endpoint !== origin + '/authorize' ||
    issuer.token_endpoint !== origin + '/token' ||
    !issuer.code_challenge_methods_supported?.includes('S256')
  )
    throw Error('Incorrect public OAuth discovery.');
  console.log('Gateway reachable. MCP requires authorization. Private app paths returned 404.');
  console.log('MCP URL', resource.resource);
}
if (require.main === module) {
  const origin = process.argv[2] || process.env.ULTRA_GATEWAY_ORIGIN;
  configuration({
    ULTRA_GATEWAY_ORIGIN: origin,
    ULTRA_CHATGPT_REDIRECT: 'https://chatgpt.com/connector_platform_oauth_redirect',
  });
  check(origin).catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
module.exports = { check };
