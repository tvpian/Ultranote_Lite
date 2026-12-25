# Workspace API and MCP

UltraNote publishes one catalog of 73 named actions. Clients can discover the descriptions, permissions and JSON input schemas instead of guessing database fields. The original phone, web, browser extension, OpenSky and sync endpoints remain available. The integration uses the existing UltraNote process and data store.

## Start with read-only discovery on Linux

Use the user, home and Node environment of your running UltraNote process. OpenSky itself is optional. In the deployed checkout, run the following once. If the connector already responds to `status`, skip pairing and the restart.

```sh
node scripts/opensky.js enable
pm2 restart ultranote
node scripts/opensky.js status
```

Then enable workspace discovery. The command replaces the current set of workspace grants. Check your existing MCP configurations before adding a duplicate.

```sh
node scripts/opensky.js enable-workspace
codex mcp list
codex mcp add ultranote -- "$(command -v node)" "$(realpath mcp-server.js)" --workspace
```

If `ultranote` is already configured, add `--workspace` to that server's argument list. Preserve any other intended flags. Restart your MCP client or reload VS Code. In a fresh conversation try “Use UltraNote to show my top three focus tasks, unfinished work and today's routines separately. Make no changes.”

With only `--workspace`, the client gets 25 new read tools, five workflow prompts and the original search and fetch. Read access includes notes, personal journal text, deleted records, attachment contents and note history. Use trusted clients only. A hosted model may receive everything its client reads. No hosted service can directly launch the local stdio process.

## Add permissions deliberately

The operator enables a set of workspace permissions on the server and each client requests a subset through launch flags. A tool is available only when both sides allow all its flags. These controls govern the new workspace actions. They do not sandbox a program that can directly read files under the same Linux account.

| Server argument | MCP launch flag | Effect |
| --- | --- | --- |
| `edit` | `--allow-edit` | Create or change records, including text replacement and scheduling |
| `work` | `--allow-work` | Work history, reports and local Ask tools that may include work excerpts |
| `network` | `--allow-network` | Public lookups and actions that may schedule metadata or Radar requests. Some mixed operations such as daily review and capture require this even for offline choices |
| `trash` | `--allow-trash` | Together with edit, enables trash, restore, detach, combine and removal. Work deletion clears entry text. Radar removal can discard matches |

For example, after enabling per-call confirmation in a trusted client, grant editing, local work and public sources without deletion.

```sh
node scripts/opensky.js enable-workspace edit work network
```

For a client that accepts JSON, substitute your actual absolute paths below. Codex users can use the same argument list in their existing MCP server configuration.

```json
{
  "mcpServers": {
    "ultranote": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/mcp-server.js", "--workspace", "--allow-edit", "--allow-work", "--allow-network"]
    }
  }
}
```

The server checks current grants on every new action. Reconnect clients to refresh their tool lists. To return to read-only, run `node scripts/opensky.js enable-workspace`. To revoke workspace tools, run `node scripts/opensky.js disable-workspace`. To unpair the whole connector, run `node scripts/opensky.js disable` and restart the UltraNote process.

The earlier [OpenSky and desktop tools](opensky.md) have independent behavior. The original search and fetch directly read data.json. `--desktop` and `--allow-capture` remain separate opt-ins and do not inherit workspace restrictions. Remove those flags when you want only workspace grants. Stop and remove the MCP server configuration to disable all MCP access. Tool descriptions and prompts guide models. They cannot enforce per-call approval on a client that auto-accepts requests.

## Use the HTTP API

Use a signed-in session on the existing UltraNote origin. The original restricted agent bearer token cannot call these new routes. No new port or public token is required. The session has the owner's workspace permissions independent of desktop grants. Do not pass the browser session to an AI model.

