const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { once } = require('node:events');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const root = path.resolve(__dirname, '..');
const day = '2026-12-14',
  next = '2026-12-15';
const { tools } = require('../workspace-catalog');

async function fixture(t, password = '') {
  const cwd = fs.mkdtempSync('/tmp/un-api-');
  for (const file of fs.readdirSync(root))
    if (/\.(js|html|css)$/.test(file) || file === 'quotes.json')
      fs.copyFileSync(path.join(root, file), path.join(cwd, file));
  for (const dir of ['chrome-extension-agent-capture', 'opensky', 'node_modules'])
    fs.symlinkSync(path.join(root, dir), path.join(cwd, dir), 'dir');
  fs.mkdirSync(path.join(cwd, 'scripts'));
  fs.copyFileSync(path.join(root, 'scripts/opensky.js'), path.join(cwd, 'scripts/opensky.js'));
  fs.copyFileSync(path.join(root, 'data.template.json'), path.join(cwd, 'data.json'));
  const env = {
    HOME: cwd,
    PATH: process.env.PATH,
    PORT: '0',
    HOST: '127.0.0.1',
    APP_PASSWORD: password,
    AGENT_API_TOKEN: 'fixture',
    ULTRA_LINK_METADATA: '0',
  };
  const cli = (...args) => execFileSync(process.execPath, ['scripts/opensky.js', ...args], { cwd, env });
  cli('enable');
  cli('enable-workspace', 'work', 'edit', 'network', 'trash');
  const server = spawn(
    process.execPath,
    [
      '-e',
      `
    const proto=require('node:http').Server.prototype;
    const listen=proto.listen;
    proto.listen=function(...args){
      if(args[0]==='0') this.once('listening',()=>process.send(this.address().port));
      return listen.apply(this,args);
    };
    require('./server');`,
    ],
    { cwd, env, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] },
  );
  const clients = [];
  t.after(async () => {
    for (const c of clients) await c.close();
    if (server.exitCode === null) {
      server.kill();
      await once(server, 'exit');
    }
    fs.rmSync(cwd, { recursive: true, force: true });
  });
  const [port] = await Promise.race([once(server, 'message'), once(server, 'exit').then(() => [null])]);
  assert(port);
  const request = (route, body, headers = {}) =>
    fetch(
      'http://127.0.0.1:' + port + '/api/' + route,
      body
        ? {
            method: 'POST',
            body: JSON.stringify(body),
            headers: { 'content-type': 'application/json', 'x-requested-with': 'XMLHttpRequest', ...headers },
          }
        : { headers },
    );
  async function act(name, body = {}, status = 200) {
    const res = await request('actions/' + name, body);
    const result = await res.json();
    assert.equal(res.status, status, name + ' ' + JSON.stringify(result).slice(0, 300));
    return result;
  }
  async function mcp(...flags) {
    const client = new Client({ name: 'fixture', version: '1' });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        env,
        cwd,
        args: [path.join(cwd, 'mcp-server.js'), '--workspace', ...flags],
      }),
    );
    clients.push(client);
    return client;
  }
  return { request, act, cli, mcp };
}

