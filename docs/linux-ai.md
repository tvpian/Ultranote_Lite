# Linux upgrade and AI setup

See [Workspace actions and MCP permissions](workspace-actions.md) for the optional workflow tools and authenticated action catalog.

Keep UltraNote on your Linux computer. The browser talks to UltraNote on port
3366. UltraNote calls the selected model from the server. The local model and
UltraNote should run on the same Linux host, outside separate containers.

## 1. Back up and switch branches

Run these commands **in your existing UltraNote installation**. Close editing
tabs and stop the running server first. For PM2 use `pm2 stop ultranote`.
For a terminal launch use Ctrl+C. If you use systemd, stop the existing unit.
Keep your current process manager.

```bash
git status --short
git branch --show-current
node --version
```

Use Node 22.9+ or Node 24 for direct .env loading. If Git shows edits, preserve
them before switching. Do not discard them or commit database files.

```bash
set -e
umask 077
backup=$(mktemp -d "$HOME/ultranote-backup-XXXXXXXX")
git rev-parse HEAD > "$backup/commit"
for file in data.json attachments backups .env .session-secret; do
  if [ -e "$file" ]; then cp -a -- "$file" "$backup/"; fi
done
printf 'Backup directory: %s\n' "$backup"
test -s "$backup/data.json"
git fetch origin codex/workspace-search-sync
git switch --track origin/codex/workspace-search-sync
npm ci
npm test
```

If the branch already exists locally, use `git switch codex/workspace-search-sync`
and `git pull --ff-only origin codex/workspace-search-sync` instead of the
`--track` command. If the database check fails, locate the live installation
before proceeding. Keep the backup outside Git. To roll back, stop the service,
return to the recorded branch or commit and run `npm ci`. Keep the latest
database and attachments unless you are intentionally restoring the backup.

## 2. Choose one local model server

### LM Studio on desktop Linux

1. Download the Linux build from [LM Studio](https://lmstudio.ai/download).
   For the AppImage, open its file properties, allow execution, and launch it.
2. In Discover, search for **Qwen2.5-7B-Instruct** and download a
   **GGUF Q4_K_M** build. On a machine with more than 32 GB of RAM, this
   is a practical starting size. Speed depends on the CPU and GPU.
3. Load the model. Use an 8192-token context or larger. For longer or
   multilingual notes, start with fewer selected sources.
4. In **Developer**, start the local server on port **1234**. Leave network
   serving off. The adapter expects the default loopback API without a token.
5. From the UltraNote folder run `npm run ai:check -- studio`. Copy the
   `LM_STUDIO_MODEL=...` line matching the chat model. Use the returned ID
   exactly. If several models appear, choose the one you loaded.

### llama.cpp on headless Linux

Install [llama.cpp](https://github.com/ggml-org/llama.cpp) with its
`llama-server` binary. Download an instruct GGUF and replace the path below
with its actual location. Leave this server running in a separate terminal.

```bash
llama-server -m /absolute/path/to/model.gguf --alias ultranote-local -c 8192 --host 127.0.0.1 --port 8080
```

Run `npm run ai:check -- llama` in the UltraNote directory. Use
`LLAMA_CPP_MODEL=ultranote-local` if that is the reported model ID.

### Ollama

With [Ollama](https://ollama.com/download/linux) running locally on port 11434,
run `ollama pull qwen2.5:7b`, then `npm run ai:check -- ollama`.
Use the reported `OLLAMA_MODEL=qwen2.5:7b` line.

## 3. Configure and start UltraNote

```bash
touch .env
chmod 600 .env
nano .env
```

Keep existing entries. Add or update the single model line from step 2.
To restrict UltraNote to this computer, set `HOST=127.0.0.1`. Keep your
existing `APP_PASSWORD` or choose a strong private password. With a password,
every browser must sign in, including on localhost. Without one, only loopback
is supported. For an existing private LAN setup, use a password and the
intended interface, with HTTPS and firewall protection. Do not expose the
model ports. Save in nano with Ctrl+O, Enter, Ctrl+X.

Run **one** command for your existing startup method.

- Direct Node launch — `npm start`
- PM2 — `pm2 startOrRestart ecosystem.config.js --update-env`
- systemd — restart the existing service with the correct working directory
  and environment file.

Open [UltraNote](http://127.0.0.1:3366). Keep the same hostname you normally
use for browser-local settings and offline drafts. If your current port differs,
use that port. If using a phone, keep the AI server on loopback and point the
phone at the secured UltraNote server.

## 4. Test a question

1. Save a note titled **Orchid demo** containing **The launch color is teal.**
2. Open **Ask UltraNote**, select the configured provider and enter
   **What is the launch color for Orchid demo?**
3. Click **Find sources**. Review the excerpts, leave just the demo note
   checked and click **Ask locally**.
4. Look for **teal** and a source number. Click the source to check the note.

Local search ranks saved notes, tasks, projects, paper metadata, annotations,
Research Lab records and logs, Reading entries and selectable text in attached
PDFs. Install Poppler on the UltraNote host for PDF search. See the
[workspace guide](workspace-guide.md) for filters and example questions.
The first PDF search may take longer. A saved link supplies the stored
description and preview. Ask makes no web request to that link.

Each request includes the current question and 1–6 selected titles and excerpts
(up to 3000 characters each). The model has no write tools. **Ask locally**
can choose the matches for you. **Find sources** lets you inspect or change
them first. Each question stands alone. Verify claims against the originals.

If no model appears, restart UltraNote after editing the correct .env.
If the model is unavailable, run the check again, verify the server is
listening on the expected port and try a single short source. If a note has
changed, save it and reopen Ask UltraNote before retrying.

## Optional OpenAI API

Set `OPENAI_API_KEY` in the protected server .env and optionally
`OPENAI_MODEL` (default `gpt-4.1-mini`). Restart the server. Select **OpenAI · cloud**,
use **Find sources** to inspect the excerpts, then confirm **Review & send to OpenAI**.
Cloud mode retains its existing scope of notes (including saved annotations),
tasks and projects. It excludes the additional Lab, Reading and PDF sources.
The server uses the Responses API with `store:false`. Your question and
selected excerpts leave the machine. API billing and applicable data
retention policies still apply. ChatGPT subscriptions do not cover API
usage. Never paste the key into notes or commit .env.

## Optional read-only MCP for local clients

The in-app panel works without MCP. For a trusted desktop client with local
stdio MCP support, run `command -v node` and `realpath mcp-server.js` from
the installation. In that client's MCP configuration substitute the resulting
absolute paths into this example and restart the client.

```json
{
  "mcpServers": {
    "ultranote": {
      "command": "/usr/bin/node",
      "args": ["/absolute/path/to/Ultranote_Lite/mcp-server.js"]
    }
  }
}
```

Ask the client to search UltraNote for Orchid demo, then fetch the matching
ID. The process directly reads the adjacent data.json with the operating
system user's permissions. It exposes search and fetch for all live notes,
tasks and projects, independent of web login. Only enable it in trusted
clients. A cloud-backed client may send results to its provider. This stdio
process has no network listener. A hosted ChatGPT chat cannot directly connect
to it. A hosted connection would require a separate supported remote MCP
deployment with authentication.
