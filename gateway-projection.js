// The only remote read projection. No settings, history, work entries, binaries or journal fields.
const { workspaceSources, searchSources } = require('./sources');
function project(db, { name, input }) {
  const sources = workspaceSources(db);
  for (const r of db.links || []) {
    if (r.deletedAt) continue;
    sources.push({
      id: 'links:' + r.id,
      title: r.title || r.metadata?.title || 'Reading',
      text: [r.url, r.description, r.status, ...(r.tags || [])].filter(Boolean).join('\n'),
    });
  }
  if (name === 'search' && typeof input?.query === 'string' && input.query.trim()) {
    const results = searchSources(sources, input.query.slice(0, 300), 10).map(({ id, title, text }) => ({
      id,
      title,
      snippet: text.slice(0, 450),
    }));
    return { results };
  }
  if (name === 'fetch') {
    const s = sources.find((s) => s.id === input?.id);
    if (s)
      return {
        id: s.id,
        title: s.title.slice(0, 500),
        text: s.text.slice(0, 40000),
        truncated: s.text.length > 40000,
      };
  }
  return { error: 'Record unavailable.' };
}
module.exports = { project };
