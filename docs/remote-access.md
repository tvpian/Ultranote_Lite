> **1.8 update.** See [sidebar and MCP guide](sidebar.md) for save_chat, the optional exact Claude callback and the separate local save-only client. Approved capture sessions now also support creating chat records. Read-only remains the default.

# Use UltraNote away from home

Choose the connection that matches the device. The Linux host must be awake, online and running UltraNote. Neither option uploads the database to GitHub. GitHub Pages cannot run a Node service or the local model.

| Where | Connection |
| --- | --- |
| Your own phone or laptop | Tailscale private network to the existing UltraNote app on port 3366 |
| Chrome on a trusted desktop | Original extension for full private capture, or optional Remote MCP for search and highlights |
| ChatGPT with custom MCP app support | OAuth over the gateway's public HTTPS address ending in `/mcp` |
| Local VS Code Codex with browser skills | Keep the [existing stdio setup](workspace-actions.md). The same agent can coordinate its browser tools and local UltraNote tools |

## 1. Full private app and Android shortcuts

Keep the existing Linux server and authentication. Verify `tailscale ip -4` on that server. Join your phone and laptop to the same tailnet, restrict access to your own devices, then disconnect the phone from Wi-Fi and open `http://<server-tailscale-ip>:3366/` with Tailscale connected. Keep the existing shortcut if its IP matches. Use one slash before the query. The Tailscale tunnel encrypts traffic, but HTTP pages still have browser secure-context limitations.

Do not forward 3366 through the router or publish it in Funnel. Verify that firewall and cloud rules already restrict access to intended networks. The gateway does not change the app's existing listen address. If you need direct HTTPS on your tailnet, use private Tailscale Serve on a separate, unused listener. Keep public Funnel and private Serve on separate listeners. Review existing configuration before making changes.

## 2. Start the dedicated gateway

On your trusted Linux host, deploy the reviewed commit after backing up data, attachments, Git changes, environment, PM2 and Codex settings. Keep the original PM2 service name and runtime. Run `npm test` in the merged checkout. Restart just `ultranote` to load the new private socket projection. Run `node scripts/opensky.js status`. Preserve existing workspace grants. If this is a new installation, follow the [pairing instructions](workspace-actions.md) and enable workspace discovery first.

The gateway is an optional second process. It opens only `127.0.0.1:3377`. It calls the owner-only Unix socket. It has no generic URL forwarder, web app, database, shell, arbitrary path or download route. It runs as the same trusted Linux user as UltraNote, which is an OS trust boundary. Keep this process and its dependencies patched. Do not run as root.

Choose a dedicated stable hostname. On a Tailscale host, check `tailscale status --json | node -pe "JSON.parse(require('fs').readFileSync(0)).Self.DNSName.replace(/[.]$/, '')"`. Check `tailscale serve status` and `tailscale funnel status`. Use a free host with no other public apps or conflicting routes. Funnel may publish your device DNS name in public certificate logs.

From the UltraNote checkout, set your actual addresses. These variables are identifiers, not passwords. Omit the client you are not using. Set at least one.

```sh
export ULTRA_GATEWAY_ORIGIN=https://your-device.your-tailnet.ts.net
export ULTRA_CHROME_ID=replace_with_actual_extension_id
export ULTRA_CHATGPT_REDIRECT=https://chatgpt.com/connector/oauth/replace_with_actual_callback_id
export ULTRA_REMOTE_CAPTURE=0
pm2 start gateway/ecosystem.config.js --only ultranote-gateway
pm2 show ultranote-gateway
ss -ltn 'sport = :3377'
```

Use the ID shown in Chrome at `chrome://extensions` for your loaded UltraNote Capture extension. For ChatGPT copy the exact redirect URL displayed for your app. The older `https://chatgpt.com/connector_platform_oauth_redirect` is accepted only if you configure that exact callback. Never use a wildcard. If the builder supplies the callback after entering the MCP address, start with Chrome alone, then configure the callback and restart the gateway before authorizing. Always set the complete set of desired variables when changing the PM2 configuration.

```sh
pm2 restart gateway/ecosystem.config.js --only ultranote-gateway --update-env
```

## 3. Make only the gateway reachable

For private Chrome use, a dedicated HTTPS tailnet Serve endpoint pointing to 3377 is enough. A hosted ChatGPT client needs a publicly reachable HTTPS endpoint. On a dedicated unused Tailscale HTTPS listener with Funnel authorized, run the following **only after reviewing and approving public gateway access**.

```sh
tailscale funnel --bg --https=443 http://127.0.0.1:3377
tailscale funnel status
node gateway/check.js "$ULTRA_GATEWAY_ORIGIN"
```

If you already use another HTTPS tunnel, map only the dedicated hostname to `http://127.0.0.1:3377`. Preserve the public Host header. Disable caching, request-body logging and interstitial sign-ins for the gateway. Do not proxy other paths to 3366. No router port forwarding is required.

