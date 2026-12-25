// Use the browser's Markdown grammar, exact templates and per-line mutations.
module.exports = function research(name, b, { db, check, persist, version, log }) {
  const r = require('./research-mode')(db);
  if (name === 'research_setup') {
    r.ensureResearchScaffold(db);
    persist();
    return { ok: true };
  }
  if (name === 'research_page') {
    const { day, kind } = b;
    const topic = kind === 'topic',
      paper = kind === 'paper';
    const label = b.title || '';
    check(kind === 'synthesis' || (label && !/[\r\n]/.test(label)), 'Provide a single-line title.');
    check(!topic || !label.includes('·'), 'Topic names cannot contain the filing separator.');
    const title = topic ? '🗺️ Topic Map — ' + label : paper ? label : '📊 Synthesis — ' + day.slice(0, 7);
    const content = topic
      ? r.topicMap(label)
      : paper
        ? r.PAPER_TEMPLATE.replace('{TITLE}', () => label).replace('{DATE}', day)
        : r.SYNTH_TEMPLATE.replace('📊 Monthly Synthesis — Template', title);
    const tags = topic
      ? [
          'research',
          'topic-map',
          label
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, ''),
        ].filter(Boolean)
      : ['research', kind];
    const count = db.notes.length;
    const record = r.ensurePage({ title, content, tags, notebookId: r.ensureNotebook('🔬 Research').id });
    if (db.notes.length !== count) {
      log('note:create', record);
      persist();
    }
    return { record, version: version(record), created: db.notes.length !== count };
  }
  const inbox = db.notes.find((n) => !n.deletedAt && n.title === '📥 Inbox');
  check(inbox, 'Run research_setup first.', 404);
  const snapshot = () => ({
    id: inbox.id,
    version: version(inbox),
    items: r.parseInboxLines(inbox),
    trash: r.parseTrashedInboxLines(inbox),
  });
  const before = snapshot();
  if (name === 'research_queue') return before;
  check(before.version === b.version, 'Inbox changed. Reload before triage.', 409);
  const i = b.index,
    line = b.action === 'restore' ? before.trash[i] : before.items[i];
  check(line, 'Unknown line.');
  const body = r.stripDeferPrefix(line.text);
  const prior = r.extractFiledTopic(body);
  const map = (topic) =>
    db.notes.find(
      (n) => !n.deletedAt && n.notebookId === inbox.notebookId && n.title === '🗺️ Topic Map — ' + topic,
    );
  switch (b.action) {
    case 'restore':
      r.restoreTrashedInboxLine(line.raw);
      break;
    case 'trash':
      r.removeInboxLineByIdx(i);
      break;
    case 'defer':
      if (line.text === body) r.deferInboxLine(i);
      break;
    case 'edit':
      check(!prior && b.text?.trim() && !/[\r\n]/.test(b.text), 'Unfile first and supply one nonempty line.');
      r.updateInboxLineText(i, b.text);
      break;
    case 'file': {
      const page = map(b.topic);
      check(
        !prior && b.topic && page && !/[\r\n·]/.test(b.topic),
        'Unfile first and select an existing topic.',
      );
      check(
        /^##\s*🔗\s*Related paper notes/im.test(page.content),
        'Topic has a custom outline. File manually.',
      );
      r.appendTopicMapSource(page, body);
      r.markInboxLineFiled(i, b.topic);
      break;
    }
    case 'unfile': {
      check(prior, 'No topic assigned.');
      const page = map(prior);
      if (page) {
        const source = r.stripFiledPrefix(body);
        const duplicate = before.items.some(
          (other, index) => index !== i && r.stripDeferPrefix(other.text) === body,
        );
        if (!duplicate) {
          // The browser helper matches substrings. Never remove unrelated bullets.
          const bullets = page.content.split('\n').filter((s) => /^\s*-\s/.test(s) && s.includes(source));
          if (bullets.length === 1 && bullets[0].trim() === '- ' + source) r.removeTopicMapSource(page, body);
        }
      }
      r.unfileInboxLine(i);
      break;
    }
    default:
      check(false, 'Unknown triage action.');
  }
  log('note:update', inbox);
  persist();
  return snapshot();
};