test('regular workflow, stale guards, review, routines and repeating planner tasks', async (t) => {
  const { act, request } = await fixture(t);
  const catalog = await (await request('actions')).json();
  assert.equal(catalog.actions.length, tools.size);
  assert.equal(
    (await request('actions/tasks_create', { title: 'x' }, { 'x-requested-with': '' })).status,
    403,
  );
  const daily = await act('notes_create', {
    type: 'daily',
    dateIndex: day,
    title: 'Today',
    journal: 'private',
  });
  await act('notes_create', { type: 'daily', dateIndex: day, title: 'duplicate' }, 409);
  const noteId = daily.record.id;
  const task = await act('tasks_create', { title: 'A', noteId, repeat: 'daily' });
  const m = await act('monthly_create', { title: 'Meditate', month: '2026-12' });
  const view = await act('day_overview', { day });
  assert.equal(view.review.length, 1);
  assert.equal(view.routines.length, 1);
  await act('monthly_check', { id: m.record.id, version: m.version, done: true, day });
  assert.equal((await act('day_overview', { day: next })).routines[0].done, false);
  assert.equal((await act('monthly_copy', { from: '2026-12', to: '2027-01' })).added.length, 1);
  assert.equal((await act('monthly_copy', { from: '2026-12', to: '2027-01' })).added.length, 0);
  const { id, version } = view.review[0];
  await act('daily_review', { action: 'focus', items: [{ id, version }], day });
  await act('tasks_update', { id, version: task.version, changes: { title: 'stale' } }, 409);
  const current = await act('record_get', { collection: 'tasks', id });
  const done = { id, version: current.version, day, changes: { status: 'DONE' } };
  await act('tasks_update', done);
  await act('tasks_update', done, 409);
  const tasks = await act('records_list', { collection: 'tasks' });
  assert.equal(tasks.total, 2);
  assert(tasks.items.some((r) => r.due === next));
  const db = await (await request('db')).json();
  assert.equal(db.notes[0].journal, 'private');
  assert.equal(db.monthly[0].completions[day], true);
  assert.equal((await act('period_review', { start: day, end: next })).counts[0].routines, 1);
  await act('tasks_update', { id, version: current.version, changes: { deletedAt: 'bad' } }, 400);
});
test('canonical study, source, reader, lab, work, files, radar, original phone route', async (t) => {
  const { act, request } = await fixture(t);
  const url = 'https://example.org/robot';
  const phone = await request('capture', {
    requestId: 'a'.repeat(32),
    dest: 'note',
    day,
    clip: { url, note: 'first', title: 'Robot' },
  });
  assert.equal(phone.status, 200);
  await act('capture', {
    requestId: 'b'.repeat(32),
    dest: 'note',
    day,
    clip: { url, note: 'second', title: 'Robot' },
  });
  const { page } = await act('source_open', { url });
  const id = page.id;
  const { note } = await act('reader_open', { id });
  assert.match(note.content, /first[\s\S]*second/);
  await act('reader_change', { id, action: 'save', before: note.content, content: note.content + ' third' });
  const current = await act('record_get', { collection: 'notes', id });
  assert.match(current.record.content, /third/);
  const data = 'data:text/plain;base64,SGVsbG8=';
  const attached = await act('attachment_add', { id, version: current.version, name: 'sample.txt', data });
  const file = attached.record.attachments[0].id;
  assert.equal((await act('attachment_read', { id: file })).data, 'SGVsbG8=');
  await act('attachment_detach', { id, file, version: attached.version });
  assert((await act('note_history', { id })).length);
  const lab = await act('lab_save', { record: { kind: 'experiment', stage: 'Planned', title: 'Baseline' } });
  assert.equal((await act('lab_get')).records[0].id, lab.ids[0]);
  await act('radar_follow', { kind: 'topic', name: 'robotics', sources: [] });
  assert.equal((await act('radar_get')).watches.length, 1);
  await act('work_change', {
    action: 'add',
    day,
    id: 'e'.repeat(32),
    text: 'calibration',
    kind: 'Result',
    time: '15:00',
  });
  assert.equal((await act('work_history')).items[0].text, 'calibration');
  await act('work_change', { action: 'delete', day, id: 'e'.repeat(32) }, 400);
  await act('arxiv_lookup', { id: 'not-valid' }, 400);
});
test('HTTP authentication and MCP discovery, independent grants, client and server revocation', async (t) => {
  const { request, mcp, cli } = await fixture(t, 'test-password');
  assert.equal((await request('actions')).status, 401);
  assert.equal(
    (await request('actions/notes_create', { title: 'test' }, { Authorization: 'Bearer fixture' })).status,
    401,
  );
  const client = await mcp();
  assert.equal((await client.listPrompts()).prompts.length, 5);
  assert.match((await client.getPrompt({ name: 'daily_plan' })).messages[0].content.text, /Monthly/);
  const names = (await client.listTools()).tools.map((t) => t.name);
  assert(names.includes('day_overview'));
  for (const name of ['tasks_create', 'work_history', 'radar_follow', 'record_trash'])
    assert(!names.includes(name));
  const full = await mcp('--allow-work', '--allow-edit', '--allow-network', '--allow-trash');
  const list = (await full.listTools()).tools;
  for (const { name } of tools.values())
    assert(
      list.find((t) => t.name === name),
      name,
    );
  const call = (name, args) => full.callTool({ name, arguments: args });
  const saved = await call('notes_create', { title: 'Alice', type: 'person' });
  assert(!saved.isError, saved.content[0].text);
  const people = await call('records_list', { collection: 'notes', tag: 'person' });
  assert.equal(JSON.parse(people.content[0].text).total, 1);
  const radar = await call('radar_get', {});
  assert(!radar.isError, radar.content[0].text);
  cli('enable-workspace');
  assert((await call('notes_create', { title: 'no' })).isError);
  cli('disable-workspace');
  assert((await call('records_list', { collection: 'notes' })).isError);
});

