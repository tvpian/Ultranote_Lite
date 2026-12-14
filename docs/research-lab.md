# Research Lab

Open **Research Lab** in the sidebar or from the **Research** dashboard. On a phone, open the top-left menu first. Use the tabs to move between records. **Connections** shows work linked in either direction. Each stage change is dated. Archiving a record preserves it and leaves the source in Library or Reading intact.

## Update an existing Linux installation

Keep the current service, port, data directory and local model. [Back up the existing installation](linux-ai.md#1-back-up-and-switch-branches) before updating. If you already use the development branch and have no uncommitted source changes, run these commands in the existing repository.

```bash
git switch codex/workspace-search-sync
git pull --ff-only origin codex/workspace-search-sync
npm test
command -v pdftotext
```

This release adds no npm dependencies. If the executable is missing, install Poppler on the host running Node. For Debian or Ubuntu run `sudo apt-get install poppler-utils`. On Fedora use `sudo dnf install poppler-utils`. Make sure the service can find the executable on its PATH.

Use the [local model already configured for Daily research briefing](../README.md#daily-research-briefing). Check it with `npm run ai:check -- studio`, `npm run ai:check -- llama` or `npm run ai:check -- ollama`. Check that the configured ID matches a loaded instruction model. Restart UltraNote through its existing process manager and refresh the browser.

## Work through a research question

1. In **Research Radar**, save useful discoveries to **Reading**. In **Research Lab → Literature → Import sources**, select saved links or Library papers. You can also select papers in **Library** and choose **Compare papers**. Importing an active source again selects the existing row. Use **New paper** for a manual entry.
2. Open a paper title. For a Library PDF, choose the attachment and **Load full text**. Search for pages, select a passage and use **Quote selection**. **Analyze this page** and **Analyze all pages** draft findings and supporting quotations. Stop a long run to keep the suggestions already in the form. Review the wording against the page, edit, set the stage and save. Only mark the paper Verified after checking the claims.
3. Select two or more papers. On a phone, swipe inside the comparison table to see other columns. Use **Export Markdown** for a portable table. **Check gaps** flags missing fields or differences in the notes. **Compare with AI** accepts two to six papers with methods, findings or evidence. Check the numbered sources and revise the proposed gap before saving. A missing result in this sample does not establish a field-wide gap.
4. In **Gaps**, document support and counterexamples. Choose **Create question** and write a testable hypothesis, prediction and falsifier. **Create experiment** carries the hypothesis, prediction and links forward. Enter the protocol, controls, data split, environment, seed and success threshold. Save each run under **Log a run** and record the interpretation separately.
5. Choose **Create publication** to carry forward the results and decision. Track the venue, authors, claims, checklist, deadline, reviews and submission stage. **Create draft note** makes an editable manuscript from the current record and linked work. **Open draft note** returns to it. Later changes to the record leave the manuscript intact. Submissions are tracked manually.
6. In **Coach**, set a goal and choose **Plan manually** or **Plan with AI**. The weekly check-in counts research records updated and research-tagged tasks completed in the past seven days, open records due within seven days or late, records idle for seven days and unread links. Inspect **Focus records**. Review the plan, save it, then use **Add to Today** to schedule the first action. Mark a review Reviewed when finished.

## Evidence and privacy

The server stores saved records and logs in `data.json` under `researchLab`. Include the attachments directory in your backups. If another device saves a newer revision, copy your edits and reopen the record before applying them. Unsaved drafts are temporary. The Lab requires a connection to your UltraNote server. Manual entry, comparison, logging and planning work with the model turned off.

PDF extraction uses selectable text, with a 30-second limit and 8 MiB text output limit. Scans need OCR first. Page references count PDF pages from one. A saved web link provides its description and saved summary, which may itself be AI generated. Import the actual PDF in Library for full-text evidence. No extra website fetch is made by the Lab.

AI actions use the loopback model only. PDF analysis sends text in page chunks and accepts a quotation only when its whitespace-normalized wording appears in the chunk. Quotes can be accurate while the interpretation is wrong. Comparison uses shortened matrix fields. Coaching uses your goal, counts and excerpts of up to nine focus records, prioritizing deadlines and stalled work. Both validate source numbers. Verify suggestions before relying on them.

## Examples

[Desktop comparison](screenshots/lab-matrix.png) · [Phone coach](screenshots/lab-coach.png)

These examples use sample data and simulated model responses. The browser regression test in `tests/workspace.py` uses Python Playwright, Chromium, ReportLab and Poppler in an isolated workspace.
