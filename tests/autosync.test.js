const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

test('sync preserves live editors, drops hard deletions and skips unchanged renders', async () => {
  const note = { id: 'live', title: 'first', updatedAt: '2026-01-01' };
  const notes = [{ id: 'removed' }, note];
  let renders = 0;
  const context = {
    db: { notes, settings: { autoReload: false } },
    _hardDeletedIds: new Set(['removed']),
    fetchDB: async () => ({
      notes: [{ id: 'removed' }, { ...note, title: 'second', updatedAt: '2026-01-02' }, { id: 'new' }],
      settings: { autoReload: true }
    }),
    render: () => renders++,
  };
  context.window = context;
  vm.runInNewContext(fs.readFileSync(require.resolve('../autosync.js'), 'utf8'), context);
  await context.manualSync();
  assert.equal(context.db.notes, notes);
  assert.equal(notes[0], note);
  assert.equal(note.title, 'second');
  assert.deepEqual(notes.map(n => n.id), ['live', 'new']);
  assert.equal(context.db.settings.autoReload, false);
  await context.manualSync();
  assert.equal(renders, 1);
});
