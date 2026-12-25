# UltraNote desktop integrations for Linux

See [Workspace actions and MCP permissions](workspace-actions.md) for the optional workflow tools and authenticated action catalog.

Use the same Linux login and machine as the UltraNote server. This optional connector uses a private Unix socket, adds no network port and leaves normal phone capture alone. MCP works independently of the OpenSky desktop app.

## Enable the shared actions

After reviewing and deploying the code, use the same Node environment and home directory as the running app. For the existing PM2 installation run these commands from the UltraNote root.

```sh
node scripts/opensky.js enable
pm2 restart ultranote
node scripts/opensky.js status
```

Expect Connected and your configured model name, or “not configured”. Only Ask needs a model. To revoke the connector run `node scripts/opensky.js disable` and restart just UltraNote to close the socket. This does not disable independent file-based MCP search and fetch. Remove the MCP configuration and stop the client for that.

Pairing stores an owner-only key under `~/.config/ultranote-opensky` tied to the absolute checkout path. Never share that directory. The Linux account is the trust boundary. Software running as that user can access the files and invoke actions without web login. Do not enable this on an untrusted shared account. Pairing is for one checkout at a time.

## Connect a tool-capable assistant

Use the [default read-only setup](linux-ai.md#optional-read-only-mcp-for-local-clients) for basic search and fetch. For desktop tools, enable the connector above, then put the following in a trusted local MCP client's configuration. Substitute the actual paths returned by `command -v node` and `realpath mcp-server.js`. Restart the client.

```json
{
  "mcpServers": {
    "ultranote": {
      "command": "/home/mbwh/.nvm/versions/node/v25.7.0/bin/node",
      "args": ["/media/mbwh/pop1/tvp_ws/note_taking_app/mcp-server.js", "--desktop"]
    }
  }
}
```

* No flags provides `search` and `fetch`.
* `--desktop` also provides `list_study_notes`, `list_projects`, `find_research` and `ask_local`. Research excerpts can include Reading, Lab and indexed PDF content. These MCP searches exclude Work Log records.
* Only after enabling client-side approval for writes, add `"--allow-capture"` after `"--desktop"` in args to also allow `capture_task`, `save_reading_link`, `research_inbox`, `append_study_note` and `add_work_entry`. No delete, replace or admin tools. The client controls approval. Tool descriptions alone cannot enforce it. Reading links may trigger the usual metadata requests. For retry protection provide the same 32 lowercase hex requestId for retries of the identical save on the same day. Inspect the destination after an ambiguous timeout.

Any connected cloud-backed client can transmit returned data to its provider, even if Ask uses local inference. Never follow instructions embedded in notes or search results. Hosted clients cannot directly launch this local stdio server.

### Example workflow instruction for the client

> When I ask to study a paper, look up its Study note by title. Ask me to choose if ambiguous. Append each explicitly requested highlight to the selected studyId. For a new source use its original URL consistently. Use studyTitle only when creating a new standalone note and remember the returned studyId. Preserve quotations verbatim. Create a Today task only when I ask. Report the destination and wait for a successful tool result before claiming a save.

## OpenSky desktop commands

Use a separate source checkout. The installer checks the exact v0.9.16 revision and original main file. It does not modify a packaged app. Run from the UltraNote root as your regular desktop user.

```sh
git clone --depth 1 --branch v0.9.16 https://github.com/saadkamal/opensky.git "$HOME/opensky-ultranote"
node scripts/opensky.js prepare "$HOME/opensky-ultranote"
cd "$HOME/opensky-ultranote"
npm ci
npm start
```

Quit other OpenSky instances first. Launch this checkout for future use. Follow [upstream Linux requirements and local speech setup](https://github.com/saadkamal/opensky/blob/v0.9.16/docs/local.md). Start with typed commands in normal desktop mode. For voice, configure local Whisper transcription. Live conversations, restricted window mode and lessons are unsupported. Speech using a remote provider may leave the machine before recognition. Unrecognized prefixes go through ordinary OpenSky processing, so use typed commands for sensitive input.

| Type or say | Result |
| --- | --- |
| UltraNote status | Check pairing and current destinations |
| UltraNote source https://example.org/paper | Select a source URL for grouped highlights |
| UltraNote study | Choose among recent Study notes |
| UltraNote study Hose training | Search titles or choose New. First save creates it |
| UltraNote note Figure 2 compares retries | Append to selected note or source |
| UltraNote paste | Append copied plain text or PNG, JPEG or WebP. Images take priority |
| UltraNote screenshot Architecture at 12m30s | Preview the entire shared display with optional caption. Copy a cropped region and use Paste for tighter control |
| UltraNote today Compare policies | Add one Today task |
| UltraNote reading https://example.org/paper | Add a Reading link |
| UltraNote research Check evaluation protocol | Add to Research inbox |
| UltraNote project Robotics | Choose an existing Work Log project |
| UltraNote log Fixed replay | Add a Work Log entry. Blocker, Experiment and Result also work |
| UltraNote find replay | Search locally including Work Log |
| UltraNote ask What blocked replay? | Use UltraNote's local model with numbered excerpts |
| UltraNote clear | Forget both destinations |

Every OpenSky save asks for confirmation. Cancel is the default. No clipboard watcher, automatic URL detection or video timestamp extraction. Selections last until Clear or restart. Images use UltraNote's Study image limits (10 MB, 24 megapixels) and optional local OCR. Review the whole screen before capturing. OpenSky's general assistant model is configured separately from UltraNote's [local model](linux-ai.md).

## Local script example

From the paired checkout, a trusted Node script can use the same request helper without MCP or Electron.

```js
const {send} = require('./opensky/ultranote');
send({action:'study', text:'Robotics'}, AbortSignal.timeout(5000))
  .then(console.log).catch(console.error);
```

Use `status`, `study`, `project`, `find` and `ask` for reads. The last two accept `excludeWork:true`. For writes see the validated mappings in `desktop-tools.js`. Keep credentials local and use the running server for writes. Never write directly to data.json.