test('research templates, filing, recovery, project and nested notebook protections', async (t) => {
  const { act } = await fixture(t);
  await act('research_setup');
  const topic = { day, kind: 'topic', title: 'Control' };
  const map = await act('research_page', topic);
  assert.equal((await act('research_page', topic)).created, false);
  assert.match((await act('research_page', { day, kind: 'paper', title: 'Agent' })).record.content, /TL;DR/);
  assert.match((await act('research_page', { day, kind: 'synthesis' })).record.title, /2026-12/);
  await act('capture', { dest: 'research', day, requestId: '4'.repeat(32), text: 'retry policy' });
  const queue = await act('research_queue');
  const index = queue.items.findIndex((i) => i.text.includes('retry policy'));
  assert(index >= 0);
  const filed = await act('research_triage', {
    index,
    version: queue.version,
    action: 'file',
    topic: 'Control',
  });
  assert.match(filed.items[index].text, /Control/);
  assert.match(
    (await act('record_get', { id: map.record.id, collection: 'notes' })).record.content,
    /retry policy/,
  );
  await act('research_triage', { index, version: queue.version, action: 'defer' }, 409);
  const unfiled = await act('research_triage', { index, version: filed.version, action: 'unfile' });
  const trash = await act('research_trash', { index, version: unfiled.version, action: 'trash' });
  const restored = await act('research_trash', { index: 0, version: trash.version, action: 'restore' });
  assert(restored.items.some((i) => i.text.includes('retry policy')));
  const parent = await act('notebooks_create', { title: 'Study' });
  const child = await act('notebooks_create', { title: 'Robot', parentId: parent.record.id });
  await act(
    'notebooks_update',
    { id: parent.record.id, version: parent.version, changes: { parentId: child.record.id } },
    400,
  );
  const project = await act('projects_create', { name: 'Robot' });
  await act('notes_create', {
    type: 'page',
    title: 'Read',
    notebookId: child.record.id,
    projectId: project.record.id,
  });
  await act(
    'record_trash',
    { collection: 'projects', id: project.record.id, version: project.version, action: 'trash' },
    400,
  );
  await act('projects_update', {
    id: project.record.id,
    version: project.version,
    changes: { archived: true },
  });
  const template = await act('templates_create', { name: 'Journal', content: 'entry' });
  const deleted = await act('record_trash', {
    collection: 'templates',
    id: template.record.id,
    version: template.version,
    action: 'trash',
  });
  assert(deleted.record.deletedAt);
  assert.equal(
    (
      await act('record_trash', {
        collection: 'templates',
        id: template.record.id,
        version: deleted.version,
        action: 'restore',
      })
    ).record.deletedAt,
    null,
  );
});

test('templates, journal updates, API validators, tag index, captures, metadata, local AI', async (t) => {
  const { act } = await fixture(t);
  const daily = await act('notes_create', { title: 'Today', type: 'daily', dateIndex: day });
  const id = daily.record.id;
  const entry = await act('note_append', { id, version: daily.version, field: 'journal', text: 'Good work' });
  assert.equal(entry.record.journal, 'Good work');
  const project = await act('projects_create', { name: 'Robotics' });
  const template = await act('templates_create', { name: 'Plan', content: '[Project Name] [Title]' });
  assert.equal(
    (
      await act('template_render', {
        id: template.record.id,
        day,
        projectId: project.record.id,
        title: 'Study',
      })
    ).content,
    'Robotics Study',
  );
  const n = await act('notes_create', {
    title: 'Policy',
    tags: ['paper'],
    content: 'Find this robot baseline',
  });
  const copy = await act('note_duplicate', { id: n.record.id, version: n.version });
  assert.notEqual(copy.record.id, n.record.id);
  assert.equal((await act('tags_list')).tags.find((t) => t.tag === 'paper').counts.notes, 2);
  assert.equal((await act('workspace_map')).total, 3);
  const settings = await act('preferences_get');
  await act('preferences_update', { version: settings.version, changes: { scratchpad: 'a' } });
  await act('preferences_update', { version: settings.version, changes: { scratchpad: 'b' } }, 409);
  const link = await act('links_create', { title: 'Robot', url: 'https://example.com/robot' });
  const updated = await act('links_update', {
    id: link.record.id,
    version: link.version,
    changes: { status: 'READING' },
  });
  assert.equal(updated.record.status, 'READING');
  await act('links_create', { title: 'Robot', url: 'https://example.com/robot' }, 409);
  await act('links_create', { title: 'Robot', url: 'javascript:alert(0)' }, 400);
  const task = await act('tasks_create', { title: 'Task', noteId: id });
  const comment = await act('task_comment', {
    id: task.record.id,
    version: task.version,
    text: 'First attempt',
  });
  assert.equal(comment.record.journal[0].text, 'First attempt');
  assert.equal((await act('workspace_context')).counts.links, 1);
  assert((await act('ai_sources', { query: 'robot baseline', scope: 'papers' })).matches.length);
  await act('ai_answer', { provider: 'openai', question: 'test', excerpts: [] }, 400);
  await act('work_summary', { day, scope: 'daily' }, 400);
  await act('reader_ask', { question: 'Explain', passage: 'Test' }, 503);
  await act('lab_assist', { mode: 'extract', input: 'test' }, 503);
  await act('record_get', { collection: 'settings', id }, 400);
  await act('not_an_action', {}, 404);
});