* `GET /api/actions` returns `actions` and `workflows`.
* `POST /api/actions/<name>` accepts a single JSON object matching that action's schema. Include `X-Requested-With: XMLHttpRequest` even when the action only reads data.
* Check the HTTP status and response. A 202 can mean that a background job was queued. A 409 usually means a version or identity conflict. Read the current record and review differences before trying again. After a timeout, inspect the destination before retrying. Capture request IDs protect identical recent retries. General create operations do not have automatic retry protection.

Example from an authenticated same-origin client, assuming the user has requested the task change.

```js
async function action(name, input) {
  const res = await fetch('/api/actions/' + name, {
    method: 'POST',
    headers: {'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest'},
    body: JSON.stringify(input)
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error || String(res.status));
  return body;
}

const matches = await action('records_list', {collection:'tasks', query:'Evaluate policies'});
if (matches.total === 1) {
  const {id,version} = matches.items[0];
  await action('tasks_update', {id, version, changes:{due:'2027-01-15'}});
}
```

## Workflow map

| Goal | How to use the actions |
| --- | --- |
| Today and Planner | `day_overview` returns reviewed tasks and Monthly routines separately. Pass only `id` and `version` from review rows to `daily_review` or `review_suggest`. Use `tasks_create` with due for Planner or noteId for a daily note. `tasks_update` handles repeating tasks |
| Monthly | `monthly_check` toggles one date. `monthly_copy` skips matching schedules and resets history. Neither creates carry-forward tasks |
| Notes, Ideas, People, Vault and Journal | `records_list`, `record_get`, `notes_create`, `notes_update` and `note_append`. Use type person for a People page and type daily with dateIndex for a journal. Use `note_history` to inspect saved versions |
| Map, notebooks, projects and templates | `workspace_map`, `tags_list`, typed create and update actions, `template_render`, `note_duplicate` and `record_trash`. Edit links by note ID. Use parentId for nested notebooks |
| Capture and Reading | `capture` uses a new 32-character lowercase hex requestId per capture. Send the same clip URL for subsequent excerpts. Use `source_open` and `reader_open` to find the original note. `links_update` controls Reading status. `capture_insight` stores quotes and reflections |
| Library and deep reading | `attachment_add` accepts a data URL up to 10 MiB for common images, audio, video, plain text and PDF. `attachment_read` returns base64 chunks. `reader_change` handles PDF marks, progress and Lab links. `reader_combine` joins existing notes |
| Research and Radar | `research_setup` restores missing system pages. `research_page` opens structured paper, topic and synthesis pages. `research_queue` supplies the version for `research_triage`. Use `radar_follow` and `radar_manage` for discovery and briefings |
| Lab | Read `lab_schema` and `lab_get`, import paper keys via `lab_import`, save complete records with `lab_save` and the current revision. Use `lab_assist` for extraction, comparison or coaching |
| Review and Work Log | `period_review` uses the browser's progress calculations. `work_history`, `work_change` and `work_summary` use dedicated permissions. Keep work evidence separate from personal journals |
| Ask | `ai_providers`, `ai_sources`, `ai_answer` use exact excerpts and local inference. Cloud submission stays in the app's explicit consent flow |

MCP clients supporting prompts can invoke `daily_plan`, `deep_reading`, `research_assistant`, `experiment_manager` and `weekly_review`. The same guides are in the HTTP catalog. They do not run automatically.

Generic record operations use a version derived from the whole record. Daily review uses the timestamp returned by day_overview. The reader, Lab, source notes and Work Log retain their own concurrency rules. Do not exchange tokens between workflows. Reload or sync the browser after external edits.

## Boundaries and checks

Only server-backed operations appear here. The browser owns unsaved drafts, local appearance and navigation, rendering, device permissions, clipboard, microphone and display capture. Send captured content via supported actions. Use the existing UI for password checks, protected reference-file editing, bulk resets, permanent file deletion, and cloud AI consent. There is no general-purpose database replacement or shell tool.

Run `npm test` and `python3 tests/workspace.py` with the documented browser dependencies. The integration tests use temporary data, isolated Linux sockets and a real stdio client. Browser tests use fixtures for external providers.
