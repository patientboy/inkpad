// File browser: a lazily loaded tree of folders and markdown files, plus a name filter.

const sep = (p) => (p.includes('/') && !p.includes('\\') ? '/' : '\\');
const baseName = (p) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p;
const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const isInside = (file, dir) => !!file && !!dir && file.toLowerCase().startsWith(dir.toLowerCase().replace(/[\\/]+$/, '') + sep(dir));

const ICONS = {
  chevron: '<svg viewBox="0 0 16 16"><path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  folder: '<svg viewBox="0 0 16 16"><path d="M1.75 4.25c0-.83.67-1.5 1.5-1.5h2.6l1.5 1.5h5.4c.83 0 1.5.67 1.5 1.5v5.95c0 .83-.67 1.5-1.5 1.5H3.25c-.83 0-1.5-.67-1.5-1.5z" fill="currentColor"/></svg>',
  file: '<svg viewBox="0 0 16 16"><path d="M4 1.75h5.2L12.75 5.3v8.2c0 .41-.34.75-.75.75H4a.75.75 0 0 1-.75-.75V2.5c0-.41.34-.75.75-.75z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M9 1.9V5.5h3.6" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M5.5 8.5h5M5.5 10.75h3.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>',
};

export function createFileBrowser({ tree, nameEl, filterInput, invoke, onOpen, getCurrentPath, onRootChange }) {
  let root = null;
  const expanded = new Set();
  const cache = new Map(); // dir path -> entries
  let filterText = '';
  let filterSeq = 0;

  async function load(dir, force = false) {
    if (!force && cache.has(dir)) return cache.get(dir);
    try {
      const entries = await invoke('list_dir', { path: dir });
      cache.set(dir, entries);
      return entries;
    } catch {
      cache.set(dir, []);
      return [];
    }
  }

  function row({ name, path, is_dir }, depth, extra = '') {
    const b = document.createElement('button');
    b.className = 'tree-row' + (is_dir ? ' dir' : ' file');
    b.style.setProperty('--depth', depth);
    b.dataset.path = path;
    b.title = path;
    if (is_dir) {
      b.dataset.dir = '1';
      b.classList.toggle('open', expanded.has(path));
      b.innerHTML = `<span class="chev">${ICONS.chevron}</span><span class="ico folder">${ICONS.folder}</span>`;
    } else {
      b.innerHTML = `<span class="chev"></span><span class="ico">${ICONS.file}</span>`;
      if (same(path, getCurrentPath())) b.classList.add('active');
    }
    const label = document.createElement('span');
    label.className = 'name';
    label.textContent = is_dir ? name : name.replace(/\.(md|markdown|mdown|mkd)$/i, '');
    b.appendChild(label);
    if (extra) {
      const small = document.createElement('small');
      small.textContent = extra;
      b.appendChild(small);
    }
    return b;
  }

  function appendDir(dir, depth, frag) {
    const entries = cache.get(dir) || [];
    for (const e of entries) {
      frag.appendChild(row(e, depth));
      if (e.is_dir && expanded.has(e.path)) {
        if (cache.has(e.path)) {
          const kids = cache.get(e.path);
          if (!kids.length) {
            const empty = document.createElement('div');
            empty.className = 'tree-empty';
            empty.style.setProperty('--depth', depth + 1);
            empty.textContent = 'No markdown files';
            frag.appendChild(empty);
          }
          appendDir(e.path, depth + 1, frag);
        }
      }
    }
  }

  function render() {
    nameEl.textContent = root ? baseName(root) : 'No folder open';
    nameEl.title = root || '';
    if (!root) {
      tree.innerHTML = `<div class="files-empty"><p>Open a folder to browse your notes.</p>
        <button class="accent-btn" data-files-cmd="openFolder">Open folder</button></div>`;
      return;
    }
    if (filterText) return renderFiltered();
    const frag = document.createDocumentFragment();
    appendDir(root, 0, frag);
    if (!(cache.get(root) || []).length) {
      const empty = document.createElement('div');
      empty.className = 'files-empty';
      empty.innerHTML = '<p>No markdown files here yet.</p>';
      frag.appendChild(empty);
    }
    tree.replaceChildren(frag);
  }

  async function renderFiltered() {
    const seq = ++filterSeq;
    const results = await invoke('find_files', { root, query: filterText });
    if (seq !== filterSeq) return;
    const frag = document.createDocumentFragment();
    for (const r of results) {
      const rel = r.path.slice(root.length).replace(/^[\\/]+/, '');
      const folder = rel.includes(sep(rel)) ? rel.slice(0, rel.lastIndexOf(sep(rel))) : '';
      frag.appendChild(row(r, 0, folder));
    }
    if (!results.length) {
      const empty = document.createElement('div');
      empty.className = 'files-empty';
      empty.innerHTML = '<p>No matching files.</p>';
      frag.appendChild(empty);
    }
    tree.replaceChildren(frag);
  }

  async function setRoot(dir) {
    root = dir;
    expanded.clear();
    cache.clear();
    filterText = '';
    filterInput.value = '';
    if (dir) await load(dir);
    onRootChange?.(dir);
    render();
    if (dir) await reveal(getCurrentPath());
  }

  /** Expand the folders leading to `file` and scroll it into view. */
  async function reveal(file) {
    if (!root || !isInside(file, root)) return render();
    let dir = file.slice(0, file.search(/[\\/][^\\/]*$/));
    const chain = [];
    while (dir && dir.length > root.replace(/[\\/]+$/, '').length) {
      chain.unshift(dir);
      dir = dir.slice(0, dir.search(/[\\/][^\\/]*$/));
    }
    for (const d of chain) {
      expanded.add(d);
      await load(d);
    }
    render();
    tree.querySelector('.tree-row.active')?.scrollIntoView({ block: 'nearest' });
  }

  async function refresh() {
    if (!root) return;
    const dirs = [root, ...expanded];
    await Promise.all(dirs.map((d) => load(d, true)));
    render();
  }

  tree.addEventListener('click', async (e) => {
    const r = e.target.closest('.tree-row');
    if (!r) return;
    const path = r.dataset.path;
    if (r.dataset.dir) {
      if (expanded.has(path)) expanded.delete(path);
      else {
        expanded.add(path);
        await load(path);
      }
      render();
    } else {
      onOpen(path);
    }
  });

  // Arrow-key navigation between rows.
  tree.addEventListener('keydown', (e) => {
    const rows = [...tree.querySelectorAll('.tree-row')];
    const i = rows.indexOf(document.activeElement);
    if (i < 0) return;
    const cur = rows[i];
    if (e.key === 'ArrowDown') { rows[i + 1]?.focus(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { rows[i - 1]?.focus(); e.preventDefault(); }
    else if (e.key === 'ArrowRight' && cur.dataset.dir && !expanded.has(cur.dataset.path)) { cur.click(); e.preventDefault(); }
    else if (e.key === 'ArrowLeft' && cur.dataset.dir && expanded.has(cur.dataset.path)) { cur.click(); e.preventDefault(); }
    else return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      requestAnimationFrame(() => tree.querySelector(`.tree-row[data-path="${CSS.escape(cur.dataset.path)}"]`)?.focus());
    }
  });

  let filterTimer;
  filterInput.addEventListener('input', () => {
    clearTimeout(filterTimer);
    filterTimer = setTimeout(() => {
      filterText = filterInput.value.trim();
      render();
    }, 120);
  });
  filterInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { filterInput.value = ''; filterText = ''; render(); filterInput.blur(); }
    if (e.key === 'Enter') tree.querySelector('.tree-row.file')?.click();
    if (e.key === 'ArrowDown') { tree.querySelector('.tree-row')?.focus(); e.preventDefault(); }
  });

  return {
    get root() { return root; },
    setRoot,
    refresh,
    reveal,
    collapseAll() { expanded.clear(); render(); },
    /** Called after the open document changes. */
    async sync(path) {
      if (!path) return render();
      if (!root) return setRoot(path.slice(0, path.search(/[\\/][^\\/]*$/)));
      const dir = path.slice(0, path.search(/[\\/][^\\/]*$/));
      if (isInside(path, root)) await load(dir, true);
      await reveal(path);
    },
    render,
  };
}
