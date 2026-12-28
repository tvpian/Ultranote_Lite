# UltraNote Capture for Chrome

[Optional Remote MCP setup](../docs/remote-access.md) adds authenticated search and capture from outside your home network.

Use the extension if you like a toolbar button, manual forms or right-click saves. For the same quick choices with no installation, use the [bookmarks bar shortcut](../README.md#save-from-chrome).

## Set up once

1. Sign in to UltraNote in desktop Chrome. Select **Tools → Download Chrome extension** and extract the ZIP to a permanent folder on that computer.
2. At `chrome://extensions`, enable **Developer mode**, click **Load unpacked** and select the `chrome-extension-agent-capture` folder. If already installed, update that folder and click **Reload** on UltraNote Capture. Existing settings stay in Chrome when reloading the same installation.
3. Pin **UltraNote Capture**. New installations from the ZIP automatically use the server address you downloaded from. Keep the ZIP private. Use HTTPS or a trusted private network and allow site access if prompted.
4. For a source checkout or to change servers, open **Settings**, enter the app address including the port and click **Save**. Chrome grants site access by scheme and hostname across ports. Requests use the port in your saved address.

## Write without opening the full app

Click **Keep open** for a separate writing window. It stays linked to the original tab while you work elsewhere. Use **Ctrl+Enter** or **⌘+Enter** to save an entry. The editor clears after confirmation and stays on the chosen note. Expand **Saved in this window** to review the current session. This view adds entries. Use UltraNote to edit earlier ones.

- **This page** groups highlights by source. Use **+ Selection** to bring text from the original tab and **+ Time** to read the current YouTube position before saving. If the page has changed or Chrome restricts access, paste manually.
- **New note** starts a titled Study note with the page link switched off. It keeps your own typed draft. Turn on **Include link** if needed. You can also choose a recent note or today’s highlights in the dropdown.
- Paste text, formatted passages or one PNG, JPEG or WebP screenshot. Check the image preview, add a caption, then save. Use Copy session for automatic collection.
- Drafts use temporary Chrome session storage for the same tab, URL and server. Return to that tab and reopen Capture after an interruption. Restarting Chrome or reloading the extension clears temporary storage. If the storage warning appears, keep the window open until you save. Use **Retry save** for a lost response. Editing first creates a different request.
- On a restricted tab, the editor uses today’s highlights by default. No page address is attached. A signed-in UltraNote session is required for all these saves.

## Save highlights without opening the popup

Select text on an HTTP or HTTPS page, right-click and choose **Save highlight to Study note**. Repeat with another passage. UltraNote saves the source title, page address and selected text. Search **Library → Study notes** for the title, then choose **Deep read**. To collect a project page, repository and paper together, add each URL once under **Sources**. For a PDF in another app, choose the same note in **Copy session**. This uses your signed-in Chrome profile. No agent token is needed.

Pin the extension to see the save status on the tab where you made the selection.

| Badge | What to do |
|---|---|
| Green ✓ | Saved. Keep reading. |
| Red IN | Sign in to UltraNote in the same Chrome profile, then save the selection again. |
| Red ! | Hover over the icon for details. If the save is unconfirmed, check Vault before repeating it. |

If Chrome groups the commands under **UltraNote Capture**, set **Settings → Extra right-click command (text only) → Off** and click **Save** to keep just the Study note command. Chrome can restrict context menus on some pages and PDF viewers. For a timestamp or your own comment, use the toolbar picker.

## Copy from other apps

Prefer the bookmarklet? Use **Paste session** or open `/clip` on your UltraNote server. Choose a Study note once and paste each passage into the same window. Only the extension supports the timed copy session.

Open **UltraNote Capture → Copy session** in desktop Chrome. The first suggestion is the most recently updated Study note from today in your local time zone. If there isn't one, UltraNote offers **Today’s study highlights**. You can choose another recent Study note or select **New Study note** and enter a title. New notes are created on the first save.

- **Save clipboard** reads the current text or image once and saves it to the destination shown. Use this when you've already copied something or want to choose a different note each time.
- **Start 15 min** ignores the previous clipboard and saves new text and image copies automatically. Keep the window visible beside your reading. Use **Pause** before copying private material. **Resume** ignores the clipboard contents accumulated while paused. **Stop** or closing the window ends collection. An already submitted save may still finish.

For example, select **New Study note**, enter *Robot learning seminar* and start the session. Copy two passages from your desktop PDF reader. Both go into that note. Copy text while a regular Chrome webpage is focused and it goes to the page’s own linked Study note instead. Return to the PDF reader to continue the seminar note.

To combine websites with desktop highlights, check **Include Chrome pages in this note** before starting auto-save. Chrome copies then include the source link in your chosen note. The separate right-click command always uses the source's own Study note.

Both sessions support rich text, code, tables, LaTeX and screenshots. Copy an image directly and wait for the saved count to change. The UltraNote server adds OCR text locally when Tesseract is available. [Clipboard formats and OCR setup](../README.md#study-note-clipboard-formats)

### Permissions and limits

- Both actions request optional clipboard read access. Only auto-save requests the optional tabs permission to read the focused Chrome page's title and URL. Chrome may retain permission grants. The session starts off, does not start at login and runs only in the open window. There is no clipboard history on disk in the extension. Confirmed saves are normal notes on your configured UltraNote server.
- Both text and images can contain sensitive information. Images are uploaded to your server before OCR and have no secret filter. Some obvious secrets, codes and oversized selections are skipped during auto-save. These checks cannot recognize every private item. Use **Save clipboard** for mixed personal and work sessions.
- The clipboard has no reliable source identity. Auto-save checks the focused Chrome tab when it detects a change. Fast tab switches can misattribute a copy. For an exact webpage source, use **Save highlight to Study note** from the page's context menu. Other browsers and desktop programs use the destination you selected.
- Clipboard access in an unfocused window depends on Chrome and the operating system. Keep the window visible and check the saved count. If automatic reading is blocked, use **Save clipboard** or paste directly at `/clip` on your server. Identical consecutive copies are ignored. Very fast copies can replace one another between checks. On a failed save, retry in the same window to avoid duplicating an accepted write.

## Save the current tab

Highlight some text if you want to keep it. Click the toolbar icon, optionally edit the title or note and choose **Today’s tasks**, **Reading list**, **Research inbox** or **Study note**. On supported YouTube pages, check **Start at** to save the current moment. See [what each destination does](../README.md#save-from-chrome).

Quick saves use the signed-in browser session at `/api/capture`. No API token is required. If Chrome cannot use your session, select **Continue in UltraNote**, sign in if asked and choose the destination again. If Chrome restricts a page, paste the content into the manual form or use UltraNote directly.

**Try it twice.** Highlight a sentence on a webpage and choose **Study note**. Repeat with a second sentence. Look for **Added to Study note**. In UltraNote, open **Library → Study notes** and search for the title. Both passages should appear in one note. You can switch between the toolbar and the bookmarklet for the same source. Chrome anchors the extension popup to its toolbar icon. Use the updated bookmarklet for a window near the selection.

## Optional manual and text-only saves

These use the original create-only `/api/agent/capture` API. In **Settings**, enter the server’s `AGENT_API_TOKEN`, optionally select a destination for the extra text-only command, click **Save**, then **Test token**. Keep the token private.

- **Advanced** opens the manual form. Choose a kind, paste content or click **Use selection**, add optional tags, notebook or project and click **Send to UltraNote**. For a task, link or project, the content becomes the description.
- **Right-click → Send selection to UltraNote (text only)** sends just the highlighted text to your chosen destination. Choose **Save highlight to Study note** to keep the source and group highlights.

### `kind` reference

| kind | Goes to | Notes |
|---|---|---|
| `note` | Notes | plain note |
| `idea` | Notes (type=idea) | |
| `person` | People notebook | title auto-extracted from a leading `# Name` line if left blank — paste a full OSINT-skill dossier as-is |
| `paper` | Notes | auto-tagged `paper` |
| `page` | Any notebook | requires `notebook` (name) or `notebookId` |
| `task` | Tasks | requires `title` |
| `link` | Links | requires `title` + `url` |
| `project` | Projects | requires `title` (used as the project name) |

## Merging this into your existing OSINT-skill extension

If you already have a Chrome extension running your prompt-driven research
skill and want it to auto-post its output instead of you copy-pasting the
result, you don't need this whole extension — just port over the core
function from `background.js`:

```js
async function captureToUltraNote(payload) {
  const host = 'https://your-machine.ts.net';      // or read from chrome.storage
  const token = 'YOUR_AGENT_API_TOKEN';             // ditto — don't hardcode in shipped code
  const res = await fetch(`${host}/api/agent/capture`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      'Authorization': `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  return res.json();
}

// Wherever your skill currently produces its final dossier markdown:
await captureToUltraNote({ kind: 'person', content: dossierMarkdown });
```

Requirements for this to work from your existing extension:
- It must run from a **background/service worker context** (or a context
  with the right `host_permissions`/`optional_host_permissions` granted for
  your UltraNote host) — a content script injected into a third-party page
  (e.g. the Gemini/ChatGPT web UI) is still subject to normal CORS rules,
  and the server does not send CORS headers.
- Add your UltraNote host to `host_permissions` (or request it at runtime via
  `chrome.permissions.request`, as `options.js` in this folder does) in your
  existing extension's `manifest.json`.

## Security notes

- The extension only ever talks to the exact host you configure — MV3
  `optional_host_permissions` + a runtime `chrome.permissions.request` call,
  not a broad `<all_urls>` grant.
- The token is stored in `chrome.storage.local` (per-profile, not synced) and
  never leaves the browser except as the `Authorization` header on requests
  to your configured host.
- `/api/agent/capture` on the server is create-only — even if this token
  leaked, it can add content but can never edit or delete anything that
  already exists (see `server.js`'s `AGENT_TOKEN_PATHS` for the full
  server-side reasoning).

## Chrome side panel · 1.13

Use Chrome 116 or later on desktop. Replace the contents of your existing unpacked extension folder, reload at chrome://extensions and sign in to UltraNote in this Chrome profile. Keeping the folder preserves the extension ID and settings.

Open **UltraNote → Open notes in sidebar** from the toolbar or press **Alt+Shift+U**. If needed, assign the shortcut at chrome://extensions/shortcuts.

| Start writing | Edit an existing note | Save a video |
| --- | --- | --- |
| ![Home with sample notes](../docs/screenshots/sidebar-home.png) | ![Editing a research note](../docs/screenshots/sidebar-note.png) | ![Choosing where to save a video](../docs/screenshots/sidebar-page.png) |

### Take notes while you read

Start typing or paste a screenshot. The editor expands and the first line becomes the title if you leave it blank. To continue earlier work, open a recent note or search by title, content or tag. Editing an existing note changes only its title and body.

- Drag the six-dot handle beside a paragraph or image line to rearrange it. Alt+↑ and Alt+↓ move the current line. Ctrl/Cmd+Z undoes a move. Drag a heading to move its entire section, including nested headings, up to the next heading of the same or higher level. Alt+↑ and Alt+↓ swap sibling sections. Undo restores the whole move.
- **Selection** inserts the highlighted text from the active page. **Aa** reveals formatting and Markdown controls. Paste formatted web selections or copied Markdown directly. Tables, fenced code and supported equations render in place. Click one to edit its Markdown and click elsewhere to render it again. Large notes and raw HTML may open in Markdown to preserve syntax. The same formatting buttons work in Markdown. Select lines and use Ctrl/Cmd+Shift+7 or 8 for a numbered or bulleted list. Use Ctrl/Cmd+B or I for emphasis. Select text and paste a web address to turn the selection into a link. Use Ctrl/Cmd+Shift+V for plain text.
- Paste, drop or pick one image at a time. Images upload to your server when inserted and remain there if you discard the draft. The panel displays local attachment images only.
- **Save** or **Ctrl+S / Cmd+S** writes to UltraNote. Back keeps an unfinished draft under **Continue**. Save it before opening another note or choose **⋯ → Discard draft**. Drafts are temporary, per window and server. Closing Chrome or reloading the extension clears them. If another device edited the note, compare the latest version or save a copy.

### Save a page or conversation

**Save page** files the current URL. Check the title, optional thought or highlight and YouTube timestamp, then click a destination to save immediately. Choose Today for action, Reading for later, Research for triage or Study note to group highlights by source. Your writing draft stays separate.

**Import chat** brings loaded messages from ChatGPT, Claude or Gemini into the editor. With an open note or draft the same button reads **Add chat** and appends the conversation. Review and remove private details before saving. Including the conversation URL is optional and off by default. Long chats may only be partly loaded.

If Chrome asks for access after a tab change, approve only the matching chat site. Revoke this permission in Manage extension → Site access. For other pages, invoke the toolbar icon on the new tab or paste the text.

The original toolbar popup, Keep open writer, Copy session, context menu, bookmarklet and phone capture remain available.

[Sidebar API, MCP and deployment guide](../docs/sidebar.md)
