// ============================================================
//  UltraNote Lite — Command palette + shortcuts help (Phase 9)
//  Self-contained. Reads window.db (set by app.js) and simulates
//  nav clicks. Never mutates state. Remove this <script> tag to
//  disable entirely.
//
//  Shortcuts:
//    Ctrl/Cmd + K   → open command palette
//    ?              → open keyboard shortcut cheat-sheet
//    Esc            → close either overlay
// ============================================================
(function () {
  'use strict';

  // ---------- helpers ----------
  const isTypingTarget = (el) => {
    if (!el) return false;
    if (el.isContentEditable) return true;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  };

  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

  // Simple fuzzy: every char of `needle` appears in `hay` in order.
  // Scores by tightness (smaller span = better) and prefix bonus.
  function fuzzyScore(hay, needle) {
    if (!needle) return 0;

    let hi = 0, ni = 0, first = -1, last = -1;
    while (hi < hay.length && ni < needle.length) {
      if (hay[hi] === needle[ni]) {
        if (first === -1) first = hi;
        last = hi;
        ni++;
      }
      hi++;
    }
    if (ni < needle.length) return -1;
    const span = last - first + 1;
    const prefixBonus = (hay.indexOf(needle) === 0) ? 50 : 0;
    const exactBonus = hay.includes(needle) ? 25 : 0;
    return 1000 - span + prefixBonus + exactBonus - first;
  }

  // ---------- 1. Command Palette ----------
  let paletteEl = null;
  let paletteInput = null;
  let paletteList = null;
  let paletteItems = [];
  let paletteActive = 0;

  let scope = 'All';
  const scopes = ['All', 'Note', 'Task', 'Project', 'Notebook', 'Command'];
  document.getElementById('paletteTrigger')?.addEventListener('click', openPalette);

  function buildPalette() {
    if (paletteEl) return;
    paletteEl = document.createElement('dialog');
    paletteEl.className = 'cmdk-overlay';
    paletteEl.setAttribute('role', 'dialog');
    paletteEl.setAttribute('aria-modal', 'true');
    paletteEl.setAttribute('aria-label', 'Command palette');
    paletteEl.innerHTML = `
      <div class="cmdk-panel" role="document">
        <div class="cmdk-search">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>
          <input type="text" class="cmdk-input" role="combobox" aria-controls="paletteResults" aria-expanded="true" aria-autocomplete="list" autofocus placeholder="Search titles and commands…" aria-label="Search" autocomplete="off" spellcheck="false">
          <button class="cmdk-close" aria-label="Close palette">×</button>
        </div>
        <div class="cmdk-filters" role="group" aria-label="Filter results">
          ${scopes.map(type => `<button data-scope="${type}">${type === 'All' ? type : type + 's'}</button>`).join('')}
        </div>
        <ul class="cmdk-list" id="paletteResults" role="listbox" aria-label="Results"></ul>
        <div class="cmdk-footer">
          <span><kbd>\u2191</kbd><kbd>\u2193</kbd> navigate</span>
          <span><kbd>\u21b5</kbd> select</span>
          <span><kbd>esc</kbd> close</span>
        </div>
      </div>
    `;
    document.body.appendChild(paletteEl);
    paletteInput = paletteEl.querySelector('.cmdk-input');
    paletteList = paletteEl.querySelector('.cmdk-list');

    paletteEl.querySelector('.cmdk-close').onclick = closePalette;
    paletteEl.querySelectorAll('[data-scope]').forEach(button => {
      button.onclick = () => {
        scope = button.dataset.scope;
        refreshPalette();
        paletteInput.focus();
      };
    });
    paletteEl.oncancel = closePalette;
    // Click outside panel closes.
    paletteEl.addEventListener('click', (e) => {
      if (e.target === paletteEl) closePalette();
    });
    paletteInput.addEventListener('input', refreshPalette);
    paletteInput.addEventListener('keydown', onPaletteKey);
  }

  function gatherItems() {
    const items = [];
    // Static pages from nav.
    document.querySelectorAll('#nav [data-route]').forEach((btn) => {
      const route = btn.dataset.route;
      const label = Array.from(btn.childNodes).filter(n => n.nodeType === 3)
        .map(n => n.textContent).join('').trim();
      items.push({ type: 'Page', label: label || route, hint: 'Navigate',
        action: () => btn.click() });
    });

    // Global actions.
    items.push({ type: 'Action', label: 'New note', hint: 'Open draft',
      action: () => {
        // Use the draft form so an empty/abandoned note is never persisted.
        // openDraftNote opens an in-memory editor; the row only gets saved
        // when the user actually types and confirms.
        if (typeof window.openDraftNote === 'function') {
          window.openDraftNote({});
        } else if (typeof window.createNote === 'function') {
          const n = window.createNote({ title: 'Untitled', content: '', type: 'note' });
          if (typeof window.openNote === 'function') window.openNote(n.id);
        }
      } });
    items.push({ type: 'Action', label: 'Toggle focus mode', hint: 'Alt+F',
      action: () => {
        const exit = document.getElementById('focusExitBtn');
        if (exit) { exit.click(); return; }
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', altKey: true }));
      } });
    items.push({ type: 'Action', label: 'Keyboard shortcuts', hint: '?',
      action: () => openHelp() });

    // Research module actions (registered by research-mode.js on window).
    if (typeof window.researchCapture === 'function') {
      items.push({ type: 'Research', label: 'Capture to inbox', hint: 'Alt+I',
        action: () => window.researchCapture() });
    }
    if (typeof window.researchNewPaper === 'function') {
      items.push({ type: 'Research', label: 'New paper note', hint: 'Alt+P',
        action: () => window.researchNewPaper() });
    }
    if (typeof window.researchNewTopicMap === 'function') {
      items.push({ type: 'Research', label: 'New / open topic map', hint: 'Alt+M',
        action: () => window.researchNewTopicMap() });
    }
    if (typeof window.researchNewSynthesis === 'function') {
      items.push({ type: 'Research', label: 'New monthly synthesis', hint: 'Research',
        action: () => window.researchNewSynthesis() });
    }
    items.push({ type: 'Research', label: 'Open 🔬 Research', hint: 'Dashboard',
      action: () => simulateRoute('research') });

    const db = window.db;
    if (db && typeof db === 'object') {
      (db.notes || []).filter(n => !n.deletedAt).forEach((n) => {
        items.push({
          type: 'Note',
          label: n.title || '(untitled)',
          hint: n.type === 'daily' ? 'Daily note' : (n.type === 'idea' ? 'Idea' : 'Note'),
          action: () => {
            const open = window.openNote;
            if (typeof open === 'function') open(n.id);
            else simulateRoute('vault');
          },
        });
      });
      (db.projects || []).filter(p => !p.deletedAt).forEach((p) => {
        items.push({
          type: 'Project',
          label: p.name || '(unnamed project)',
          hint: 'Open project',
          action: () => window.openProjectContext(p.id),
        });
      });
      (db.notebooks || []).filter(nb => !nb.deletedAt && !nb.system && nb.title && nb.name !== 'People').forEach((nb) => {
        items.push({
          type: 'Notebook',
          label: nb.title || '(unnamed)',
          hint: 'Open notebook',
          action: () => window.openNotebookContext(nb.id),
        });
      });
      const recurring = window._allRecurringTitles?.();
      (db.tasks || [])
        .filter((t) => t.status !== 'DONE' && t.status !== 'FILED' && t.status !== 'DROPPED' && !t.deletedAt && !(typeof window.isUndivergedRecurringTask === 'function' && window.isUndivergedRecurringTask(t, recurring)))
        .forEach((t) => {
          items.push({
            type: 'Task',
            label: t.title || '(untitled task)',
            hint: t.due ? ('Due ' + t.due) : (t.priority === 'high' ? 'High priority' : 'Task'),
            action: () => window.openTaskModal(t.id),
          });
        });
    }
    for (const item of items) {
      item.key = String(item.label).toLowerCase();
      item.scope = ['Action', 'Research', 'Page'].includes(item.type) ? 'Command' : item.type;
    }
    return items;
  }

  function simulateRoute(routeId) {
    const btn = document.querySelector(`#nav [data-route="${routeId}"]`);
    if (btn) btn.click();
  }

  // Cached item list — invalidated when the palette is opened (so each open
  // sees fresh data) but reused across keystrokes within a single open session.
  let _itemsCache = null;
  function gatherItemsCached(){
    if (_itemsCache) return _itemsCache;
    _itemsCache = gatherItems();
    return _itemsCache;
  }

  function refreshPalette() {
    const q = paletteInput.value.trim().toLowerCase();
    paletteEl.querySelectorAll('[data-scope]').forEach(button =>
      button.setAttribute('aria-pressed', String(button.dataset.scope === scope)));
    // Keep only the best 40 matches, preserving source order on ties.
    paletteItems = [];
    const scores = [];
    for (const item of gatherItemsCached()) {
      if (scope !== 'All' && item.scope !== scope) continue;
      if (!q) {
        paletteItems.push(item);
        if (paletteItems.length === 40) break;
        continue;
      }
      const score = fuzzyScore(item.key, q);
      if (score <= 0 || (scores.length === 40 && score <= scores[39])) continue;
      let i = scores.length;
      while (i && scores[i - 1] < score) i--;
      scores.splice(i, 0, score);
      paletteItems.splice(i, 0, item);
      if (scores.length > 40) {
        scores.pop();
        paletteItems.pop();
      }
    }
    paletteActive = 0;
    renderPaletteList(q);
  }

  function renderPaletteList(q) {
    paletteList.scrollTop = 0;
    if (paletteItems.length === 0) {
      paletteInput.removeAttribute('aria-activedescendant');
      paletteList.innerHTML = `<li class="cmdk-empty">${q ? `No matches for “${esc(q)}”` : `No ${scope.toLowerCase()}s available`}</li>`;
      return;
    }
    paletteInput.setAttribute('aria-activedescendant', 'palette-0');
    paletteList.innerHTML = paletteItems.map((it, i) => `
      <li class="cmdk-item${i === paletteActive ? ' is-active' : ''}" id="palette-${i}" role="option" data-i="${i}" aria-selected="${i === paletteActive}">
        <span class="cmdk-type cmdk-type-${esc(it.type.toLowerCase())}">${esc(it.type)}</span>
        <span class="cmdk-label">${esc(it.type==='Task'?LinkLabels.plain(it.label):it.label)}</span>
        <span class="cmdk-hint-text">${esc(it.hint || '')}</span>
      </li>
    `).join('');
    paletteList.querySelectorAll('.cmdk-item').forEach((li) => {
      li.addEventListener('mousemove', () => setActive(Number(li.dataset.i)));
      li.addEventListener('click', () => executeActive(Number(li.dataset.i)));
    });
  }

  function setActive(i) {
    if (!paletteItems.length || i === paletteActive) return;
    paletteActive = Math.max(0, Math.min(paletteItems.length - 1, i));
    paletteInput.setAttribute('aria-activedescendant', 'palette-' + paletteActive);
    const lis = paletteList.querySelectorAll('.cmdk-item');
    lis.forEach((li, idx) => {
      const on = idx === paletteActive;
      li.classList.toggle('is-active', on);
      li.setAttribute('aria-selected', on ? 'true' : 'false');
      if (on) li.scrollIntoView({ block: 'nearest' });
    });
  }

  function executeActive(index = paletteActive) {
    const it = paletteItems[index];
    if (!it) return;
    closePalette();
    try { it.action(); } catch (e) { console.warn('[palette] action failed', e); }
  }

  function onPaletteKey(e) {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(paletteActive + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(paletteActive - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); executeActive(); }
    else if (e.key === 'Escape') { e.preventDefault(); closePalette(); }
  }

  function openPalette() {
    buildPalette();
    scope = 'All';
    paletteEl.showModal();
    paletteEl.classList.add('is-open');
    paletteInput.value = '';
    refreshPalette();
    paletteInput.focus();
  }

  function closePalette() {
    paletteEl.classList.remove('is-open');
    paletteEl.close();
    _itemsCache = null;
    paletteItems = [];
    paletteList.replaceChildren();
  }

  // ---------- 2. Shortcut Cheat Sheet ----------
  let helpEl = null;

  function buildHelp() {
    if (helpEl) return;
    helpEl = document.createElement('div');
    helpEl.className = 'shk-overlay';
    helpEl.setAttribute('role', 'dialog');
    helpEl.setAttribute('aria-modal', 'true');
    helpEl.setAttribute('aria-label', 'Keyboard shortcuts');
    const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
    const mod = isMac ? '\u2318' : 'Ctrl';
    helpEl.innerHTML = `
      <div class="shk-panel">
        <div class="shk-head">
          <h3>Keyboard Shortcuts</h3>
          <button class="shk-close" aria-label="Close">\u2715</button>
        </div>
        <div class="shk-grid">
          <div class="shk-row"><kbd>${mod}</kbd><kbd>K</kbd><span>Command palette — jump anywhere</span></div>
          <div class="shk-row"><kbd>${mod}</kbd><kbd>S</kbd><span>Save current note</span></div>
          <div class="shk-row"><kbd>Alt</kbd><kbd>N</kbd><span>Quick add note</span></div>
          <div class="shk-row"><kbd>Alt</kbd><kbd>T</kbd><span>Quick add task (to today)</span></div>
          <div class="shk-row"><kbd>Alt</kbd><kbd>I</kbd><span>Capture to 🔬 Research inbox (from anywhere)</span></div>
          <div class="shk-row"><kbd>Alt</kbd><kbd>P</kbd><span>New paper note (Research)</span></div>
          <div class="shk-row"><kbd>Alt</kbd><kbd>M</kbd><span>New / open topic map (Research)</span></div>
          <div class="shk-row"><kbd>/</kbd><span>Focus search box (outside editor) · Slash commands (inside editor)</span></div>
          <div class="shk-row"><kbd>[</kbd><kbd>[</kbd><span>Wiki-link autocomplete (inside an editor)</span></div>
          <div class="shk-row"><kbd>Tab</kbd><span>Indent line / list item</span></div>
          <div class="shk-row"><kbd>Enter</kbd><span>Continue list / checkbox (empty item breaks out)</span></div>
          <div class="shk-row"><kbd>Alt</kbd><kbd>↑</kbd>/<kbd>↓</kbd><span>Move line up / down</span></div>
          <div class="shk-row"><kbd>${mod}</kbd><kbd>D</kbd><span>Duplicate line</span></div>
          <div class="shk-row"><kbd>Alt</kbd><kbd>F</kbd><span>Focus mode (distraction-free editor)</span></div>
          <div class="shk-row"><kbd>?</kbd><span>Show this help</span></div>
          <div class="shk-row"><kbd>Esc</kbd><span>Close overlays / dialogs</span></div>
          <div class="shk-row"><kbd>\u2191</kbd><kbd>\u2193</kbd><span>Navigate palette results</span></div>
          <div class="shk-row"><kbd>\u21b5</kbd><span>Open selected item</span></div>
        </div>
        <div class="shk-foot">Click outside or press <kbd>Esc</kbd> to close.</div>
      </div>
    `;
    document.body.appendChild(helpEl);
    helpEl.addEventListener('click', (e) => {
      if (e.target === helpEl) closeHelp();
    });
    helpEl.querySelector('.shk-close').addEventListener('click', closeHelp);
  }

  function openHelp() {
    buildHelp();
    helpEl.classList.add('is-open');
  }
  function closeHelp() {
    if (helpEl) helpEl.classList.remove('is-open');
  }

  // ---------- 3. Global key handler ----------
  document.addEventListener('keydown', (e) => {
    // Ctrl/Cmd + K — command palette. Explicitly exclude Shift so
    // Ctrl+Shift+K (app.js quick-task) doesn't also open the palette.
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey &&
        (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      if (paletteEl && paletteEl.classList.contains('is-open')) closePalette();
      else openPalette();
      return;
    }
    // Esc — close whichever overlay is open.
    if (e.key === 'Escape') {
      if (paletteEl && paletteEl.classList.contains('is-open')) closePalette();
      if (helpEl && helpEl.classList.contains('is-open')) closeHelp();
      return;
    }
    // ? — help, but only when not typing.
    if (e.key === '?' && !isTypingTarget(e.target)) {
      e.preventDefault();
      openHelp();
    }
  });

  // ---------- 4. Clear the loading skeleton once #content has real children ----------
  // app.js writes content.innerHTML on its first render(); that replaces our
  // skeleton placeholders. We also flip aria-busy off for screen readers.
  const content = document.getElementById('content');
  if (content) {
    const clearBusy = () => {
      if (content.querySelector('.skeleton-stack')) return; // still loading
      content.setAttribute('aria-busy', 'false');
      obs.disconnect();
    };
    const obs = new MutationObserver(clearBusy);
    obs.observe(content, { childList: true });
    clearBusy(); // in case render already happened
  }
})();
