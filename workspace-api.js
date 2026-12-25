const { tools, actions } = require('./workspace-catalog');
const { records } = require('./workspace-records');
const { z } = require('zod/v4');

function install(app, routes, dependencies) {
  app.get('/api/actions', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({
      workflows: require('./workspace-prompts'),
      actions: Array.from(tools.values(), (t) => ({
        name: t.name,
        description: t.description,
        permissions: t.flags,
        inputSchema: z.toJSONSchema(t.schema),
      })),
    });
  });
  function execute(req, res, name, input, permissions) {
    res.set('Cache-Control', 'no-store');
    const tool = tools.get(name);
    if (!tool) return res.status(404).json({ error: 'Unknown workspace action.' });
    if (
      permissions &&
      (!permissions.includes('workspace') || tool.flags.some((f) => !permissions.includes(f)))
    )
      return res.status(403).json({ error: 'Action not enabled in the server pairing.' });
    const parsed = tool.schema.safeParse(input);
    if (!parsed.success)
      return res.status(400).json({
        error: parsed.error.issues
          .slice(0, 4)
          .map((i) => i.path.join('.') + ' ' + i.message)
          .join(', '),
      });
    const body = parsed.data;
    if (!tool.route) {
      try {
        return res.json(records(name, body, dependencies));
      } catch (e) {
        return res
          .status(e.publicStatus || 500)
          .json({ error: e.publicStatus ? e.message : 'Workspace action failed.' });
      }
    }
    // The path and verb always come from the catalog. Reuse the actual
    // application handlers and their existing validation and job queues.
    if (actions[name]) body.action = actions[name];
    const get = tool.route.startsWith('GET ');
    res.locals.workspaceAction = name;
    req.body = body;
    req.method = get ? 'GET' : 'POST';
    req.url = '/api/' + (get ? tool.route.slice(4) : tool.route);
    if (name === 'note_history') req.url = '/api/history/' + encodeURIComponent(body.id);
    if (name === 'arxiv_lookup') req.url += '?' + new URLSearchParams({ id: body.id });
    routes(req, res, (err) => {
      if (!res.headersSent) res.status(500).json({ error: err ? 'Service failed.' : 'Service unavailable.' });
    });
  }
  app.post('/api/actions/:name', (req, res) => execute(req, res, req.params.name, req.body));
  return execute;
}
module.exports = { install };
