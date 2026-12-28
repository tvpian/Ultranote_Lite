# UltraNote

> A local-first, self-hosted personal workspace for notes, tasks, projects, journaling, and research capture — all in a single Node.js server, with a snappy vanilla-JS frontend that also installs as a PWA on your phone.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](#license)
[![Node](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](#prerequisites)
[![No framework](https://img.shields.io/badge/frontend-vanilla%20JS-purple.svg)](#stack)
[![PWA](https://img.shields.io/badge/PWA-ready-orange.svg)](#mobile--phone-capture)

UltraNote is the notebook I wanted but couldn't find: **all my notes in one place, owned by me, runnable on a single laptop or tiny VPS, with a real mobile capture flow**. Built for people who write a lot, read a lot, plan in projects, and want a single rolling daily page that doubles as a task inbox and journal.

If Notion feels too heavy, Obsidian too plugin-laden, and Markdown-in-VS-Code too sparse — this lives in that middle space.

> **Status & scope.** UltraNote is **single-user, local-first, and self-hosted**. There is no multi-tenant auth, no cloud sync, and no "team" mode. It runs on one Node process; you own the `data.json`. It was built for me and put in the open in case it's useful for you. PRs welcome — SaaS-style feature requests probably aren't.

<p align="center">
  <img src="docs/screenshots/00-hero.gif" width="720" alt="UltraNote in action: quick capture, journal entry, command palette"><br/>
  <em><code>Alt+N</code> to capture a task, then a journal line, then <code>Ctrl+K</code> to jump to a note — no menus, no mode switches.</em>
</p>

---

## A quick look

<p align="center">
  <img src="docs/screenshots/01-today.png" width="820" alt="Today view — daily note, tasks, journal, projects"><br/>
  <em>The Today view: daily note (with template), pending tasks with overdue badges, scratchpad, journal, sidebar projects.</em>
</p>

<p align="center">
  <img src="docs/screenshots/04-quick-capture.png" width="410" alt="Quick capture with prefix legend">
  <img src="docs/screenshots/05-command-palette.png" width="410" alt="Ctrl+K command palette"><br/>
  <em>Left: <code>Alt+N</code> quick capture — the prefix decides where it lands.&nbsp; Right: <code>Ctrl+K</code> fuzzy palette across everything.</em>
</p>

<p align="center">
  <img src="docs/screenshots/09-mobile-today.png" width="230" alt="Mobile Today">
  <img src="docs/screenshots/10-mobile-fab-capture.png" width="230" alt="Mobile FAB capture">
  <img src="docs/screenshots/11-mobile-drawer.png" width="230" alt="Mobile drawer"><br/>
  <em>Mobile: Today view with bottom nav + FAB,&nbsp; tap-the-+ capture (full prefix legend),&nbsp; side drawer for the rest.</em>
</p>

<p align="center">
  <img src="docs/screenshots/12-map.png" width="410" alt="Knowledge Map of wiki-linked notes">
  <img src="docs/screenshots/review-overview.png" width="410" alt="Review analytics dashboard"><br/>
  <em>Left: the <strong>Map</strong> walks the <code>[[wiki-link]]</code> graph between your notes.&nbsp; Right: <strong>Review</strong> turns your task &amp; note history into actual analytics — streaks, project progress, weekly throughput.</em>
</p>

---

## Contents

- [Highlights](#highlights)
- [Feature tour](#feature-tour)
- [Mobile & phone capture](#mobile--phone-capture)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Data, backups, and the two-repo pattern](#data-backups-and-the-two-repo-pattern)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Architecture](#architecture)
- [Data model](#data-model)
- [API](#api)
- [Coding-agent projects: a shared knowledge base](#-coding-agent-projects-a-shared-knowledge-base)
- [Security](#security)
- [Troubleshooting](#troubleshooting)
- [Contributing](#contributing)
- [License](#license)

---

## Linux upgrade and AI setup

[Upgrade your local installation and connect a model](docs/linux-ai.md). The
**Ask UltraNote** panel searches notes, tasks, projects, Research Lab records,
Reading entries and attached PDF pages with a local model. [See the complete research routine](docs/workspace-guide.md).
Local backends include LM Studio, llama.cpp and Ollama. OpenAI is opt-in.
The local MCP server defaults to read-only search and fetch. See [OpenSky and optional desktop MCP tools](docs/opensky.md) for Linux capture, Study notes, Work Log and research search.

- **Planner** combines a board, calendar, due-date timeline and progress by project. Set the repeat interval in a task editor. Each completion creates the next occurrence once. Reminders require permission and an open tab.
- **Library** filters by text and tags. Import PDFs, record page comments, edit citation fields, export BibTeX or select sources to create a linked synthesis outline.
- **Notebooks** supports nested paths via Move. **History** in the note editor restores text as a new note from recent server snapshots.
- **Keep offline** copies note text to private-device browser storage. Edit it in **Offline drafts** and reconnect to publish a separate copy. Offline drafts persist after logout until removed.

## Highlights

- **Single rolling daily page** with template, scratchpad, task inbox, journal, and a daily review for unfinished tasks.
- **Project-aware tasks** with TODO / DONE / BACKLOG, due dates, priorities, recurring schedules, and separate project lists.
- **Quick capture with prefix routing** (desktop `Alt+N`, mobile `+` FAB) — type one character to decide where it lands:
  - `!` high-priority task · `.` normal task · `>` full note · `j` today's journal · `#tag` idea with tag · _(no prefix)_ → idea
- **🔬 Research mode**: quick capture from Chrome, **arXiv auto-parsing**, **topic-map picker** to file straight into the right project, and one-click undo.
- **📓 Notebooks** with multi-page markdown editing, **`[[wiki-links]]`** between notes (with alias support), and a **Map** view of the knowledge graph.
- **� Monthly recurring habits + streak grid** — define a habit once (every day, weekdays only, Sundays, custom set), toggle it on Today, and the **Review** page renders a calendar heatmap of every ✅ / ❌ for the current month.
- **Vault** — fast global search across notes, tasks, projects, links, and tags.
- **Command palette** — press `Ctrl+K` or `Cmd+K`, or tap the shortcut in the search bar. Filter by notes, tasks, projects, notebooks or commands. The palette searches titles across all eligible records and displays the best 40 matches. Select a task to edit it directly.
- **Mobile-first PWA** — install to home screen, bottom nav bar, side-drawer tools, browser back-button works in-app, share-target capture from any other Android app via [HTTP Shortcuts](#mobile--phone-capture).
- **Self-hosted storage** — records live in `data.json` and files in `attachments/`.
- **🤖 Coding-agent knowledge base** — let an AI agent (Copilot / Claude / Cursor) read and write a project's tasks, decisions, and docs over the REST API, so UltraNote becomes the single source of truth for agent-assisted projects. [See the workflow ↓](#-coding-agent-projects--a-shared-knowledge-base)
- **No build step.** The Node.js server serves the app, Markdown renderer and math fonts locally.
- **Offline text drafts** on localhost or HTTPS, **auto-sync** across tabs, and **password login** with rate-limit + lockout.

---

## Feature tour

### Today — your one rolling page

<p align="center">
  <img src="docs/screenshots/01-today.png" width="780" alt="Today view">
</p>

The **Today** view is the front page of the app. Open it and you see, in one scroll:

- The current daily note — created from a customizable template (meeting notes, weekly review, course notes, etc.)
- **Tasks**: pending, due-today, overdue badges, snooze, complete, edit (subtasks + description)
- **Scratchpad**: ephemeral text area for half-thoughts
- **Daily log** with **Work Log** and **Personal Journal** in the same space. The `j` quick shortcut still appends to the daily note’s Journal heading.
- **Quick-add** field with priority/date selectors

**Review deadlines** directly below the daily title. Select **Overdue**, **Due today** or **Upcoming** to see open tasks across projects, notes and daily pages. Select the active count again to collapse the list. The first three are shown by date. Switch to **High priority first**, choose **Show more**, or open **Planner** for the full filtered timeline.

- Tap a source name to return to its project, day or note.
- Use the circle to complete a task. The calendar opens date shortcuts, a custom date field and **Edit task**. Rescheduling records the change in the task journal and keeps the task in its original location.
- **Undo** is available for 15 seconds after the latest completion or date change in this panel. It also reverses creation of an unchanged follow-up for a repeating task.

[Desktop preview](docs/screenshots/deadlines.png) · [Phone preview](docs/screenshots/deadlines-mobile.png)


### Review remaining

[Today on a phone](docs/screenshots/day-tasks-phone.png) · [Desktop review](docs/screenshots/day-desktop.png) · [Phone review](docs/screenshots/day-phone.png) · [Example routine](docs/workspace-guide.md#keep-today-manageable)

- **Focus** pins up to three tasks. Use the star, or open **•••** on a phone. The daily note's editable Top 3 section stays separate.
- **Tasks** holds your planned work. **Captured today** collects new Today tasks from phone and browser shortcuts and task entries from Quick Capture. Expand the heading to see them on busy days. Your existing shortcuts, link actions and monthly routine checkboxes still work.
- **Unfinished from previous days** shows earlier open daily tasks. They stay on their original day until you act. **Review remaining** includes those tasks and today's open daily items. Select a filter and check individual rows or **Select all**. Confirm a single action for the selection.
- **Today** moves the original tasks into today's list and keeps their deadlines. **Tomorrow** and **This week** set due dates and show tasks on the chosen day. Planner date changes also move these scheduled items. **Project** moves them to an active project. **Backlog** parks them for later.
- **Reading** files one URL, DOI or arXiv identifier per task and keeps existing bookmark progress. **Research** files the task and context in the Research inbox. Find the original tasks and journals in **Review → Tasks → Filed**. Reopening leaves the bookmark or inbox entry in place. The bookmark icon on a link still saves a copy to Reading without retiring the task.
- **Drop** asks for a reason. **Done** records completion, including the usual next occurrence for a repeating task. Filing and deferring do not count as completions.
- **Suggest locally** sends up to 20 selected or filtered task summaries and up to 40 project names to the configured local model. Suggestions require your approval. Phone saves never invoke this step. The separate **Weekly cleanup** filter appears for tasks aged 30 days or more.

<p align="center">
  <img src="docs/screenshots/17-backlog.png" width="820" alt="Today view with Unfinished from previous days and Backlog sections expanded"><br/>
  <em>Below the active task list: <strong>📋 Unfinished from previous days</strong> (with FROM-date chips and overdue badges) and a shared <strong>Backlog</strong> parking lot — nothing slips through the crack between days.</em>
</p>

On a phone, [sign-in](docs/screenshots/mobile-sign-in.png) uses a blue mountain scene on first visit. Once the browser has a saved theme, sign-in follows the device’s cached palette and scenery preference.

### Compact lists

Desktop examples with sample data · [Today](docs/screenshots/today-columns.png) · [Monthly](docs/screenshots/monthly-schedule.png) · [Projects](docs/screenshots/project-columns.png)

**Today** uses two equal columns on desktop. On busy days, Quick Capture, Scratchpad and Daily log share the right column beside Tasks. On shorter days, Daily log spans the space below both panels. Phones keep the stacked layout.

**Monthly Planning** and **Recurring** on Today show the entire schedule in a continuous list. Type in the filter to narrow it down. Clear the filter to show all tasks again. Monthly also has a grid view.

Other long lists start with a few items on phones. Use **‹** and **›** to page through them, or **View all** to scroll the whole list in place. **Compact** returns to the previous page. Searches cover the full list. Selections in Library, Vault, Notebooks and Research Lab carry across pages.

On phones, **Source actions** in Library and **Compare & export** in Research Lab open the extra tools. To turn off list paging on this device, uncheck **Compact lists** under **☰ → Settings** on phones or **Tools** on desktop. The dedicated work history and project readers stay available.

### Daily log and local work summaries

Open **Today → Daily log**, below the scratchpad. On a phone, tap **Daily log ↓** near the top of Today to jump there.

1. In **Work Log**, choose a project if relevant. Pick **Development**, **Experiment**, **Blocker**, **Discovery**, **Decision** or **Result**. Write one specific observation, such as “Calibration error dropped from 8.2 mm to 2.3 mm after updating the camera extrinsics.”
2. Check the time and press **Add entry** or `Ctrl/Cmd+S` in the work form. The entry belongs to the date shown on Today. **Edit** lets you correct or delete it. Drafts survive switching between the two panels in the current session. Save before refreshing.
3. Tap **Work summary** in the Daily log header. Select **Daily** for the displayed date or **Weekly** for its Monday–Sunday week. Review the dates and entry count, then select **Generate**. Close the sheet to continue using the journal while the local model works. Open it again to see the report.
4. Expand a result to check its source entries. Use **Copy summary** for your stand-up or weekly report. Review the text before sharing. AI summaries can contain errors.
5. Switch to **Personal Journal** for reflections, mood and timestamps. Existing journal entries stay in place.

**Keep Today short.** The three newest entries appear as single-line previews. Tap a preview for the full text or use **Edit** to correct it. The project filter applies to the timeline. Daily and weekly summaries still include all projects. **View history** or **Show earlier** opens a searchable panel with morning, afternoon and evening groups. Switch to **All dates** to find previous work. Select a type count to narrow the list.

**Resolve a blocker.** Open the blocker and choose **Resolve blocker**. Write a new result for today, or select an existing non-blocker entry from the same project dated on or after the blocker. Reopening keeps the result. Deleting a linked solution reopens its blockers.

**Review a project.** Each project shows its two latest work entries and a searchable history. Add a task or note above its list. Scroll within the panel to see everything beyond the first five tasks, two backlog items or three notes. Select **View all** to search the full list. Closing the reader returns you to your scroll position. Date sorting puts pinned notes first. On phones use **•••** for task actions.

**Ask about past work.** In **Ask UltraNote**, choose a local provider and **Work Log** or **All sources**. Search for the original issue or a solution, then choose **Open** to check the source. Work entries stay out of cloud and MCP search.

Work Log saves without an AI model. Summaries use the [local server model configured for research briefings](#daily-research-briefing), in order of preference LM Studio, llama.cpp, then Ollama. Only work entries for the selected period are used, including their timestamps, project names and types. Personal journal text, moods, daily notes and scratchpad content are excluded. There is no cloud fallback.

The server saves each successful report with the work log. Return to the date, open **Work summary** and select **Daily** or **Weekly** to read it again. Regenerating replaces a report only after success. Adding, editing or deleting an entry clears the affected day and week reports. Long periods are processed in batches and may take several local model calls.

[Desktop example](docs/screenshots/work-log.png) · [Phone example](docs/screenshots/work-log-phone.png) · Both use sample entries and a simulated model.

### Save a lesson or quote from Today

1. Next to a recurring task such as **TEDx**, tap **Insight** or the pencil icon on a phone.
2. Choose **Insight**, **Quote** or **Reflection**. Write the entry and optionally add the speaker, title or URL.
3. Check **Save to**, then press **Save** or `Ctrl/Cmd+S`. You stay on Today. Tick the task separately when you finish it.

UltraNote adds the selected day, task and entry type. By default, TEDx insights go to **Commonplace Book → TEDx Lessons** and quotes go to **Quotes worth remembering**. The first save creates the notebook and page if needed. Expand **Save to** to pick a personal notebook and an existing page or name a new page. The choice follows that task name and entry type into the next month. Renaming a task gives it a separate preference.

For a standalone quote, tap **+ → Quote** on your phone or use **Quick Capture → Quote** on desktop. Quick Capture remembers its own destinations. If a save is unconfirmed, leave the panel open and retry the same entry. Saving requires a connection to your UltraNote server.

Expand **Recent writing on this page** to check the end of the selected page. For a longer review, use **Notebooks** or search **Notes** in **Ask UltraNote** for a distinctive phrase, source or task name.

[Desktop preview](docs/screenshots/today-insight.png) · [Phone preview](docs/screenshots/quick-quote-phone.png)

### Quick capture (the killer feature)

<p align="center">
  <img src="docs/screenshots/04-quick-capture.png" width="640" alt="Alt+N quick capture with prefix legend">
</p>

Hit `Alt+N` on desktop or tap the `+` button on mobile. A focused input pops up with a tiny legend below it:

| Prefix | Goes to |
|---|---|
| `!buy milk` | 🎯 Today, high-priority task |
| `.water plant` | 🎯 Today, normal task |
| `>thought worth a full note` | New note in 💡 Ideas |
| `j felt productive` | Appended to today's `## Journal` section |
| `#research arxiv link` | 💡 Idea tagged `research` |
| `random thought` _(no prefix)_ | 💡 Ideas Vault |

No mode switching, no menus. One keystroke decides everything.

### Research Radar

Open **Research → + Follow**. Choose **Interest**, **Person** or **Lab** and enter a phrase or name. Tick only the sources you want to contact. Use **Accounts and profile links** to add exact handles or URLs. Select **Follow**, then **Check now**. No topics or accounts are preselected for you.

| Source | What gets checked |
|---|---|
| arXiv | Recent submissions using a topic phrase or author name |
| Crossref | Relevant titles, author names or lab affiliations from the last 90 days |
| GitHub | Recently updated repositories matching a phrase or owned by a user or organization |
| Hugging Face | Recently updated models by search term or exact account |
| RSS / Atom | A public HTTPS feed, including lab news, technical blogs and conference updates. Each check reads the latest entries from the feed regardless of watch name. |
| X | Optional recent search by topic or posts from a specified account. Requires an eligible X API plan and a bearer token. |
| LinkedIn, Google Scholar and personal sites | Profile or search links in **Following**. Open manually in your browser. |

**Following** lets you change the schedule, edit a watch, pause, resume or unfollow. Use separate entries for different feeds. Automatic checks run on your server while UltraNote is running, even with the browser closed. The default interval is 24 hours. Choose 6 hours, weekly or manual only as needed. The scheduler checks for due work every five minutes. Use **Check now** for immediate results. A scan reports counts or errors by source. Failed sources keep previous results.

**New** lists discoveries that have not been saved or dismissed. Filter by watch or provider. Items matching several watches or sources come first, then the newest dated items. The same URL can show several match reasons. Name searches can match people with similar names and incomplete affiliation records. Check the original before attributing an item. Dates reflect the source, including update dates for feeds and repositories.

Use **+ Reading list** to save a bookmark, **+ Today** to create a task, or **Dismiss** to hide an item. Restore it from **Dismissed**. A scheduled scan never adds tasks or bookmarks by itself. Unfollowing removes that watch's matches from the dashboard and keeps your saved work. The radar stores up to 40 watches and 300 recent results in data.json. It samples up to eight items per source per watch per check. It is intended for discovery and can miss updates on busy feeds.

**Social platforms**. For manual follows, clear all source checkboxes, add the exact LinkedIn URL or X handle, and open the profile from **Following**. On Android, share a post with the [UltraNote shortcut](#android-clipboard-and-share-menu) and choose **Reading list**. LinkedIn and X bookmarks also appear under **Saved from LinkedIn and X** on Research. Restricted posts may require a separate browser sign-in.

**Privacy and API costs**. Selected providers receive the relevant query, account name or feed request. Use public feeds without credentials. Radar never needs browser cookies. For optional X automation set the local server environment variable `X_BEARER_TOKEN`, restart, then select X on individual watches. Check your [X API access and pricing](https://docs.x.com/) first. Manual and scheduled X searches may incur charges. Keep the token out of Git and browser settings. No X token is required for the other sources.

[Desktop example](docs/screenshots/radar.png) · [Phone example](docs/screenshots/radar-phone.png) · Both use sample data.

### Daily research briefing

Open **Research → Research Radar → Daily research briefing**. Today also has a shortcut when you have active watches or a saved edition. Briefings appear in UltraNote, with no separate notifications or emails.

1. Start a local instruction model on the UltraNote server. The briefing reuses the reading preview configuration. Run one of the checks below to find available model IDs.
2. Set the matching variable in the local server environment and restart UltraNote. If several are configured, the first one in this table wins.
3. In Research, follow interests, people or labs and select at least one automatic source. Use **Check now** to fetch matches. Once the check finishes, open the briefing and select **Generate now** or read the edition already prepared.
4. Set **Schedule** to an hour in the displayed server time zone or **Manual only**. Automatic generation defaults to 07:00 and runs at most once per day after a successful edition. The server checks every five minutes and shortly after startup. It must be running, but the browser can be closed.

| Model host | Check | Server variable |
|---|---|---|
| LM Studio | `npm run ai:check -- studio` | `LM_STUDIO_MODEL` |
| llama.cpp | `npm run ai:check -- llama` | `LLAMA_CPP_MODEL` |
| Ollama | `npm run ai:check -- ollama` | `OLLAMA_MODEL` |

**What the model sees.** The server selects up to ten discoveries from the last seven days, starting after the most recent edition from a prior day. Cross-watch matches and variety across watches take priority. The loopback model receives titles, source snippets, dates, provider names and matched interest, person or lab names. It receives no workspace notes, tasks or account credentials. No cloud AI fallback is used. Brief generation makes no extra source searches. Radar refresh settings are independent, so manual-only Radar requires a manual check for fresh results. Profile shortcuts, paused watches and dismissed discoveries are excluded.

**How to use the result.** Each edition recommends up to three reads, explains their relevance and suggests a question for each. It may propose a comparison between two picks. Original links come from Radar. The model sees excerpts and may misinterpret them. Check the linked evidence, especially for names and lab affiliations. Use **+ Reading list** or **+ Today** to act on a recommendation.

**History and quiet days.** UltraNote keeps the most recent 14 editions in the workspace database, including their source snapshots. Regenerating replaces today's edition only on success. Changing a watch affects future generation and leaves archived editions intact. If there are no eligible discoveries, the server skips generation and checks again later. If the model is unavailable or its output cannot be used, the previous edition remains available. Automatic retries wait an hour. You can retry manually after loading the model.

[Desktop example](docs/screenshots/daily-brief.png) · [Phone example](docs/screenshots/daily-brief-phone.png) · Both use sample discoveries and simulated local model responses.

### Research Lab

Open **Research → How to use Research** for a guide with shortcuts. [Read the workflow](docs/workspace-guide.md) or see [Ask](docs/screenshots/unified-ask.png), [People](docs/screenshots/people-directory.png) and [Review on mobile](docs/screenshots/review-phone.png) with sample data.

[Update Linux and try the research workflow](docs/research-lab.md). Select Library papers or saved Reading links to compare evidence, check gaps, track hypotheses and log experiments. Turn results into a manuscript draft and review your week in Coach. Local AI can propose page-backed findings and a plan for review. PDF text extraction requires Poppler on the server.

[Comparison matrix](docs/screenshots/lab-matrix.png) · [Coach on a phone](docs/screenshots/lab-coach.png)

### 🔬 Research mode

<p align="center">
  <img src="docs/screenshots/07-research.png" width="780" alt="Research dashboard">
</p>

A capture-first inbox for things you stumble on while reading.

- **Save from Chrome** with the bookmarks bar shortcut or the [optional extension](chrome-extension-agent-capture/README.md). Both offer the same four destinations as the phone chooser. [Set up Chrome capture](#save-from-chrome).
- **`?capture=<text>&dest=research|today|ask` URL endpoint**: works with iOS/Android share sheets, automation tools, anything that can hit an HTTP URL. `dest` defaults to `research` if omitted.
- **arXiv auto-parser**: pasting an arxiv.org link parses title, authors, abstract, categories, and saves a structured note ready to triage.
- **Topic-map picker**: file an inbox item into an existing project topic, or create a new one in the same modal. Choice is remembered.
- **Undo toast**: every file action shows an interactive toast with an **Unfile** button for 8 seconds — restores both the item and any cleaned-up bullet line.
- **Status pills** on notes: `📥 Inbox`, `📖 Reading`, `✅ Read`, `✍️ Annotated`, `🔁 Follow up`, `🗄️ Archived`.

### Notebooks, wiki-links, and the Map

<p align="center">
  <img src="docs/screenshots/notebook-overview.png" width="780" alt="Robot learning notebook with two pages and a paper selected for Ask, plus open tasks">
</p>

[Notebooks home](docs/screenshots/notebook-home.png) · [Phone layout](docs/screenshots/notebook-overview-phone.png) · [Research notebook walkthrough](docs/workspace-guide.md#notebooks)

- **Notebooks** lets you search page text and tags across notebooks, pin active work and resume recently opened pages.
- Start a **Research project** with a question, a paper review and an experiment log. Add meeting notes, link saved sources and track tasks from each page.
- Select up to six pages and linked records together for **Ask UltraNote**. Export your pages and tags to Markdown with **Export .md**.
- Anywhere in markdown you can write `[[Another Note]]` or `[[Another Note|shown text]]` and it renders as a real link. Missing notes render in a distinct style so dead links are visible.
- The **🗺️ Map** view shows the graph of `[[wiki-links]]` between notes — collapsible, filterable, with an orphan section.

<p align="center">
  <img src="docs/screenshots/12-map.png" width="780" alt="Note Map showing wiki-link connections between notes"><br/>
  <em>The <strong>Map</strong> resolves every <code>[[wiki-link]]</code> into a real edge — root notes at the top, project-colour chips, connection badges, and an Unlinked section so orphans don't hide.</em>
</p>

### Projects

<p align="center">
  <img src="docs/screenshots/02-projects.png" width="780" alt="Projects view — tasks, notes, progress">
</p>

- Each project gets its own task list and notes pile.
- Custom **templates per project** for new notes.
- Auto-carry incomplete tasks day-to-day (per-project toggle).
- Recurring tasks (daily, weekly, weekdays, monthly, custom day-of-week) — and **duplicate recurring instances are hidden from Pending / Upcoming / palette**, so the lists don't drown in noise.

### 📖 Journal, 🗓 Monthly, 📊 Review

- **Journal** — chronological history view of every `## Journal` block from every daily note, with mood emoji, word count, search, and date filters.
- **Monthly** — the **recurring-task planner**. Define habits or rituals once (every day, weekdays only, specific weekdays, or a single weekday like Sunday) and they materialise as virtual tasks on every matching daily note. Toggling them complete on Today writes a `completions[YYYY-MM-DD] = true` flag straight onto the recurring entry — not a new task per day — which keeps Pending lists clean and lets the Review page reconstruct the full streak.
- **Review** compares the last 7, 14 or 30 calendar days with the previous period. Select a bar to inspect completed tasks and habits. Open Tasks to filter by due date or priority, reschedule, complete or reopen work. Research links to the weekly coach and current records. Activity includes the habit grid, notebooks, recent logs and tags. Find duplicates and Trash under Cleanup.
- **People** groups profiles by role or topic, filters by star, meeting status or follow-up, and opens a Radar watch for review. You can still paste a full Markdown profile.
- **Vault** includes note cards, status filters, persistent sorting during searches and selection of up to six notes for Ask. The writing toolbar includes exact find and replace, text appearance and reading time.

<p align="center">
  <img src="docs/screenshots/08-monthly.png" width="410" alt="Monthly planning view with five recurring habits">
  <img src="docs/screenshots/14-journal-history.png" width="410" alt="Journal history view with mood emoji and expanded entries"><br/>
  <em>Left: <strong>Monthly</strong> — define each habit once with a schedule (every day, Weekdays, Sun-only, …).&nbsp; Right: <strong>Journal</strong> aggregates every daily `## Journal` block with mood, word count, and date filters.</em>
</p>

<p align="center">
  <img src="docs/screenshots/18-habit-streaks.png" width="820" alt="Habit Streaks grid for the current month"><br/>
  <em>The <strong>Habit Streaks</strong> grid on Review walks every recurring entry across the month: ✅ done, ❌ missed, – not scheduled today, · no daily note yet. Skim a row to spot the streak you don't want to break.</em>
</p>

<p align="center">
  <img src="docs/screenshots/review-overview.png" width="820" alt="Review overview with completion chart, deadlines and project progress"><br/>
  <em><strong>Review</strong> shows recent activity, current deadlines and project progress. Open Activity for habits and Research for the Lab.</em>
</p>

### 🔍 Vault & 🔗 Links

<p align="center">
  <img src="docs/screenshots/06-vault-search.png" width="780" alt="Vault search results">
</p>

- **Vault**: a single search box that ranks across all notes, tasks, projects, and links. Tag-aware (`#research`).
- **Links** opens your reading list. Paste a URL, DOI such as `10.1000/182`, or arXiv ID such as `1706.03762` and press **Enter**. You can also click the bookmark icon on a task or Research link without changing the original entry.
- Use **To read**, **Reading** and **Finished** to track progress. Existing bookmarks without a reading status appear under **To read**. Use **Add reminder** (formerly **Add note**) to record why you saved something or where you paused. Existing reminders are preserved. Search by title, address, note, reminder or #tag.
- **Papers** shows DOI links, recognized arXiv papers and direct PDF URLs. **Open PDF** on an arXiv entry opens the paper online. Saving a reference stores the address locally. The optional preview service does not store a copy of the PDF.
- Pasted URLs in tasks and Research show a short label and domain. Open the label to visit the site. Tap **Copy link** to copy the full address and stay in UltraNote, including on plain HTTP. A checkmark confirms success. If your browser blocks automatic copying, [UltraNote selects the address](docs/screenshots/copy-link-phone.png) so you can press Ctrl+C or hold and choose **Copy**. For a URL-only task, choose **Name link** in the task editor to set your own title. UltraNote derives labels locally without fetching pages. [See Planner examples](docs/screenshots/link-labels.png)

<p align="center">
  <img src="docs/screenshots/reading-list.png" width="780" alt="Reading list with an arXiv paper and saved articles"><br/>
  <em>The <strong>Links</strong> page: pin the ones you reread, tag for quick filtering, jot a note on why you saved it — inline Edit / Pin / Delete on every row.</em>
</p>

### Take notes on a link from Today or Reading

1. Save a link as usual. Tap **Notes** beside it in **Today** or **Reading**. If you have a matching paper or Study note, it opens here. For a new note, choose a notebook or use **Source notes**. Opening an empty editor creates nothing.
2. Write in the sheet. It saves after a short pause. **Save**, **Ctrl/Cmd+S** and **Done** also save pending changes. Wait for **Saved** before closing the browser. **Open page** opens the full notebook editor, where you can rename or move the page.
3. Return through **Notes** on the same link. If you skipped bookmarking, open **Reading → All → Notes outside your list** or search for a phrase. **More → Save to Reading** adds the bookmark when you want to track progress. Checking off the task, finishing the read or deleting the bookmark keeps your page.

YouTube timestamps and short links share one video page. arXiv PDF and abstract links share a page for the same version. For other websites, keep the same address. The original link is available from the notebook page. A reminder stays with its bookmark and appears under **Saved with this link**.

The sheet requires a connection to your server. If another device edits the same page, compare the versions before choosing **Use latest** or **Append my draft**. Appending keeps your entire draft after the newer text. [Try the video walkthrough](docs/workspace-guide.md#take-notes-while-watching-a-paper-walkthrough).

### Deep reading

**One paper, one working note.** From a link in Today or Reading, open **Notes → Deep read**. For a new link, choose an existing note or **Start a note for this link → Open reader**. You can also use **Deep read** on a paper in Research, a Study note or a Library entry. The original editors, annotation tools, quick captures and reading progress remain available.

[Desktop reader](docs/screenshots/reader-desktop.png) · [Phone paper view](docs/screenshots/reader-phone.png) · [Phone notes](docs/screenshots/reader-mobile.png) · [Worked example](docs/workspace-guide.md#read-a-paper-in-depth)

- **Sources** connects the paper, project site and repository. Add each distinct URL once. Matching web highlights go into the same note. For a desktop PDF or clipboard text, choose that note in Paste session, Copy session or the Android Study picker. Ordinary Today and Reading shortcuts are unchanged.
- **Attach PDF** adds the downloaded file to the note. UltraNote serves PDF.js locally and only loads it when needed. Use **Add paper outline** to append the Research prompts without replacing existing text. Attaching a PDF or adding the outline marks the note as a paper. **Mark as research paper** also works without a file.
- Select text and choose **Highlight** to save the passage with its page reference. **Highlights** includes older Library annotations. Use **Figure** and drag a rectangle around a diagram, equation or scanned excerpt. Optional local OCR can add searchable text. **+ Page** inserts a reference into your writing. In **Preview**, a page reference takes you back to the PDF.
- **Ask selection** lets you review the excerpt and question before sending them to your configured local model. **Add answer to notes** is optional. **+ Question** and **+ Experiment** link the paper in Research Lab. **+ Task** creates a follow-up for Today or a project. **Done** saves pending edits and your place in the PDF.
- If you already have separate notes, open the one you want to keep using. Choose **Sources → Combine existing notes**, review the title and confirm. The reader brings across the other text, files and annotations and routes future Study captures here. The other editor retains its original copy. Later edits to that copy stay separate. UltraNote leaves older duplicate destinations alone until you combine them.

Run `npm ci` after updating and restart the existing service. PDF.js declares Node.js 22.13 or newer for installation. This release was tested on Node.js 24. The reader needs a connection to your UltraNote server. Web links open externally and PDFs must be attached for page tools.

### Reading previews and local AI

**Finding a link later.** The bookmark button keeps the full name of a labeled link or the title shared with a single URL. Reading can also display an older bookmark using a matching task name or a saved preview. The original address stays intact, including any video timestamp. Search the full title even if it takes more than two lines to display. Tap **More** on a phone to see the full name.

**Find titles** appears when your current shelf and search contain unnamed HTTPS links. On a phone open **Options → Find titles**. Filter first if you want to narrow the selection. After confirmation, the server looks up titles for up to 25 matching links in the background without calling a language model. This leaves notes, tags, progress and custom names in place. For supported YouTube links it requests the video title by ID. If a site cannot provide a title, use **Edit** to supply one or **Refresh** to retry.

After updating, install the locked dependencies with `npm ci`. Set `ULTRA_LINK_METADATA=1` in the server environment and restart the service to enable automatic lookups on new or changed **Reading list** URLs. Automatic lookups are off by default. For individual bookmarks use **Get details** or **Refresh**. On phones, tap **More** first. Links saved only to tasks, Research inbox or notes remain local. Tap the bookmark icon to send one to Reading.

Your server requests public HTTPS pages including their query strings, follows up to three redirects, uses arXiv abstract pages and sends DOI identifiers to Crossref. Sites can see your server's IP. Avoid enabling automatic lookup for sensitive or signed links. No cookies, browser sessions or private notes are sent. Private network addresses, plain HTTP, login-only content and arbitrary PDF files are unsupported. A failed lookup leaves the original bookmark intact. Jobs run in memory. After an interrupted job use **Get details**.

If a model is already running locally, set its loaded model ID in one of these environment variables. UltraNote uses the first configured option below. Run `npm run ai:check` to check local availability.

| Variable | Local service |
|---|---|
| `LM_STUDIO_MODEL` | LM Studio on port 1234 |
| `LLAMA_CPP_MODEL` | llama.cpp on port 8080 |
| `OLLAMA_MODEL` | Ollama on port 11434 |

The model receives only the retrieved title and an excerpt. A **Local AI summary** may omit details or contain mistakes. With no usable model response, the preview displays a **Source excerpt** when available. Suggested topics combine local model output, page keywords and title terms. Tap a suggestion to accept it. Search the reading list by author, title, summary, note or tag.

### Writing and reading

[Visual editor on desktop](docs/screenshots/visual-editor.png) · [Phone view](docs/screenshots/visual-phone.png)

**New Note** starts with rich text for a blank note unless you chose Markdown. On an existing note or notebook page, choose **Write → Rich text**. In Today, open the daily note for writing first. In Study Notes, choose **Format → Rich text**. Deep Reader has the switch under **Aa**. The browser remembers your choice separately for each editor. The sidebar starts in rich text for ordinary notes.

- Select words and use **B**, **I**, **Link** or inline code. Use **H2**, list or task to change a block. On narrow screens, more controls are under **•••**.
- Paste, drop or choose a local image. Wait for the image to appear, then save as usual. To move a figure independently, put it on its own line.
- Drag the six dots at the left of a block. On a keyboard, click in a block and press **Alt+↑** or **Alt+↓**. Press **Ctrl/Cmd+Z** to undo. Each source line, including a blank line, is one block. Drag a heading to move its entire section, including nested headings, up to the next heading of the same or higher level. Alt+↑ and Alt+↓ swap sibling sections. Undo restores the whole move.
- Choose **Markdown** for source editing, slash commands, wiki-link completion or complex syntax. Split view pairs Markdown with the rendered preview. Rich text renders Markdown tables, code fences, dividers and supported TeX equations. Click a rendered block to edit its source, then click another paragraph to render it again. Remote image references stay as text. Switching modes starts a new undo history.

Paste with **Ctrl/Cmd+V** to keep supported webpage formatting or import a chat's Markdown. The editor recognizes KaTeX annotations and bracketed calculations, including common escaped Markdown artifacts. Use **Ctrl/Cmd+Shift+V** to bypass clipboard conversion. Markdown mode shows the source. Unsupported equations remain editable text. The importer skips page controls, scripts and remote images. Paste a screenshot separately to keep a figure.

Notes remain Markdown. No bulk conversion or new database is required. Only uploaded image paths are stored in the note. See [how to rebuild the shared editor](rich-editor/README.md).

In Notes and notebook pages, press Enter in the title to start writing. Pick **Write** for Markdown, **Split** to see a live preview alongside the source on wide screens, or **Preview** to read. On phones, **Tools** holds Outline and the other document actions. Formatting, Find and text appearance open one at a time. In Today, switch back to Preview when you finish editing.

[Desktop split view](docs/screenshots/writing-split.png) · [Phone editor](docs/screenshots/writing-phone.png)

Select one or more lines before applying a list. Repeat the same command to remove the markers. **Format → •••** includes equations, tables, code blocks and diagrams. In Deep Reader, use **Aa**. In the Chrome sidebar, use **Aa → MD** to work in Markdown.

A dot on the Notes Save button indicates pending edits. Save before leaving the note and check for any sync warnings. The sidebar keeps its own temporary browser-session draft until you save it.

| Shortcut | Action |
| --- | --- |
| Ctrl/Cmd+B or I | Bold or italic |
| Ctrl/Cmd+Alt+1, 2 or 3 | Heading level |
| Ctrl/Cmd+Shift+7, 8 or 9 | Numbered list, bullets or tasks in Markdown |
| Ctrl/Cmd+F | Find in the active main writing field |
| Ctrl/Cmd+Shift+V | Paste plain text |
| Alt+Shift+V | Cycle the note or notebook view |


- Markdown rendered with [marked](https://marked.js.org/)
- Inline `$math$` and block `$$math$$` rendered with **KaTeX**
- Fenced code blocks syntax-highlighted with **highlight.js** (GitHub Dark theme)
- **Sketch canvas** modal — draw with finger/stylus, embed PNG into the note
- **Voice memo** recorder modal — attach audio to a note
- Ctrl/Cmd+S to save the active note

### Themes

Open **Themes** in the header or tap the circle on a phone. Select one preset, read the sample and press **Apply**. Only the checked card controls the preview. **Cancel** or **Escape** restores the previous look.

For a black screen with larger text, choose **Deep Focus**. **Midnight** uses neutral white on black. **Precision** uses smaller text and icy blue accents. **Paper** provides a bright page for proofreading and **Book** uses warm cream paper with serif text.

Your existing setup appears under **Custom**. Expand **Customize appearance** for all sixteen palettes, accents, reading styles, text size, shorter lines and the Today landscape. Adjusting a preset switches the checkmark to **Custom**. You can always select the original preset again.

Open a link’s **Notes → Preview → Focus** to read without the writing controls. **Escape** exits focus and keeps the note open. [See the examples, evidence and test results](docs/reading-themes.md).

| Pure black background | Default accent | Optional Today landscape |
|---|---|---|
| Black gold | Yellow | Golden horizon |
| Black rose | Pink | Rose horizon |
| [True black](docs/screenshots/black-tasks.png) | White | Moonlit mountains |
| [Glacier](docs/screenshots/theme-glacier.png) | Ice blue | Alpine peaks and a ringed planet |
| [Ember](docs/screenshots/theme-ember.png) | Amber | Desert sunset |
| [Canopy](docs/screenshots/theme-canopy.png) | Mint | Forest and crescent moon |

Leave **Follow system** off to keep one preset all day. Turn it on to save one light and one dark choice. **In use** marks the mode your device is using. You can preview either mode before applying. Deadline warnings, high priorities and custom covers retain their colors. Choose **Edit → Cover color → Theme accent** to make a notebook follow the workspace.

[Sign-in](docs/screenshots/sign-in.png), [startup](docs/screenshots/opening-phone.png), phone capture and offline drafts reuse colors from the last workspace opened in that browser. Sign-in and startup use True black on a new browser. The workspace stays hidden until your settings and data load. If opening takes more than eight seconds, you can retry or open Offline drafts. If your Android shortcut uses a separate browser, open UltraNote there once after updating. The capture chooser reads colors locally and makes no extra request for them.

[Phone sign-in](docs/screenshots/sign-in-phone.png) · [Phone picker](docs/screenshots/appearance-phone.png) · [Today on a phone](docs/screenshots/black-today-phone.png)

![Appearance with Deep Focus selected and a live reading sample](docs/screenshots/appearance.png)

### Sync and offline drafts

- Auto-sync poll keeps two open tabs in agreement
- The service worker caches the standalone drafts editor and its color helper for offline writing.

---

## Mobile & phone capture

UltraNote has a real mobile story, not just a "yes it scales down" story.

### What you get on phone

<p align="center">
  <img src="docs/screenshots/09-mobile-today.png" width="240" alt="Mobile Today">
  <img src="docs/screenshots/10-mobile-fab-capture.png" width="240" alt="Mobile FAB capture">
  <img src="docs/screenshots/11-mobile-drawer.png" width="240" alt="Mobile drawer">
</p>

- **Bottom bar** for Today, Planner, quick capture (+), Reading and Ask. On narrow screens use **Show daily note** to expand your writing and **•••** for priority, dates or task actions.
- **Side drawer** (☰ top-left) for the full notes list, projects, and tools — auto-closes when you tap outside or pick something.
- **Reading** shows the main actions first. Tap **Options** for title, tags and export, or **More** on an item to see the summary, suggestions and editing tools.
- **Browser back button** navigates through your in-app views one step at a time (no more swiping out of the app by accident).
- **Reload preserves your current view** — refreshing while reading note X leaves you on note X, not Today.
- **Install to home screen** — Chrome's `⋮ → Add to Home screen` adds a launcher icon that opens UltraNote in standalone mode.

<img src="docs/screenshots/today-compact.png" width="250" alt="Today on a phone"> <img src="docs/screenshots/reading-compact.png" width="250" alt="Sample article with local summary and suggested tags">

### Save from Chrome

Choose **Tools → Download Chrome extension** on any computer where you can sign in. Extract the ZIP and follow INSTALL.txt. The server assembles the current extension files on demand. The ZIP includes the server address you used to download it, with no passwords, tokens or notes. Keep it private. Download from the address reachable on the target computer. Existing settings take priority.

**Start with the bookmarks bar.** In UltraNote, open **Research → Save from Chrome** and drag **📥 Capture to UltraNote** to the bookmarks bar. Press Ctrl+Shift+B to show it on Linux. Existing `/clip` bookmarks receive Paste session updates automatically. Drag the bookmarklet again once to include formatting when saving highlighted webpage text directly. There is no extension or token to configure.

<p align="center">
  <img src="docs/screenshots/chrome-capture.png" width="380" alt="Chrome capture example with a selected quote, an optional YouTube timestamp and four destinations">
  <img src="docs/screenshots/paste-session.png" width="380" alt="Paste session after saving three passages to a single Study note">
</p>

1. On a page, optionally highlight a passage. Click **Capture to UltraNote**. The updated bookmarklet asks Chrome to open beside your selection or near the center of the current window. Your browser or window manager may adjust placement. Check the title and edit the text if you want.
2. For a YouTube video, check **Start at** to save the current playback position when Chrome can read it. Leave it unchecked to keep the original URL.
3. Pick **one** destination. The picker closes after confirming a new save.

| What you want | Choose | What gets saved |
|---|---|---|
| Do something today | Today’s tasks | One linked task for your local date. The selection or note goes in its description. |
| Read or watch later | Reading list | A link in To read with your note. If the link is already saved, the picker leaves your existing progress and note alone. |
| Decide later | Research inbox | One entry to triage, even for a multi-line selection. |
| Collect quotes or takeaways | Study note | Captures append to the matching note. A new source creates a note tagged `study`. |

**Collect highlights while reading.** Highlight a passage, choose **Study note** and repeat on the next passage. Look for **Added to Study note** on subsequent saves. Search **Library → Study notes** for the title or a keyword. Each passage keeps its line breaks, with a divider between captures. Your edits and the original title stay in place. The same behavior applies to the extension's four quick saves when you choose **Study note**.

UltraNote recognizes ordinary section anchors, different pages of a PDF, YouTube timestamps, and arXiv abstract, HTML and PDF URLs for the same version. Different versions or unrelated URLs stay separate. Older notes with the `study` tag and the original source link on the first line can continue receiving highlights. If several match, UltraNote continues the most recently edited one and leaves the others intact.

Use **Notes → Deep read** in Today or Reading to continue a linked Study note or paper. For tracking reading progress, save a bookmark to **Reading list**. Clipboard text from other apps can go to a recent Study note, a new title or today's highlights.

The shortcut opens a small UltraNote window using your current browser session. The page title, address and selection travel in a URL fragment, which the picker removes on arrival. Nothing is written to your workspace until you choose a destination. Check the address before saving a private page. Chrome internal pages and some websites restrict bookmarklets or popups.

**Skip the popup with UltraNote Capture.** Highlight text on a webpage, right-click and choose **Save highlight to Study note**. The extension saves the selected text with the page title and source URL to the same Study note as the bookmarklet. A green ✓ on the pinned icon confirms the save. The command uses your existing UltraNote sign-in. No token is required.

**Read a desktop PDF without the extension.**

1. Choose **Paste session** at the bottom of the bookmarklet window. If the PDF viewer blocks bookmarklets, open **Research → Save from Chrome → Paste session** or bookmark `/clip` on your UltraNote server.
2. Choose a recent Study note, today’s highlights or **＋ New Study note…** and enter a title. Choose **This page** only to associate the passages with the webpage that launched the bookmarklet. A desktop PDF's file path and page numbers are not captured.
3. Click **Start paste session** once. Keep the window beside your PDF. Select text, press **Ctrl+C**, switch to the window and press **Ctrl+V**. On macOS use **⌘C** and **⌘V**. Wait for the saved count to increase and repeat. Each paste appends one passage to the same note.
4. Choose **Change note** when switching papers. Find the saved note in **Vault** by title or `#study`.

Ordinary paste works on a local HTTP server. **Save clipboard** is available when the browser supports direct clipboard access. The bookmarklet never watches for copies in the background.

**Save on copy with the extension.** In the desktop extension, open **Copy session**. Choose the suggested Study note, another recent one or **New Study note**. **Save clipboard** saves the current text or image once. **Start 15 min** saves new copies while the window is visible. Check **Include Chrome pages in this note** before starting to mix webpage and desktop highlights in one note with web source links. Leave it off for the original one-note-per-webpage behavior. Auto-save can include private text and images. Pause before copying anything sensitive. [Read about source matching and clipboard permissions](chrome-extension-agent-capture/README.md#copy-from-other-apps).

Already using the toolbar extension? Reload **UltraNote Capture** at `chrome://extensions` after updating the unpacked folder. The [extension guide](chrome-extension-agent-capture/README.md) covers setup, status badges and the optional text-only command.

### Study note clipboard formats

Both **Paste session** in the bookmarklet and **Copy session** in the extension append to the note you choose. When switching tools, pick that existing title from the recent list. Start a new note only once. Use **Vault → `#study`** to read or edit it.

| Copy | What appears in the note |
|---|---|
| Text from a PDF or app | Line breaks and plain text, including Markdown. The formatted limit is 100,000 characters per save. |
| Rich text from the web or a document | Headings, emphasis, lists, quotes and HTTP(S) links become editable Markdown when the app offers HTML. |
| Spreadsheet or web table | A Markdown table with the first row as headers. Plain tab-separated rows also work. Merged cells and styling may simplify. |
| Code | Preformatted blocks and recognizable snippets get code fences. Copy fenced Markdown to specify an exact language. |
| Equations | KaTeX renders `$x^2$`, `$$x^2$$`, `\(x^2\)`, `\[x^2\]` and supported LaTeX annotations. If a PDF only exposes garbled characters, copy a screenshot for visual fidelity. |
| Screenshot, chart or figure | Copy the actual image. One PNG, JPEG or WebP up to 10 MiB and 24 megapixels per save. The server stores a normalized PNG in `attachments/` and inserts an inline link. Remote image references in HTML are skipped. |

**Local text recognition.** The server runs Tesseract locally on Study images and appends searchable text below the image. It never sends images to a cloud OCR service. Check OCR against the figure, especially numbers and math. If the tool or language pack is unavailable, recognition times out, or no text is detected, the figure still saves. The OCR step has a five-second timeout. Wait for the checkmark before copying another item.

On Debian or Ubuntu, install `tesseract-ocr` and `tesseract-ocr-eng` with the system package manager. Run `tesseract --list-langs` as the service user to verify `eng`. Other languages can be selected with `STUDY_OCR_LANG`, for example `eng+deu` with both packs installed. Use `off` to disable recognition. Restart UltraNote after changing the environment. Refresh dependencies with `npm ci` when installing this update, then restart the server and reload the unpacked extension.

### Android clipboard and Share menu

Use [HTTP Shortcuts](https://play.google.com/store/apps/details?id=ch.rmy.android.http_shortcuts) with a **Browser Shortcut**. The chooser runs inside UltraNote in your signed-in browser. A background HTTP request cannot show it.

1. Open UltraNote on your phone and sign in. Use the same browser, host and port in the shortcut.
2. Duplicate your working clipboard shortcut. Name the copy **Save to UltraNote**. Choose **Browser Shortcut** if creating a new one.
3. Set the URL to `http://YOUR_HOST:3366/?dest=ask#capture={{clipboard}}`. Keep your own scheme, host and port. Insert your existing clipboard variable using the variable picker in place of `{{clipboard}}`. If starting fresh, create a Clipboard variable. URL-encode the variable value exactly once so that `&`, `+` and `#` survive. Leave the rest of the template unchanged.
4. Save it and add it to your home screen. Copy a link or passage, tap the shortcut, check the editable preview and tap a destination. Wait for confirmation. Use Back to return to the previous app.
5. For **Share** from other apps, use another Browser Shortcut with `/?dest=ask#capture={{shared}}`. Enable sharing into the text variable `shared` and add the shortcut to the Android share menu. This uses the selected content directly.

| Destination | Result |
|---|---|
| Today’s tasks | One task on today's daily page |
| Reading list | One URL, DOI or arXiv ID in Links → To read. A short shared title is kept. Existing links keep their progress. |
| Research inbox | One entry per nonempty line in Research → Inbox |
| Study note | Choose the latest Study note from today, a recent note or a new title. Line breaks are preserved. |

**Jump straight to the Study note picker.** Duplicate your Android Browser Shortcut and change `dest=ask` to `dest=study`. Keep the rest of your working URL intact, including the encoded clipboard variable. After copying, tap this shortcut, check the suggested destination and tap **Save highlight**. For a browser without a shortcut, open `/?dest=study` on your UltraNote server and paste the text. Clipboard text alone does not reliably identify the original webpage.

The fragment after `#` keeps the clipboard value out of the initial web request. Treat the shortcut as sensitive and use HTTPS or a trusted private network. For long documents use the note editor or attachments since Android and browsers limit URL length. If the chooser asks you to sign in, it carries the shared content through sign-in. If your session expires after opening the chooser, use **Sign in**, return to the capture tab and tap **Retry save**.

The shortcut opens a small standalone page, with no workspace download or external scripts. Only the Study note picker requests recent note titles. Each save sends the shared text and destination in one request. **Saved** confirms that the server wrote the item. Reading previews run separately when enabled. If confirmation takes longer than 12 seconds, use **Retry save** in the same tab. UltraNote remembers the last 128 capture requests to avoid repeating an accepted write. Launching a fresh shortcut creates a new request.

Existing `/?capture={{shared}}&dest=today` and `/?capture={{shared}}&dest=research` shortcuts still save immediately. Omitting the destination defaults to Research inbox. To show the chooser with an existing query template, set `dest=ask` instead.

<img src="docs/screenshots/phone-share.png" width="270" alt="Android capture chooser with four destinations">

## Quick start

### Prerequisites

- **Node.js ≥ 18**
- **npm**
- (optional but recommended) **pm2** for keeping it running

### Install & run

```bash
git clone https://github.com/tvpian/Ultranote_Lite.git ultranote
cd ultranote
npm install

# Run with a chosen password:
APP_PASSWORD='choose-something-strong' node server.js

# Open the printed URL (default: http://localhost:3366)
```

That's it for a local trial. Log in with your password, and the Today view will appear with a fresh template.

### Run as a service with PM2

```bash
npm install -g pm2

# Set APP_PASSWORD in the ignored .env file, then:
pm2 start ecosystem.config.js
pm2 save
pm2 startup        # follow the printed instructions to auto-start on reboot

# Useful:
pm2 logs ultranote
pm2 restart ultranote --update-env
pm2 stop ultranote
```

### Going beyond LAN

For phone access from outside your wifi, or to unlock full PWA install + share-target, you need HTTPS. Easiest paths:

- **[Tailscale](https://tailscale.com)** (free) — install on PC + phone, use the machine's tailnet name. Add **Tailscale Funnel** for free HTTPS.
- **Cloudflare Tunnel** — free, no port-forwarding, HTTPS included.
- **Caddy / nginx reverse proxy** with Let's Encrypt if you have a VPS.

Tell HTTP Shortcuts (or regenerate the bookmarklet from the Research dashboard) with the new HTTPS host instead of the LAN IP and you're done.

---

## Configuration

Set in `ecosystem.config.js` (or as environment variables when launching directly):

| Variable | Default | Purpose |
|---|---|---|
| `APP_PASSWORD` | unset | Password for session login. Without it the server is loopback only. |
| `HOST` | `127.0.0.1` without a password, otherwise `0.0.0.0` | Set to `127.0.0.1` for local access only. |
| `PORT` | `3366` | HTTP port |
| `NODE_ENV` | — | `production` recommended |

When a password is configured, all browsers must sign in. PM2 reads
`.env` through the ecosystem configuration. Direct starts on Node 22.9+ load
the same file. An existing environment variable takes precedence.

## Data, backups, and the two-repo pattern

Stop UltraNote and back up both `data.json` and `attachments/` together. Keep
`.env` and `backups/` in a protected location. Restore with the server stopped.
The rolling database snapshots contain file references. They cannot recreate
deleted attachment binaries. Check separately that any scheduled backup also
includes attachments.

### Recommended: separate backup repo + nightly cron

Keep code and data in two repositories. The included `backup.sh` commits `data.json` to a separate private repo on a schedule.

1. **Create a second private repo** for your data (e.g. `ultranote-data`).
2. **Generate a deploy key**:
   ```bash
   ssh-keygen -t ed25519 -C "ultranote-backup" -f ~/.ssh/ultranote_backup -N ""
   ```
3. **Add the public key** as a Deploy Key (with write access) on the data repo.
4. **Tell SSH to use it** in `~/.ssh/config`:
   ```
   Host github-backup
     HostName github.com
     User git
     IdentityFile ~/.ssh/ultranote_backup
   ```
5. **Clone the data repo** to a known location:
   ```bash
   git clone git@github-backup:YOU/ultranote-data.git ~/.local/share/ultranote-data
   ```
6. **Edit `backup.sh`** to point at your paths, then schedule it:
   ```bash
   crontab -e
   # 0 0 * * *  /path/to/ultranote/backup.sh >> /path/to/ultranote/backup.log 2>&1
   ```

Now you have versioned history of every change to your notes, separate from the code, restorable to any past day.

---

## Keyboard shortcuts

| Shortcut | Where | Action |
|---|---|---|
| `Alt+N` | Anywhere | Quick capture popup |
| `Ctrl+K` | Anywhere | Fuzzy command palette |
| `Ctrl+S` | Any editor | Save current note / page / draft |
| `Alt+Shift+V` | Note editor | Toggle markdown preview |
| `Alt+I` | Anywhere | Inbox capture modal (Research) |
| `Enter` | Task quick-add | Add task |
| `Esc` | Modals & panels | Close |
| `Ctrl+L` | Anywhere | Log out |

---

## Architecture

### Stack

- **Backend**: Node.js + Express 5, `express-session` + `session-file-store`
- **Frontend**: vanilla HTML/CSS/JS — no React, no build step, no bundler
- **Local rendering libraries** include marked, DOMPurify, highlight.js and KaTeX
- **Persistence**: a single `data.json` file (atomic write on save)
- **Sync**: client polls `/api/db` and reconciles into in-memory state; service worker caches static assets

### Files

| File | Purpose |
|---|---|
| `server.js` | Express server: static files, `/api/db`, login, sessions, IP allowlist |
| `index.html` | HTML shell — header, main grid, modals, bottom mobile bar, FAB |
| `app.js` | Client state, navigation, shared editors and core views |
| `notebooks.js` | Notebook search, overview, templates, linked sources and page actions |
| `styles.css` | Theme tokens, responsive layout, mobile drawer + FAB, component styles |
| `themes.js`, `theme-cache.js` | Live preview, palette preferences and browser-local colors for standalone screens |
| `sw.js` | Service worker — versioned offline cache |
| `manifest.json` | PWA manifest (install + share-target) |
| `autosync.js` | Cross-tab polling sync layer |
| `radar.js`, `radar-service.js` | Research Radar dashboard, watch settings, source checks and scheduling |
| `research-mode.js` | Research dashboard, bookmarklet, arXiv parser, topic-map picker |
| `capture.html`, `phone-capture.js` | Standalone clipboard chooser and single-item save handler |
| `ui-extras.js`, `ui-polish.js` | Command palette, polish details, mobile niceties |
| `editor-extras.js` | Editor toolbar, wiki-link autosuggest, etc. |
| `power-features.js` | Advanced shortcuts, sketch/voice modals, integrations |
| `ecosystem.config.js` | PM2 process definition |
| `backup.sh` | Nightly `data.json` → private repo committer |
| `quotes.json` | Random quote shown on the login screen |

### Versioned cache pattern

When changing the offline editor or its dependencies, bump `CACHE` in `sw.js`. Activation removes old caches. Authenticated workspace pages and data stay out of Cache Storage.

---

## Data model

```jsonc
{
  "notes": [{
    "id": "string", "title": "string", "content": "string",
    "type": "daily | note | idea",
    "dateIndex": "YYYY-MM-DD",          // daily notes only
    "projectId": "string | null",
    "notebookId": "string | null",
    "tags": ["string"], "pinned": false,
    "status": "inbox | reading | read | annotated | followup | archive | null",
    "createdAt": "ISO", "updatedAt": "ISO", "deletedAt": "ISO | null"
  }],
  "tasks": [{
    "id": "string", "title": "string",
    "status": "TODO | DONE | BACKLOG | DROPPED | FILED",
    "noteId": "string | null", "projectId": "string | null",
    "due": "YYYY-MM-DD | null",
    "priority": "high | medium | low",
    "recurring": { "freq": "daily|weekly|weekdays|monthly|custom", "days": [] } | null,
    "subtasks": [{ "title": "string", "done": false }],
    "description": "string",
    "createdAt": "ISO", "completedAt": "ISO | null", "deletedAt": "ISO | null"
  }],
  "projects":  [{ "id": "string", "name": "string", "createdAt": "ISO" }],
  "notebooks": [{ "id": "string", "name": "string", "system": false, "createdAt": "ISO" }],
  "pages":     [{ "id": "string", "notebookId": "string", "title": "string", "content": "string" }],
  "links":     [{ "id": "string", "title": "string", "url": "string", "tags": [], "pinned": false }],
  "templates": [{ "id": "string", "name": "string", "content": "string" }],
  "monthly":   { /* monthly plan storage */ },
  "settings": {
    "rollover": true,
    "autoCarryTasks": false,
    "dailyTemplate": "string",
    "theme": "dark"
  }
}
```

---

## API

[Remote access from Chrome and ChatGPT](docs/remote-access.md) covers the optional loopback gateway, OAuth and private access from your phone.

[Workspace actions and MCP setup](docs/workspace-actions.md) covers the shared catalog, workflow prompts, Linux pairing and permissions.

See the authentication section in [AGENT_GUIDE.md](AGENT_GUIDE.md).

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/actions` | Discover workspace actions, schemas and workflow prompts |
| `POST` | `/api/actions/:name` | Invoke a validated action with an authorized session |
| `GET`  | `/api/db` | Returns the full database as JSON |
| `POST` | `/api/db` | Merges supported collections and settings with the stored workspace |
| `GET`  | `/?capture=<text>&dest=research\|today\|ask` | Opens the chooser for `ask`. Otherwise silently appends `text` to 📥 Research Inbox (`dest=research`, default) or adds it as a task on today's daily note (`dest=today`) |
| `POST` | `/api/source-notes` | Open or save a notebook page by URL. Saves check the page ID and timestamp. Requires the same browser authorization and request header as workspace saves. |
| `POST` | `/api/capture` | Save a browser capture to Today, Reading, Research inbox or a study note. Requires the same browser authorization and request header as workspace saves. |
| `GET`  | `/?qc=<text>` | Opens quick-capture pre-filled with `text` |
| `GET`  | `/login` | Login page |
| `POST` | `/login` | Submit password |
| `GET`  | `/logout` | Clear session and redirect to login |

### Agent-friendly read endpoints

These return small, clean JSON (not the full DB) and are what a coding agent uses to read state. For targeted writes prefer the named workspace actions. Browser sync uses `POST /api/db`. Use a session when a password is configured. Writes require the header `X-Requested-With: XMLHttpRequest`.

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/query?collection=<c>&projectId=<id>&status=<s>` | Filtered records as `{total, results}` |
| `GET` | `/api/search?q=<text>&collection=<c>` | Full-text search across notes/tasks/links/… |
| `GET` | `/api/context` | Compact workspace overview for orientation |
| `GET` | `/api/activity` | Recent activity feed |

---

## 🤖 Coding-agent projects: a shared knowledge base

> **TL;DR** — Point an AI coding agent at a project and let it keep that project's
> tasks, sub-tasks, decisions, and docs **inside UltraNote** over the REST API.
> UltraNote becomes the single source of truth; you browse and edit the same data
> in the normal UI (Today, Projects, Notebooks, the `[[wiki-link]]` Map).

Working on a project with **Copilot, Claude, Cursor, or any agent**? Instead of
letting status scatter across chat history, scratch files, and the agent's
short-term memory, the agent reads and writes it all back to UltraNote. The
payoff:

- 🗂️ **For you** — a durable, queryable knowledge base around the project that
  outlives any single chat session.
- 🤖 **For the agent** — a ground-truth ledger it reconciles against reality every
  session, so it never acts on a stale plan.

### How it works

```mermaid
flowchart LR
    subgraph WS["📁 Project workspace"]
        A["🤖 Coding agent<br/>(Copilot / Claude / Cursor)"]
        G["📄 AGENT_GUIDE.md<br/>⚙️ .ultranote.json"]
        G -. reads playbook .-> A
    end

    subgraph UN["🟣 UltraNote — source of truth"]
        API["REST API"]
        DB[("data.json")]
        UI["🖥️ Web / PWA UI<br/>Today · Projects · Map"]
        API <--> DB
        UI <--> DB
    end

    A -- "read · GET /api/query, /api/search, /api/context" --> API
    API -- "live state" --> A
    A -- "write · POST /api/db (merge by id)" --> API
    YOU(["🧑 You"]) -- browse &amp; edit --> UI

    A -. "♻️ living-project loop" .- A
```

### Set it up in 3 steps

1. **Add the playbook.** Drop [`AGENT_GUIDE.md`](AGENT_GUIDE.md) into the project's
   workspace — a complete, battle-tested API contract written for agents.
2. **Add a pointer file.** Create `.ultranote.json` next to it so the agent knows
   where to write:
   ```json
   { "baseUrl": "http://localhost:3366", "projectId": "prj_xxx" }
   ```
   > Find the `projectId` with `GET /api/query?collection=projects` and match by name.
3. **Brief the agent.** Paste the prompt block from **§11 of `AGENT_GUIDE.md`** into
   the agent so it knows the rules of engagement.

### What the agent maintains for you

| | What it keeps current |
|---|---|
| ✅ **Tasks & sub-tasks** | Truthful `TODO` / `DONE` / `BACKLOG` status — only marked done with recorded validation evidence. |
| 📝 **Notes** | Decisions, gotchas, and validated procedures, each tagged so they stay findable. |
| 🔗 **Notemap** | Ordered docs chained with `[[wiki-links]]` (prev / next / index footers) so a walkthrough reads as a connected series in the **Map** view. |
| 📓 **Notebooks** | Living, multi-page docs and runbooks. |

### The living-project loop

Every session, until the project is done or parked, the agent runs:

```text
read live state → reconcile with reality → update statuses truthfully
      ↑                                                      ↓
   verify ← capture new knowledge as notes ← grow the backlog
```

👉 See [`AGENT_GUIDE.md`](AGENT_GUIDE.md) for the full contract (auth, merge rules,
batching, the WHAT/WHY/HOW-VALIDATED task convention, and a ready-to-copy script).

---

## Security

- **Do not** expose this directly on a public IP without HTTPS and a reverse proxy.
- `/api/db` merges collections by record ID and timestamp. Keep independent backups.
- **5 failed logins → 2-minute lockout** per IP. Session lifetime: 24 hours.
- Set `SESSION_SECRET` or protect the generated `.session-secret` file.
- Keep credentials in environment variables or the ignored `.env` file.

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Port 3366 already in use | Previous instance running | `lsof -i :3366` → kill PID, or change `PORT` |
| Code changes not appearing | Old service-worker cache | Bump `CACHE` in `sw.js`, restart, reload |
| Data not saving | `data.json` permission / disk full | `pm2 logs ultranote` |
| Login loop | Cookies disabled / session store corrupt | Clear `.sessions/`, restart |
| "Add to Home screen" missing on phone | Manifest not loaded / not over HTTPS | Hard reload; for full PWA install you need HTTPS |
| Share-sheet capture lands on page but inbox stays empty | Shortcut is silent HTTP, not a Browser Shortcut | Change shortcut type to **Browser Shortcut** so the URL opens in Chrome |
| Auto-sync seems stale | Tab in background, polling paused | Refocus or toggle "Auto-sync" off/on |
| Recurring task appears 30× in Pending | (Pre-v101 bug) Materialized duplicates | Pull latest — v101+ dedups automatically |

---

## Contributing

PRs and issues are welcome — see the [Status & scope](#ultranote) note above for the kinds of changes that fit.

This started as a personal project. If you want to hack on it:

1. Fork and clone
2. `npm install`
3. Run with `APP_PASSWORD=dev node server.js`
4. Edit `app.js` / `styles.css` / `index.html` — refresh browser (no build step)
5. After any front-end change, **bump `CACHE` in `sw.js`** so the service worker picks it up

### Reproducing the docs

The repo ships two helper scripts so the screenshots and hero GIF are reproducible:

```bash
cp data.json /tmp/data.json.bak           # back up your real data
node scripts/seed-demo.js                 # write a rich demo data.json
node scripts/capture-screenshots.js       # regenerate every PNG + 00-hero.gif
cp /tmp/data.json.bak data.json           # restore
```

First-time prereqs:

```bash
npm install --no-save playwright ffmpeg-static
npx playwright install chromium
```

### Regression checks

Run `npm test` for sync, MCP and provider tests. For the browser checks, install the Python
`playwright` and `reportlab` packages and run `python -m playwright install chromium` if Chromium
isn't on your PATH. Run `python tests/workspace.py` for isolated server and browser integration tests. Run `python tests/palette.py` from the repository root.
It serves the app in memory with synthetic records and blocks external requests.

### House rules

- The codebase deliberately avoids frameworks and build steps — please keep that property. PRs that introduce React, bundlers, transpilers, or design systems will be politely declined.
- Vanilla DOM is fine. Long files are fine. Keep features small and self-contained where possible.
- Describe _why_ in commit message bodies, not just _what_.

---

## License

MIT — Copyright (c) 2025–present Tharun V Puthanveettil

Free to use, modify, fork, and self-host. If you build something interesting on top, I'd love to hear about it.
