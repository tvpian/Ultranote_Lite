const { randomUUID, createHash } = require('node:crypto');
const fs = require('node:fs');
const plan = require('./day-plan');
const { measure } = require('./review');
const { readingItem } = require('./link-labels');
const version = (row) => createHash('sha256').update(JSON.stringify(row)).digest('hex');
const live = (r) => !r.deletedAt;
const summary = (r) => ({
  id: r.id,
  title: r.title || r.name || r.type,
  version: version(r),
  type: r.type,
  status: r.status,
  updatedAt: r.updatedAt,
  due: r.due,
  month: r.month,
  projectId: r.projectId,
  noteId: r.noteId,
  dateIndex: r.dateIndex,
  notebookId: r.notebookId,
});
function check(condition, message, status = 400) {
  if (!condition) throw Object.assign(Error(message), { publicStatus: status });
}
function scheduled(m, day) {
  return (
    live(m) &&
    m.month === day.slice(0, 7) &&
    (!m.days?.length || m.days.includes(new Date(day + 'T12:00Z').getUTCDay()))
  );
}
function records(name, b, { read, write, jobs, attachmentPath }) {
  if (name === 'lab_schema') return require('./lab-schema').kinds;
  const db = read();
  check(db, 'Open the workspace first.', 503);
  const rows = (k) => (db[k] ??= []);
  const get = (key, id) => rows(key).find((r) => r.id === id && live(r));
  const page = (list) => ({
    total: list.length,
    items: list.slice(b.offset || 0, (b.offset || 0) + (b.limit || 30)),
  });
  const now = new Date().toISOString();
  const fresh = () => ({ id: randomUUID(), createdAt: now, updatedAt: now });
  const log = (type, row) => {
    const activity = rows('activity');
    activity.push({
      id: randomUUID(),
      ts: now,
      type,
      entityId: row.id,
      entityType: type.split(':')[0],
      detail: { title: row.title || row.name || '' },
    });
    if (activity.length > 2000) db.activity = activity.slice(-2000);
  };
  const persist = () => {
    for (const k of ['notes', 'tasks', 'links', 'projects', 'notebooks', 'monthly', 'templates'])
      check(!(db[k]?.length > 50000), 'Collection size exceeds sync limit.', 413);
    check(write(db), 'Could not persist the change.', 500);
  };
  if (name === 'save_chat')
    return require('./chat-capture').capture(b, db, {read,write,jobs,attachmentPath}, records, check);
  if (name === 'tags_list') {
    const tags = new Map();
    for (const k of ['notes', 'tasks', 'links', 'monthly', 'templates', 'projects']) {
      for (const row of rows(k).filter(live))
        for (const tag of new Set(row.tags || [])) {
          const counts = tags.get(tag) || {};
          counts[k] = (counts[k] || 0) + 1;
          tags.set(tag, counts);
        }
    }
    return { tags: Array.from(tags, ([tag, counts]) => ({ tag, counts })) };
  }
  if (name === 'template_render') {
    const template = get('templates', b.id);
    check(template, 'Template not found.', 404);
    const project = b.projectId && get('projects', b.projectId);
    check(!b.projectId || project, 'Project not found.', 404);
    const values = {
      Title: b.title,
      Date: new Date(b.day + 'T12:00:00').toLocaleDateString(),
      'Project Name': project?.name || '',
    };
    return { content: template.content.replace(/\[(Title|Date|Project Name)\]/g, (_, k) => values[k]) };
  }
  if (name === 'reference_prompts') return { prompts: db.agentPrompts || [] };
  if (name.startsWith('research_'))
    return require('./workspace-research')(name, b, { db, check, persist, version, log });
  const pref = () =>
    Object.fromEntries(
      ['dailyTemplate', 'scratchpad', 'theme', 'rollover', 'autoReload', 'noteViewMode']
        .filter((k) => Object.hasOwn(db.settings || {}, k))
        .map((k) => [k, db.settings[k]]),
    );
  if (name.startsWith('preferences_')) {
    if (name === 'preferences_update') {
      check(b.version === version(pref()), 'Settings changed. Reload first.', 409);
      Object.assign((db.settings ??= {}), b.changes);
      persist();
    }
    return { preferences: pref(), version: version(pref()) };
  }
  if (name === 'records_list') {
    const keys = ['projectId', 'notebookId', 'noteId', 'type', 'status', 'month', 'dateIndex'];
    const q = b.query?.toLowerCase();
    const list = rows(b.collection).filter(
      (r) =>
        !!r.deletedAt === !!b.trash &&
        keys.every((k) => b[k] === undefined || r[k] === b[k]) &&
        (!b.tag || r.tags?.includes(b.tag)) &&
        (!q ||
          [r.title, r.name, r.content, r.description, r.url, r.journal, r.tags]
            .join(' ')
            .toLowerCase()
            .includes(q)),
    );
    list.sort((a, b) => String(b.updatedAt || b.ts || '').localeCompare(String(a.updatedAt || a.ts || '')));
    const result = page(list);
    if (b.collection !== 'activity') result.items = result.items.map(summary);
    return result;
  }
  if (name === 'workspace_map') {
    const result = page(rows('notes').filter(live));
    result.items = result.items.map((n) => ({
      ...summary(n),
      links: n.links || [],
      tags: n.tags || [],
      sources: n.reader?.links || [],
    }));
    return result;
  }
  if (name === 'work_history') {
    const log = db.workLog || {};
    const entries = (log.entries || []).filter(
      (e) =>
        live(e) &&
        (!b.projectId || b.projectId === e.projectId) &&
        (!b.start || e.day >= b.start) &&
        (!b.end || e.day <= b.end),
    );
    return {
      ...page(entries),
      reports: b.projectId
        ? []
        : (log.reports || []).filter((r) => (!b.start || r.end >= b.start) && (!b.end || r.start <= b.end)),
    };
  }
  if (name === 'day_overview') {
    const { rows: items, focus } = plan.snapshot(db, b.day),
      seen = new Set();
    const review = (t) => ({
      id: t.id,
      version: t.updatedAt || t.createdAt || '',
      title: t.title,
      status: t.status,
    });
    return {
      daily: db.notes.find((n) => live(n) && n.type === 'daily' && n.dateIndex === b.day)?.id,
      review: plan
        .enrich(items)
        .map(({ t, origin, when, duplicate, link }) => ({
          ...review(t),
          origin,
          when,
          duplicate,
          url: link?.href,
        })),
      focus: focus.map(review),
      due: db.tasks.filter((t) => live(t) && t.status === 'TODO' && t.due && t.due <= b.day).map(summary),
      routines: rows('monthly')
        .filter((m) => scheduled(m, b.day) && !seen.has(m.title) && seen.add(m.title))
        .map((m) => ({ ...summary(m), done: !!m.completions?.[b.day] })),
    };
  }
  if (name === 'period_review') {
    const days = (Date.parse(b.end) - Date.parse(b.start)) / 86400000 + 1;
    check(days > 0 && days <= 366, 'Use an ordered period up to 366 days.');
    const stats = measure(b.end, days, db.tasks, rows('monthly'), db.notes);
    const journal = db.notes.filter(
      (n) => live(n) && n.type === 'daily' && n.dateIndex >= b.start && n.dateIndex <= b.end,
    );
    return {
      prior: stats.prior,
      streak: stats.streak,
      created: stats.created.map(summary),
      counts: stats.counts.map((r) => ({ day: r.k, tasks: r.tasks.length, routines: r.habits.length })),
      finished: stats.finished.map(summary),
      journals: journal.map(summary),
      overdue: db.tasks.filter((t) => live(t) && t.status === 'TODO' && t.due && t.due < b.end).map(summary),
      reading: rows('links').filter(live).map(summary),
    };
  }
  if (name === 'monthly_copy') {
    check(b.from !== b.to, 'Choose different months.');
    const added = [],
      list = rows('monthly');
    const key = (r) => JSON.stringify([r.title, [...(r.days || [])].sort()]);
    const existing = new Set(list.filter((r) => live(r) && r.month === b.to).map(key));
    for (const r of list.filter((r) => live(r) && r.month === b.from)) {
      if (existing.has(key(r))) continue;
      existing.add(key(r));
      const copy = {
        ...fresh(),
        month: b.to,
        title: r.title,
        days: r.days || [],
        description: r.description || '',
        tags: r.tags || [],
        completions: {},
        subtasks: (r.subtasks || []).map((s) => ({ id: randomUUID(), title: s.title, status: 'TODO' })),
      };
      list.push(copy);
      added.push(summary(copy));
      log('monthly:create', copy);
    }
    if (added.length) persist();
    return { added };
  }
  if (name === 'attachment_read') {
    const file = attachmentPath(b.id);
    check(file && fs.existsSync(file), 'Attachment unavailable.', 404);
    const fd = fs.openSync(file, 'r');
    try {
      const size = fs.fstatSync(fd).size,
        offset = b.offset || 0;
      check(offset <= size, 'Invalid byte offset.');
      const buf = Buffer.alloc(Math.min(384 * 1024, size - offset));
      const end = offset + fs.readSync(fd, buf, 0, buf.length, offset);
      return {
        size,
        data: buf.subarray(0, end - offset).toString('base64'),
        nextOffset: end < size ? end : null,
      };
    } finally {
      fs.closeSync(fd);
    }
  }
  const create = name.endsWith('_create'),
    update = name.endsWith('_update');
  const key =
    create || update
      ? name.split('_')[0]
      : b.collection || { task_comment: 'tasks', monthly_check: 'monthly' }[name] || 'notes';
  const list = rows(key);
  const row = create ? fresh() : list.find((r) => r.id === b.id);
  check(row, 'Record unavailable.', 404);
  const result = () => ({ record: row, version: version(row) });
  if (name === 'record_get') return result();
  if (!create) {
    check(version(row) === b.version, 'Record changed. Read it again and compare before saving.', 409);
    check(live(row) || name === 'record_trash', 'Restore the record first.', 409);
  }
  const at = new Date(Math.max(Date.now(), (Date.parse(row.updatedAt) || 0) + 1)).toISOString();
  const before = row.status,
    oldUrl = row.url;
  let files;
  if (name === 'note_duplicate') {
    const copy = {
      ...fresh(),
      title: b.title || row.title + ' (copy)',
      content: row.content || '',
      tags: row.tags || [],
      type: ['idea', 'page'].includes(row.type) ? row.type : 'note',
      notebookId: row.notebookId || null,
      projectId: row.projectId || null,
      dateIndex: null,
      pinned: false,
      links: row.links || [],
      attachments: [],
    };
    list.push(copy);
    log('note:create', copy);
    persist();
    return { record: copy, version: version(copy) };
  }
  if (name === 'record_trash') {
    check(
      !row.system && !row.tags?.includes('system') && !(key === 'notebooks' && row.name === 'People'),
      'System records are managed in the app.',
    );
    if (b.action === 'trash' && key === 'notebooks')
      check(
        !list.some((n) => live(n) && n.parentId === row.id) &&
          !db.notes.some((n) => live(n) && n.notebookId === row.id),
        'Move live pages before trashing this notebook.',
      );
    if (b.action === 'trash' && key === 'projects')
      check(
        ![...db.tasks, ...db.notes].some((n) => live(n) && n.projectId === row.id),
        'Archive the project instead of orphaning tasks or notes.',
      );
    if (b.action === 'trash' && key === 'notes')
      check(
        !db.tasks.some((t) => live(t) && t.noteId === row.id),
        'Move linked tasks before trashing this note.',
      );
    row.deletedAt = b.action === 'trash' ? at : null;
  } else if (name === 'note_append') {
    const field = b.field || 'content';
    check(field !== 'journal' || row.type === 'daily', 'Journal belongs to a daily note.');
    row[field] = [row[field], b.text].filter(Boolean).join('\n\n');
  } else if (name === 'task_comment') {
    (row.journal ??= []).push({ at, kind: 'note', text: b.text });
  } else if (name === 'monthly_check') {
    check(scheduled(row, b.day), 'Not scheduled on that date.');
    row.completions ??= {};
    if (b.done) row.completions[b.day] = true;
    else delete row.completions[b.day];
  } else if (name === 'attachment_add') {
    const m =
      /^data:(image\/(?:png|jpeg|webp|gif)|application\/pdf|text\/plain|audio\/(?:mpeg|wav|ogg|webm|mp4)|video\/(?:mp4|webm));base64,([A-Za-z0-9+/]+=*)$/.exec(
        b.data,
      );
    check(m, 'Supply a supported file as a base64 data URL.');
    const bytes = Buffer.from(m[2], 'base64');
    check(
      bytes.length && bytes.length <= 10485760 && bytes.toString('base64') === m[2],
      'Invalid file or size over 10 MiB.',
    );
    const file = { id: randomUUID(), type: m[1], name: b.name, size: bytes.length, createdAt: now };
    (row.attachments ??= []).push(file);
    const target = attachmentPath(file.id);
    files = [
      [target, bytes],
      [target.replace(/\.bin$/, '.meta.json'), JSON.stringify({ type: m[1], name: b.name })],
    ];
  } else if (name === 'attachment_detach') {
    check(
      row.attachments?.some((f) => f.id === b.file),
      'Attachment not present.',
    );
    check(
      !row.annotations?.some((a) => a.file === b.file) && row.reader?.position?.file !== b.file,
      'This file has active reader references.',
    );
    row.attachments = row.attachments.filter((f) => f.id !== b.file);
  } else {
    check(create || update, 'Unknown action.');
    const changes = create ? b : b.changes;
    if (key === 'links' && changes.url) {
      const target = new URL(changes.url);
      check(!target.username && !target.password, 'Do not store credentials in URLs.');
    }
    check(Object.keys(changes).length, 'Select fields to change.');
    if (create) {
      Object.assign(
        row,
        {
          notes: {
            content: '',
            type: 'note',
            tags: [],
            dateIndex: null,
            projectId: null,
            pinned: false,
            attachments: [],
            links: [],
          },
          projects: { description: '', tags: [], archivedAt: null },
          monthly: { days: [], completions: {}, description: '', subtasks: [] },
          tasks: {
            priority: 'medium',
            status: 'TODO',
            due: null,
            projectId: null,
            noteId: null,
            description: '',
            subtasks: [],
            tags: [],
            completedAt: null,
            manualTask: true,
          },
          templates: { content: '', description: '', tags: [] },
          notebooks: { description: '' },
          links: { description: '', status: 'NEW', tags: [], pinned: false },
        }[key],
      );
    }
    for (const [field, col] of [
      ['projectId', 'projects'],
      ['notebookId', 'notebooks'],
      ['noteId', 'notes'],
    ])
      if (changes[field]) check(get(col, changes[field]), 'Unknown ' + field);
    if (changes.links)
      check(
        changes.links.every((id) => get('notes', id)),
        'Unknown linked note.',
      );
    if (update && key === 'notes')
      for (const field of ['content', 'journal']) {
        if (changes[field] !== undefined && row[field]?.length >= 500)
          check(
            changes[field].length >= row[field].length / 2,
            'Large reductions require review in the app.',
            409,
          );
      }
    if (update && key === 'monthly' && changes.month)
      check(changes.month === row.month, 'Use monthly_copy to preserve completion history.');
    Object.assign(row, changes);
    if (row.subtasks)
      for (const s of row.subtasks) {
        s.id ??= randomUUID();
        s.status ??= 'TODO';
      }
    if (key === 'notebooks' && (row.system || row.name === 'People'))
      check(false, 'Manage system notebooks in the app.');
    if (key === 'notebooks' && changes.parentId) {
      const seen = new Set([row.id]);
      for (let parent = row.parentId; parent;) {
        const book = get('notebooks', parent);
        check(
          book && !book.system && book.name !== 'People' && !seen.has(parent),
          'Invalid notebook parent or cycle.',
        );
        seen.add(parent);
        parent = book.parentId;
      }
    }
    if (key === 'projects' && changes.archived !== undefined) {
      row.archivedAt = row.archived ? at : null;
      delete row.archived;
    }
    if (key === 'notes') {
      check(
        row.type === 'daily' ||
          (!row.dateIndex && changes.journal === undefined && changes.mood === undefined),
        'Choose type daily for journal fields.',
      );
      if (row.type === 'daily') {
        check(plan.valid(row.dateIndex), 'Supply dateIndex for a daily note.');
        if (create) row.content = b.content ?? db.settings?.dailyTemplate ?? '';
      }
      if (row.type === 'page') check(row.notebookId, 'Choose a notebook for this page.');
      if (row.type === 'person') {
        let book = rows('notebooks').find((n) => live(n) && n.name === 'People');
        if (!book) {
          book = { ...fresh(), name: 'People', emoji: '👥' };
          db.notebooks.push(book);
        }
        check(
          !list.some(
            (n) => live(n) && n.notebookId === book.id && n.title?.toLowerCase() === row.title.toLowerCase(),
          ),
          'Person already exists.',
          409,
        );
        row.notebookId = book.id;
        row.type = 'page';
        row.tags = [...new Set([...row.tags, 'person'])];
      }
      if (row.type === 'paper') {
        row.type = 'note';
        row.tags = [...new Set([...row.tags, 'paper'])];
      }
    }
    if (key === 'tasks') {
      if (changes.subtasks?.length && changes.status === undefined && row.status !== 'FILED')
        row.status = changes.subtasks.every((s) => s.status === 'DONE') ? 'DONE' : 'TODO';
      if (changes.due !== undefined || changes.repeat !== undefined) row.repeatDay = null;
      if (row.dayScheduled && !row.due) row.dayScheduled = false;
      if (changes.noteId !== undefined || changes.projectId !== undefined) row.focusDay = null;
      if (row.status !== before) {
        row.completedAt = row.status === 'DONE' ? at : null;
        row.droppedAt = row.status === 'DROPPED' ? at : null;
        if (['DROPPED', 'BACKLOG'].includes(row.status)) row.focusDay = null;
        if (row.status === 'DONE' && row.repeat && !row.nextTaskId) {
          check(b.day || row.due, 'Specify day for a repeating task.');
          const next = plan.repeat(row, b.day);
          if (next) {
            const task = {
              ...fresh(),
              ...next,
              title: row.title,
              description: row.description || '',
              priority: row.priority || 'medium',
              repeat: row.repeat,
              projectId: row.projectId,
              noteId: null,
              status: 'TODO',
              completedAt: null,
              tags: row.tags || [],
              subtasks: (row.subtasks || []).map((s) => ({
                id: randomUUID(),
                title: s.title,
                status: 'TODO',
              })),
            };
            row.nextTaskId = task.id;
            list.push(task);
            log('task:create', task);
          }
        }
      }
    }
  }
  if (live(row) && key === 'notes' && row.type === 'daily')
    check(
      !list.some((n) => n !== row && live(n) && n.type === 'daily' && n.dateIndex === row.dateIndex),
      'Daily note already exists.',
      409,
    );
  if (key === 'links' && row.url !== oldUrl) {
    const link = readingItem(row.url);
    check(link, 'Invalid URL.');
    check(
      !list.some((l) => l !== row && live(l) && readingItem(l.url || '')?.key === link.key),
      'Already in Reading.',
      409,
    );
    delete row.metadata;
  }
  if (create) list.push(row);
  row.updatedAt = at;
  log(
    (key === 'monthly' ? key : key.slice(0, -1)) +
      ':' +
      (create ? 'create' : name === 'record_trash' ? b.action : 'update'),
    row,
  );
  const written = [];
  try {
    for (const [path, bytes] of files || []) {
      fs.writeFileSync(path, bytes, { flag: 'wx' });
      written.push(path);
    }
    persist();
  } catch (err) {
    for (const path of written)
      try {
        fs.unlinkSync(path);
      } catch {}
    throw err;
  }
  if (key === 'links' && row.url !== oldUrl) jobs.auto(row);
  return result();
}
module.exports = { records };
