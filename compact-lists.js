// Present already bound rows in place. Selection, edits and drag handlers stay
// on the original elements. Large, delegated lists can render a slice instead.
const CompactLists = (() => {
  const phone = matchMedia('(max-width: 650px)');
  const toggle = document.getElementById('compactLists');
  const mounted = new WeakMap();
  const positions = new Map();
  let page;
  try { toggle.checked = localStorage.getItem('un.compactLists') !== 'off'; } catch {}
  function refresh() {
    document.documentElement.toggleAttribute('data-compact', toggle.checked);
    const search = document.getElementById('q');
    if (search) search.placeholder = phone.matches ? 'Search' : 'Search workspace';
    document.querySelectorAll('.compact-controls').forEach(bar => bar.refresh?.());
  }
  toggle.addEventListener('change', () => {
    try { localStorage.setItem('un.compactLists', toggle.checked ? 'on' : 'off'); } catch {}
    refresh();
  });
  phone.addEventListener('change', refresh);
  refresh();

  function enter(route) {
    if (page !== route) positions.clear();
    page = route;
  }
  function attach(host, label, options = {}) {
    if (!host) return;
    const {items = ':scope > *', groups, key = '', inside, desktop = 6, mobile = 3, data, render} = options;
    mounted.get(host)?.remove();
    const rows = data || Array.from(host.querySelectorAll(items));
    // No controls or resize work needed for lists that fit both layouts.
    if (rows.length <= Math.min(mobile, desktop)) {
      mounted.delete(host);
      positions.delete(label);
      host.classList.remove('compact-scroll');
      if (render) host.innerHTML = rows.map(render).join('');
      return;
    }
    let state = positions.get(label);
    const identity = JSON.stringify(key);
    if (!state || state.key !== identity) {
      state = {key: identity, start: 0, all: false, query: ''};
      positions.set(label, state);
    }
    const bar = document.createElement('div');
    bar.className = 'compact-controls';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', label);
    bar.innerHTML = '<span aria-live="polite"></span><button type="button" class="btn" data-prev>‹</button>' +
      '<button type="button" class="btn" data-next>›</button><button type="button" class="btn" data-all></button>';
    const [range, prev, next, all] = bar.children;
    prev.setAttribute('aria-label', 'Previous ' + label);
    next.setAttribute('aria-label', 'Next ' + label);
    let search;
    if (options.search && !data) {
      search = document.createElement('input');
      search.type = 'search';
      search.placeholder = 'Filter ' + label;
      search.setAttribute('aria-label', search.placeholder);
      search.value = state.query;
      search.oninput = () => { state.query = search.value; paint(true); };
      bar.append(search);
    }
    if (inside) host.insertBefore(bar, rows[0] || null);
    else host.before(bar);
    mounted.set(host, bar);
    const size = () => phone.matches ? mobile : desktop;
    const sections = groups ? Array.from(host.querySelectorAll(groups)) : [];
    function paint(resetScroll = false) {
      const step = size();
      const active = toggle.checked && rows.length > step;
      const expanded = active && state.all;
      const query = expanded && search ? state.query.toLowerCase().trim() : '';
      state.start = Math.max(0, Math.floor(Math.min(state.start, rows.length - 1) / step) * step);
      const start = active && !expanded ? state.start : 0;
      const end = active && !expanded ? Math.min(start + step, rows.length) : rows.length;
      let count = 0;
      if (render) {
        host.innerHTML = rows.slice(start, end).map(render).join('');
      } else {
        rows.forEach((row, i) => {
          const away = i < start || i >= end || !!(query && !row.textContent.toLowerCase().includes(query));
          row.toggleAttribute('data-compact-away', away);
          if (!away) count++;
        });
        sections.forEach(section => {
          const empty = !section.querySelector(':scope > :not([data-compact-away]):not(h3)');
          section.toggleAttribute('data-compact-away', empty);
          if (section.previousElementSibling?.matches('h3')) {
            section.previousElementSibling.toggleAttribute('data-compact-away', empty);
          }
        });
      }
      bar.hidden = !active;
      host.classList.toggle('compact-scroll', expanded);
      if (resetScroll || !expanded) host.scrollTop = 0;
      range.textContent = (query ? count + ' of ' : expanded ? '' : (start+1) + '–' + end + ' of ') + rows.length;
      prev.disabled = start === 0;
      next.disabled = end >= rows.length;
      prev.hidden = next.hidden = expanded;
      all.textContent = expanded ? 'Compact' : 'View all';
      all.setAttribute('aria-expanded', String(expanded));
      if (search) search.hidden = !expanded;
    }
    bar.refresh = () => paint();
    bar.reveal = row => {
      if (render) return;
      const index = rows.findIndex(item => item.contains(row));
      if (index === -1) return;
      if (search) search.value = state.query = '';
      state.start = index;
      paint();
      if (state.all && host.classList.contains('compact-scroll')) {
        const bounds = host.getBoundingClientRect(), target = row.getBoundingClientRect();
        if (target.bottom > bounds.bottom || target.top < bounds.top + bar.offsetHeight) {
          host.scrollTop += target.top - bounds.top - (inside ? bar.offsetHeight : 0);
        }
      }
    };
    bar.onclick = event => {
      event.stopPropagation();
      const button = event.target.closest('button');
      if (!button) return;
      if (button === all) {
        state.all = !state.all;
        if (search) search.value = state.query = '';
      } else state.start += button === next ? size() : -size();
      paint(true);
      if (button.disabled) (button === next ? prev : next).focus({preventScroll:true});
    };
    paint();
  }
  function reveal(row) {
    for (let host = row; host; host = host.parentElement) {
      mounted.get(host)?.reveal(row);
    }
  }
  // Keep the selection count visible even while secondary actions are folded.
  function actions(host, label) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn compact-tools';
    button.setAttribute('aria-expanded', 'false');
    button.textContent = label;
    button.onclick = event => {
      event.stopPropagation();
      button.setAttribute('aria-expanded', String(button.getAttribute('aria-expanded') !== 'true'));
    };
    host.querySelector('strong').after(button);
  }
  return {attach, enter, reveal, actions};
})();
