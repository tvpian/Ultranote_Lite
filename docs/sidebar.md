# Side panel and chat capture

## Private use

Install the ZIP from Tools on the UltraNote server. Keep the same unpacked folder, reload in Chrome and check the saved server address. Review the new sidePanel permission. The Chrome panel uses your signed-in browser session. No chatbot credentials, Agent API token, public hostname or remote MCP connection are required for this route.

Press **Alt+Shift+U** and start writing or open a recent note. **Selection** inserts highlighted text. **Import chat** brings loaded conversation blocks into a new draft. In an open note the same control becomes **Add chat**. Review the text, optionally include the URL and press Ctrl+S. Extraction is user initiated and limited to rendered text. Attachments and unloaded turns are excluded.

For new content, choose Note, Study note, Idea, Paper summary, Task, Project, Person or Notebook page in the editor. **Save page** files the active URL in Today, Reading, Research or a source-linked study note without replacing your draft.

[See the sidebar with example notes](../chrome-extension-agent-capture/README.md#chrome-side-panel--112)

## Private HTTP API

All calls reuse normal session authorization. POST requests send JSON with X-Requested-With set to XMLHttpRequest. The panel never fetches the whole database. No API below is forwarded publicly by the gateway.

| Operation | Route | Contract |
|---|---|---|
| Search and filter | POST /api/actions/records_list | collection notes or notebooks, query, type or tag, offset, limit. Returns summaries and total |
| Open | POST /api/actions/record_get | collection notes, id. Returns record and version |
| Save existing | POST /api/actions/notes_update | id, version, changes limited by the panel to title and content. 409 keeps draft and offers comparison or separate copy |
| Create | POST /api/actions/save_chat | requestId, title, text, destination. Optional provider, tags, projectId, source. Notebook page requires notebookId. An identical retry returns the prior receipt. Different input under the same ID returns 409. Last 500 receipts are retained |
| Image | POST /api/attachments | name, type, data URL. No caller-supplied ID. PNG, JPEG or WebP up to 10 MB in the editor. Uploaded on insertion |
| Image display | GET /api/attachments/:id | Authenticated fetch of a local image into a temporary object URL. Note stores only Markdown paths |
| Quick capture | GET /api/study-notes and POST /api/capture | Original Study, Today, Reading and Research flows |
| Advanced form | POST /api/agent/capture | Existing optional create-only Agent token workflow |

Ordinary new entries use provider UltraNote, which suppresses chat tags. Imported conversations get chat and provider tags. Keep request IDs private to a save operation. Do not reissue an uncertain create with a new ID before checking the destination. The version check prevents overwriting another device's newer work. Large content reductions may still require review in UltraNote.

## MCP

Existing local workspace clients with workspace and edit pairing plus --workspace --allow-edit discover save_chat after restart. Ask for explicit confirmation before saving. Keep per-call approval enabled. Read-only clients do not receive this tool. To append to an existing note through a trusted full workspace client, use records_list, record_get and note_append with the observed version. The save-only client below cannot search, fetch, append to existing records or delete.

For Claude Desktop or Gemini CLI on the same host and user account as UltraNote, merge this entry into the existing mcpServers configuration. Replace the absolute paths. The server must already have workspace and edit pairing. A client on a different computer cannot reach the private Unix socket by copying these paths.

```json
{
  "mcpServers": {
    "ultranote-save": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/UltraNote/mcp-chat.js", "--allow-capture"]
    }
  }
}
```

Example instruction for a connected client

> Show me a five-bullet summary of this answer. After I approve, use save_chat to save just those bullets as a study note titled Robot policy recovery. Omit the URL and private messages.

Example tool input

```json
{"requestId":"39d81dd78f87420894961af536376e94","destination":"study","title":"Robot policy recovery","provider":"Claude","text":"- Test on 100 held-out scenes."}
```

Generate a fresh 32-character lowercase hexadecimal ID for each new save. Use the same ID on identical retries. The local tool limit is 500,000 characters. It never reads the browser or finds prior chats automatically.

## Optional remote clients

See [Remote access](remote-access.md). Do not publish port 3366. A loopback gateway alone does not connect cloud assistants. Only use a separately authorized HTTPS MCP deployment. No remote service is activated by installing this update.

Use the exact ChatGPT callback supplied by the client. For Claude, the optional ULTRA_CLAUDE_REDIRECT must exactly match a supported https://claude.ai/api/mcp/auth_callback or https://claude.com/api/mcp/auth_callback URL. Do not guess a provider callback. When the corresponding client actually requests capture scope and the operator enables remote capture, use node gateway/approve.js claude --capture or the corresponding chatgpt command in a private terminal. Read-only approval cannot save. The remote save_chat subset accepts title, text (20,000 characters maximum), requestId, optional provider and destination note, study, idea, paper or task. It does not accept record IDs, URLs, projects, attachments or arbitrary API actions. Remote connections also have the existing read scope. For capture without read access, use the local save-only client. Gemini web capture uses the Chrome panel. Gemini CLI uses stdio.

## Verification

Run npm test, python3 tests/panel-browser.py, python3 tests/workspace.py and python3 tests/gateway-browser.py on an isolated installation with Chromium and Playwright. The browser tests simulate Chrome-specific APIs. Finally load the actual unpacked ZIP, sign in, compare the popup and panel, check all three chat sites, verify a link-free excerpt, image reload and a simultaneous edit. Test MCP with a disposable profile and explicit approval. Confirm remote access remains disabled unless separately requested.