Repeat the boundary check from outside the tailnet. It sends unauthenticated HEAD requests to private paths and checks the MCP challenge and OAuth discovery documents. Expect 404 for the app paths and 401 on `/mcp`. If the checks fail, stop the newly created tunnel. A 421 indicates the proxy forwarded a different Host. Fix the proxy rather than relaxing Host validation. This check cannot verify existing firewall rules or your real OAuth connection.

## 4. Connect ChatGPT

1. In a ChatGPT account and workspace that supports custom MCP apps, enable developer mode if required and create an app in Settings → Apps. Choose OAuth and supply `https://your-device.your-tailnet.ts.net/mcp`. Use dynamic client registration (DCR). This server does not advertise CIMD.
2. Verify the callback matches your configuration. Start the connection yourself. Check the HTTPS address, the return URL and the scope on the UltraNote approval page.
3. In a **private terminal on the server**, from the checkout, run `node gateway/approve.js chatgpt`. Enter the one-time code only into the matching gateway approval form. Never send codes to a model, agent, chat, issue or screenshot. No UltraNote password is required here.
4. Select the connected app in a new conversation. Try “Search UltraNote for robot learning, fetch the first match and cite its title. Make no changes.” Only chats with the app enabled can use these tools. ChatGPT plans, workspace administrators and client support can affect availability.
5. A citation points to an opaque reference at the gateway. The reference page serves no note content. Paste the full reference URL into Remote MCP search to open it from the extension, or ask the connected client to fetch its ID.

See [OpenAI's MCP authentication documentation](https://developers.openai.com/apps-sdk/build/auth/) and [Tailscale Funnel](https://tailscale.com/kb/1311/tailscale-funnel).

## 5. Connect UltraNote Capture in Chrome

Reload the existing extension from the same folder to preserve its ID. Select text on a page, click UltraNote Capture → Remote MCP. Check the extension ID shown on the page. Enter your HTTPS gateway origin without `/mcp`. Connect and allow the extension's optional identity and host permissions. The login uses browser OAuth, not your Google account password. Run `node gateway/approve.js chrome` in your private server terminal and enter the code only on your own approval page.

Search by the current page title, edit the query or open a result. The extension renders retrieved text as plain text. Nothing is sent just by viewing a webpage. Capture mode lets you review the selection and URL before saving a highlight or adding text to Today. Review query strings for private data. The original capture buttons, Study picker, copy session, bookmarklet, and Android HTTP shortcuts are unchanged. Other Chrome skills need a tool host with MCP support. This extension does not grant arbitrary websites or other extensions access to your notes.

## 6. Permissions, optional capture and revocation

* Read access includes live note text (including daily note content, Study notes, people and any sensitive material typed there), titles, tags, annotations, tasks, projects and Reading entries. Dedicated journal fields, Work Log records, settings, attachment binaries, deleted items and backups are omitted. Fetch is limited to 40,000 characters. A connected cloud client can send the results to its provider. Do not enable this if the selected data is too sensitive.
* Default tools are `search` and `fetch`. For opt-in `capture_task` and `save_highlight`, the existing workspace must grant edit, the gateway must have `ULTRA_REMOTE_CAPTURE=1`, and the client must request `ultranote.capture` alongside `ultranote.read`. Restart the gateway with the updated environment and reconnect. Select capture in the extension before connecting. On the approval page check the capture box and add `--capture` to the matching terminal command. Leave it off for read-only clients. Capture grants last for the connection. Use a client with write confirmations if you need per-action approval. Remote clients cannot replace or delete existing records.
* Authorization uses S256 PKCE and an exact registered redirect. Each owner code is single-use for five minutes and replaces the previous code. Access tokens last ten minutes. Refresh tokens rotate and expire within seven days. Chrome keeps session tokens in extension session storage. Press Disconnect to revoke them before closing the browser. The client needs to reconnect after a browser restart.
* Run one gateway process only. OAuth registrations, grants and tokens live in memory. Restarting the gateway signs everyone out and may require registering the ChatGPT app again. Use `pm2 stop ultranote-gateway` to immediately stop remote access. On a dedicated Funnel listener created above, use `tailscale funnel --https=443 off` to remove it. Keep existing listeners untouched. A gateway restart does not restart UltraNote. Verify PM2 startup persistence against your existing saved process list before saving changes.

## Verification

Run `npm test`, `python3 tests/gateway-browser.py` and `python3 tests/workspace.py`. The first exercises OAuth, HTTP MCP, consent and the private socket. The browser tests use simulated Chrome APIs. Test a real extension sign-in, one read-only ChatGPT search and a mobile-data connection from Android before relying on remote access. No production connection is created by installing this code.

## Install on another computer

In the signed-in UltraNote web app, choose **Tools → Download Chrome extension**. Extract the ZIP and follow INSTALL.txt. Standard capture uses your UltraNote sign-in on that computer and needs no gateway configuration.

For optional Remote MCP, check the new extension ID. If it differs, preserve the first ID and add the new one to the gateway's existing `ULTRA_CHROME_ID` value, separated by a comma. Only include verified IDs from devices you trust. Keep all other gateway environment settings when restarting the gateway. Reauthorize each client after a gateway restart. No wildcard is accepted. To update an unpacked installation without changing its ID, replace its files in the same folder and click **Reload**.
