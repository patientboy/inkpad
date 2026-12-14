import { createIcons, FilePlus, FolderOpen, Save, FileOutput, Heading, Bold, Italic, Strikethrough, Code, Link, Image,
  List, ListOrdered, ListChecks, TextQuote, SquareCode, Table, Minus, PencilLine, Columns2, BookOpen, PanelLeft,
  SunMoon, Sun, Moon, FileDown, Type, Check, RefreshCw, ChevronsDownUp, Search, ArrowUp, ChevronDown } from 'lucide';
import { createFileBrowser } from './files.js';
import { showMenu } from './menu.js';
import '@fontsource-variable/literata';
import '@fontsource-variable/literata/wght-italic.css';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource-variable/jetbrains-mono/wght-italic.css';
import { createEditor, commands } from './editor.js';
import { render, resolvePath, sepOf } from './markdown.js';
import { welcome } from './welcome.js';
import markdownCss from './markdown.css?raw';
import './markdown.css';

const isTauri = '__TAURI_INTERNALS__' in window;
const platform = /Mac/i.test(navigator.platform || navigator.userAgent) ? 'mac' : /Linux/i.test(navigator.userAgent) ? 'linux' : 'windows';
document.documentElement.classList.add(platform);
const MOD = platform === 'mac' ? '⌘' : 'Ctrl';
const tauri = isTauri ? {
  core: await import('@tauri-apps/api/core'),
  window: await import('@tauri-apps/api/window'),
  webview: await import('@tauri-apps/api/webview'),
  dialog: await import('@tauri-apps/plugin-dialog'),
  opener: await import('@tauri-apps/plugin-opener'),
} : null;

const $ = (s) => document.querySelector(s);
const app = $('#app');
const previewPane = $('.preview-pane');
const preview = $('#preview');
const outlineList = $('#outline-list');

const prefs = Object.assign(
  { view: 'split', theme: 'system', font: 'sans', outline: true, sideTab: 'files', folder: null, zoom: 1, split: 50 },
  JSON.parse(localStorage.getItem('inkpad.prefs') || '{}'),
);
const savePrefs = () => localStorage.setItem('inkpad.prefs', JSON.stringify(prefs));

const doc = { path: null, saved: '' };
let headings = [];

/* ---------------- Icons ---------------- */
const iconSet = { FilePlus, FolderOpen, Save, FileOutput, Heading, Bold, Italic, Strikethrough, Code, Link, Image, List,
  ListOrdered, ListChecks, TextQuote, SquareCode, Table, Minus, PencilLine, Columns2, BookOpen, PanelLeft, SunMoon, Sun,
  Moon, FileDown, Type, Check, RefreshCw, ChevronsDownUp, Search, ArrowUp, ChevronDown };
const drawIcons = () => createIcons({ icons: iconSet, attrs: { 'stroke-width': 1.75 } });

/* ---------------- Editor ---------------- */
let renderQueued = false;
const view = createEditor($('#editor'), {
  onChange: () => { scheduleRender(); updateDirty(); },
  onCursor: (state) => updateCursor(state),
  onScroll: () => { if (scrollDriver === 'editor') syncPreviewToEditor(); },
});

function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    renderPreview();
  });
}

const dirOf = (p) => (p ? p.replace(/[\\/][^\\/]*$/, '') : null);
const nameOf = (p) => (p ? p.split(/[\\/]/).pop() : 'Untitled');

function renderPreview() {
  const text = view.state.doc.toString();
  const out = render(text, {
    baseDir: dirOf(doc.path),
    toFileUrl: (p) => (isTauri ? tauri.core.convertFileSrc(p) : p),
  });
  preview.innerHTML = out.html;
  if (!text.trim()) preview.innerHTML = '<div class="empty-preview">Nothing to preview yet.</div>';
  headings = out.headings;
  renderOutline();
  updateCounts(text);
  if (scrollDriver !== 'preview') syncPreviewToEditor();
}

/* ---------------- Sidebar & file browser ---------------- */
const files = createFileBrowser({
  tree: $('#file-tree'),
  nameEl: $('#folder-name'),
  filterInput: $('#file-filter'),
  invoke: (cmd, args) => (isTauri ? tauri.core.invoke(cmd, args) : mockInvoke(cmd, args)),
  onOpen: (path) => openFile(path),
  getCurrentPath: () => doc.path,
  onRootChange: (dir) => { prefs.folder = dir; savePrefs(); },
  showMenu,
  onDelete: (path) => deleteFile(path),
  onReveal: (path) => (isTauri ? tauri.opener.revealItemInDir(path).catch(showError) : null),
  onNewNote: () => newNote(),
  onPickFolder: () => openFolder(),
  labels: {
    reveal: { windows: 'Show in File Explorer', mac: 'Show in Finder', linux: 'Show in file manager' }[platform],
    deleteKey: platform === 'mac' ? '⌘⌫' : 'Del',
  },
});

const TRASH = platform === 'windows' ? 'Recycle Bin' : 'Trash';
async function deleteFile(path) {
  const name = path.split(/[\\/]/).pop();
  const choice = await showDialog('Delete file?', `“${name}” will be moved to the ${TRASH}. You can restore it from there.`, [
    { label: 'Delete', value: 'delete', primary: true, danger: true },
    { label: 'Cancel', value: 'cancel' },
  ]);
  if (choice !== 'delete') return false;
  try {
    await (isTauri ? tauri.core.invoke('trash_file', { path }) : mockInvoke('trash_file', { path }));
  } catch (e) {
    showError(e);
    return false;
  }
  // The open document was deleted: close it.
  if (doc.path && doc.path.toLowerCase() === path.toLowerCase()) loadDocument('', null);
  return true;
}

function setSideTab(tab) {
  prefs.sideTab = tab;
  document.querySelectorAll('.side-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('.side-panel').forEach((p) => p.classList.toggle('active', p.dataset.panel === tab));
  savePrefs();
}
document.querySelector('.side-tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tab]');
  if (b) setSideTab(b.dataset.tab);
});

async function openFolder() {
  if (!isTauri) return files.setRoot('C:\\Notes');
  const dir = await tauri.dialog.open({ directory: true, multiple: false, defaultPath: files.root || dirOf(doc.path) || undefined });
  if (!dir) return;
  await files.setRoot(dir);
  toggleOutline(true);
  setSideTab('files');
}

async function newNote() {
  const dir = files.root;
  if (!dir) return openFolder();
  if (!(await confirmDiscard())) return;
  try {
    const target = doc.path && doc.path.toLowerCase().startsWith(dir.toLowerCase()) ? dirOf(doc.path) : dir;
    const path = await (isTauri ? tauri.core.invoke('create_note', { dir: target }) : mockInvoke('create_note', { dir: target }));
    loadDocument('', path);
    await files.sync(path);
  } catch (e) {
    showError(e);
  }
}

$('.sidebar').addEventListener('click', (e) => {
  const b = e.target.closest('[data-files-cmd]');
  if (!b) return;
  ({ openFolder, newNote, up: () => files.up(), refresh: () => files.refresh(), collapse: () => files.collapseAll() })[b.dataset.filesCmd]?.();
});
window.addEventListener('focus', () => files.refresh());

// Sample data so the UI can be previewed in a plain browser.
function mockInvoke(cmd, args) {
  const fake = mockInvoke.fake || (mockInvoke.fake = {
    'C:\\Notes': [
      { name: 'Projects', path: 'C:\\Notes\\Projects', is_dir: true },
      { name: 'Journal', path: 'C:\\Notes\\Journal', is_dir: true },
      { name: 'Ideas.md', path: 'C:\\Notes\\Ideas.md', is_dir: false },
      { name: 'Reading list.md', path: 'C:\\Notes\\Reading list.md', is_dir: false },
    ],
    'C:\\Notes\\Projects': [
      { name: 'Inkpad roadmap.md', path: 'C:\\Notes\\Projects\\Inkpad roadmap.md', is_dir: false },
      { name: 'Website.md', path: 'C:\\Notes\\Projects\\Website.md', is_dir: false },
    ],
    'C:\\Notes\\Journal': [],
  });
  if (cmd === 'trash_file') { for (const k in fake) fake[k] = fake[k].filter((e) => e.path !== args.path); mockInvoke.fake = fake; return Promise.resolve(); }
  if (cmd === 'list_dir') return Promise.resolve(fake[args.path] || []);
  if (cmd === 'find_files') {
    const all = Object.values(fake).flat().filter((e) => !e.is_dir && e.name.toLowerCase().includes(args.query.toLowerCase()));
    return Promise.resolve(all);
  }
  return Promise.reject(new Error('Not available in the browser preview'));
}

/* ---------------- Outline ---------------- */
function renderOutline() {
  if (!headings.length) {
    outlineList.innerHTML = '<div class="outline-empty">Headings will appear here.</div>';
    return;
  }
  const min = Math.min(...headings.map((h) => h.level));
  outlineList.innerHTML = '';
  headings.forEach((h) => {
    const a = document.createElement('button');
    a.className = 'outline-item';
    a.style.paddingLeft = `${12 + (h.level - min) * 14}px`;
    a.dataset.level = h.level;
    a.textContent = h.text || '(untitled)';
    a.title = h.text;
    a.onclick = () => jumpToLine(h.line);
    outlineList.appendChild(a);
  });
  highlightOutline();
}

function highlightOutline() {
  const line = topVisibleLine();
  let active = -1;
  headings.forEach((h, i) => { if (h.line <= line + 1) active = i; });
  outlineList.querySelectorAll('.outline-item').forEach((el, i) => el.classList.toggle('active', i === active));
}

function jumpToLine(line) {
  const target = view.state.doc.line(Math.min(line + 1, view.state.doc.lines));
  if (prefs.view !== 'preview') {
    view.dispatch({ selection: { anchor: target.from } });
    const top = view.lineBlockAt(target.from).top;
    view.scrollDOM.scrollTo({ top: top, behavior: 'smooth' });
    view.focus();
  }
  const el = preview.querySelector(`[data-line="${line}"]`);
  if (el && prefs.view !== 'edit') {
    scrollDriver = 'outline';
    previewPane.scrollTo({ top: offsetIn(el, previewPane) - 24, behavior: 'smooth' });
  }
}

/* ---------------- Scroll sync ---------------- */
let scrollDriver = 'editor';
$('.editor-pane').addEventListener('pointerenter', () => { scrollDriver = 'editor'; });
$('.editor-pane').addEventListener('wheel', () => { scrollDriver = 'editor'; }, { passive: true });
previewPane.addEventListener('pointerenter', () => { scrollDriver = 'preview'; });
previewPane.addEventListener('wheel', () => { scrollDriver = 'preview'; }, { passive: true });
previewPane.addEventListener('scroll', () => {
  if (scrollDriver === 'preview') syncEditorToPreview();
  highlightOutline();
});

const offsetIn = (el, container) => el.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
const EDITOR_PAD = 28;

function topVisibleLine() {
  if (prefs.view === 'preview') return previewTopLine();
  const block = view.lineBlockAtHeight(Math.max(0, view.scrollDOM.scrollTop - EDITOR_PAD));
  return view.state.doc.lineAt(block.from).number - 1;
}

function lineAnchors() {
  return [...preview.querySelectorAll('[data-line]')].map((el) => ({ line: +el.dataset.line, top: offsetIn(el, previewPane) }));
}

function syncPreviewToEditor() {
  highlightOutline();
  if (prefs.view !== 'split') return;
  const sc = view.scrollDOM;
  if (sc.scrollTop <= 0) { previewPane.scrollTop = 0; return; }
  if (sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2) { previewPane.scrollTop = previewPane.scrollHeight; return; }
  const block = view.lineBlockAtHeight(sc.scrollTop - EDITOR_PAD);
  const lineNo = view.state.doc.lineAt(block.from).number - 1;
  const frac = block.height ? (sc.scrollTop - EDITOR_PAD - block.top) / block.height : 0;
  const pos = lineNo + Math.max(0, Math.min(1, frac));
  const anchors = lineAnchors();
  if (!anchors.length) return;
  let prev = { line: 0, top: 0 }, next = null;
  for (const a of anchors) {
    if (a.line <= pos) prev = a; else { next = a; break; }
  }
  const nextTop = next ? next.top : previewPane.scrollHeight;
  const nextLine = next ? next.line : view.state.doc.lines;
  const ratio = nextLine > prev.line ? (pos - prev.line) / (nextLine - prev.line) : 0;
  previewPane.scrollTop = prev.top + (nextTop - prev.top) * ratio - 24;
}

function previewTopLine() {
  const y = previewPane.scrollTop + 24;
  let line = 0;
  for (const a of lineAnchors()) { if (a.top <= y) line = a.line; else break; }
  return line;
}

function syncEditorToPreview() {
  if (prefs.view !== 'split') return;
  const y = previewPane.scrollTop + 24;
  if (previewPane.scrollTop <= 0) { view.scrollDOM.scrollTop = 0; return; }
  const anchors = lineAnchors();
  let prev = { line: 0, top: 0 }, next = null;
  for (const a of anchors) { if (a.top <= y) prev = a; else { next = a; break; } }
  const nextTop = next ? next.top : previewPane.scrollHeight;
  const nextLine = next ? next.line : view.state.doc.lines;
  const ratio = nextTop > prev.top ? (y - prev.top) / (nextTop - prev.top) : 0;
  const lineAt = (n) => view.lineBlockAt(view.state.doc.line(Math.min(Math.max(1, n + 1), view.state.doc.lines)).from).top;
  const top = lineAt(prev.line) + (lineAt(nextLine) - lineAt(prev.line)) * ratio;
  view.scrollDOM.scrollTop = top + EDITOR_PAD;
}

/* ---------------- Status bar ---------------- */
function updateCursor(state) {
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  const sel = state.selection.main.to - state.selection.main.from;
  $('#cursor-pos').textContent = `Ln ${line.number}, Col ${head - line.from + 1}${sel ? ` (${sel} selected)` : ''}`;
}

function updateCounts(text) {
  const words = (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
  $('#word-count').textContent = `${words.toLocaleString()} ${words === 1 ? 'word' : 'words'}`;
  const mins = Math.round(words / 230);
  $('#read-time').textContent = mins < 1 ? '< 1 min read' : `${mins} min read`;
}

const isDirty = () => view.state.doc.toString() !== doc.saved;

function updateDirty() {
  const dirty = isDirty();
  $('#dirty-dot').classList.toggle('on', dirty);
  $('#file-name').textContent = nameOf(doc.path);
  $('#file-name').title = doc.path || 'Not saved yet';
  const title = `${dirty ? '● ' : ''}${nameOf(doc.path)} — Inkpad`;
  document.title = title;
  if (isTauri) tauri.window.getCurrentWindow().setTitle(title);
}

/* ---------------- Dialogs ---------------- */
const dialog = $('#dialog');
function showDialog(title, body, buttons) {
  return new Promise((resolve) => {
    $('#dialog-title').textContent = title;
    $('#dialog-body').textContent = body;
    const actions = $('#dialog-actions');
    actions.innerHTML = '';
    buttons.forEach((b) => {
      const el = document.createElement('button');
      el.textContent = b.label;
      el.className = b.danger ? 'danger' : b.primary ? 'primary' : '';
      el.onclick = () => { dialog.close(); resolve(b.value); };
      actions.appendChild(el);
    });
    dialog.onclose = () => resolve(dialog.returnValue === '' ? 'cancel' : dialog.returnValue);
    dialog.oncancel = () => resolve('cancel');
    dialog.showModal();
    actions.querySelector('.primary')?.focus();
  });
}

async function confirmDiscard() {
  if (!isDirty()) return true;
  const choice = await showDialog(
    'Save changes?',
    `Do you want to save your changes to “${nameOf(doc.path)}”?`,
    [
      { label: 'Save', value: 'save', primary: true },
      { label: "Don't save", value: 'discard' },
      { label: 'Cancel', value: 'cancel' },
    ],
  );
  if (choice === 'save') return save();
  return choice === 'discard';
}

function showError(message) {
  return showDialog('Something went wrong', String(message), [{ label: 'OK', value: 'ok', primary: true }]);
}

/* ---------------- File operations ---------------- */
const MD_FILTERS = [{ name: 'Markdown', extensions: ['md', 'markdown', 'mdown', 'mkd', 'txt'] }, { name: 'All files', extensions: ['*'] }];

function loadDocument(text, path) {
  doc.path = path;
  doc.saved = text;
  view.loadDoc(text);
  renderPreview();
  updateDirty();
  updateCursor(view.state);
  view.scrollDOM.scrollTop = 0;
  previewPane.scrollTop = 0;
  if (prefs.view !== 'preview') view.focus();
  files.render();
}

async function newFile() {
  if (!(await confirmDiscard())) return;
  loadDocument('', null);
}

async function openFile(path) {
  if (!isTauri) return;
  if (!(await confirmDiscard())) return;
  if (!path) {
    path = await tauri.dialog.open({ multiple: false, directory: false, filters: MD_FILTERS, defaultPath: dirOf(doc.path) || undefined });
    if (!path) return;
  }
  try {
    const text = await tauri.core.invoke('read_file', { path });
    loadDocument(text, path);
    files.sync(path);
  } catch (e) {
    showError(e);
  }
}

async function save(forceDialog = false) {
  if (!isTauri) return false;
  let path = doc.path;
  if (!path || forceDialog) {
    const firstHeading = headings[0]?.text?.replace(/[<>:"/\\|?*]+/g, '').trim();
    path = await tauri.dialog.save({
      filters: MD_FILTERS,
      defaultPath: doc.path || `${firstHeading || 'Untitled'}.md`,
    });
    if (!path) return false;
  }
  const text = view.state.doc.toString();
  const pathChanged = path !== doc.path;
  try {
    await tauri.core.invoke('write_file', { path, contents: text });
    doc.path = path;
    doc.saved = text;
    updateDirty();
    if (pathChanged) { renderPreview(); files.sync(path); }
    return true;
  } catch (e) {
    showError(e);
    return false;
  }
}

async function exportHtml() {
  if (!isTauri) return;
  const base = nameOf(doc.path).replace(/\.[^.]+$/, '') || 'Untitled';
  const path = await tauri.dialog.save({
    filters: [{ name: 'HTML', extensions: ['html'] }],
    defaultPath: (dirOf(doc.path) ? dirOf(doc.path) + sepOf(doc.path) : '') + base + '.html',
  });
  if (!path) return;
  const { html } = render(view.state.doc.toString(), {
    baseDir: dirOf(doc.path),
    toFileUrl: (p) => 'file:///' + p.replace(/\\/g, '/'),
  });
  const title = headings[0]?.text || base;
  const page = `<!DOCTYPE html>
<html lang="en" data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title.replace(/</g, '&lt;')}</title><style>
body{margin:0;background:#fff;font-family:"Segoe UI Variable Text","Segoe UI",-apple-system,BlinkMacSystemFont,system-ui,sans-serif}
.code-head .copy-btn{display:none}
${markdownCss}</style></head>
<body><article class="markdown-body" style="padding:48px 24px">${html}</article></body></html>`;
  try {
    await tauri.core.invoke('write_file', { path, contents: page });
  } catch (e) {
    showError(e);
  }
}

/* ---------------- View, theme, zoom ---------------- */
function setView(mode) {
  const line = topVisibleLine();
  prefs.view = mode;
  app.dataset.view = mode;
  document.querySelectorAll('.segmented button').forEach((b) => b.classList.toggle('active', b.dataset.view === mode));
  savePrefs();
  requestAnimationFrame(() => {
    view.requestMeasure();
    if (mode === 'preview') {
      const el = [...preview.querySelectorAll('[data-line]')].find((e) => +e.dataset.line >= line);
      previewPane.scrollTop = el ? offsetIn(el, previewPane) - 24 : 0;
    } else {
      view.focus();
      scrollDriver = 'editor';
      syncPreviewToEditor();
    }
  });
}

const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const resolved = prefs.theme === 'system' ? (darkQuery.matches ? 'dark' : 'light') : prefs.theme;
  document.documentElement.dataset.theme = resolved;
  if (isTauri) tauri.window.getCurrentWindow().setTheme(prefs.theme === 'system' ? null : prefs.theme).catch(() => {});
  const btn = document.querySelector('[data-cmd="theme"]');
  const icon = { system: 'sun-moon', light: 'sun', dark: 'moon' }[prefs.theme];
  btn.innerHTML = `<i data-lucide="${icon}"></i>`;
  btn.title = `Theme: ${prefs.theme[0].toUpperCase() + prefs.theme.slice(1)}`;
  drawIcons();
}
darkQuery.addEventListener('change', applyTheme);

function cycleTheme() {
  prefs.theme = { system: 'light', light: 'dark', dark: 'system' }[prefs.theme];
  savePrefs();
  applyTheme();
}

function setZoom(z) {
  prefs.zoom = Math.round(Math.min(2, Math.max(0.6, z)) * 10) / 10;
  document.documentElement.style.setProperty('--zoom', prefs.zoom);
  $('#zoom-level').textContent = `${Math.round(prefs.zoom * 100)}%`;
  savePrefs();
  view.requestMeasure();
}

function toggleOutline(force) {
  prefs.outline = force ?? !prefs.outline;
  app.classList.toggle('no-outline', !prefs.outline);
  document.querySelector('[data-cmd="outline"]').classList.toggle('active', prefs.outline);
  savePrefs();
}

function setSplit(pct) {
  prefs.split = Math.min(80, Math.max(20, pct));
  document.documentElement.style.setProperty('--split', `${prefs.split}%`);
}

/* ---------------- Font picker ---------------- */
const fontMenu = $('#font-menu');
function applyFont(font) {
  prefs.font = ['sans', 'serif', 'mono'].includes(font) ? font : 'sans';
  document.documentElement.dataset.font = prefs.font;
  fontMenu.querySelectorAll('.font-option').forEach((b) => {
    b.classList.toggle('active', b.dataset.font === prefs.font);
    b.setAttribute('aria-checked', b.dataset.font === prefs.font);
  });
  savePrefs();
  // Fonts load lazily; re-measure once they are ready so the cursor and scrolling line up.
  document.fonts.ready.then(() => view.requestMeasure());
  view.requestMeasure();
}
function toggleFontMenu(force) {
  const open = force ?? !fontMenu.classList.contains('open');
  if (open) {
    const r = document.querySelector('[data-cmd="font"]').getBoundingClientRect();
    fontMenu.style.top = `${r.bottom + 6}px`;
    fontMenu.style.right = `${Math.max(8, innerWidth - r.right - 40)}px`;
  }
  fontMenu.classList.toggle('open', open);
  document.querySelector('[data-cmd="font"]').classList.toggle('active', open);
}
fontMenu.addEventListener('click', (e) => {
  const opt = e.target.closest('.font-option');
  if (!opt) return;
  applyFont(opt.dataset.font);
  toggleFontMenu(false);
  if (prefs.view !== 'preview') view.focus();
});
document.addEventListener('pointerdown', (e) => {
  if (!fontMenu.classList.contains('open')) return;
  if (!e.target.closest('#font-menu, [data-cmd="font"]')) toggleFontMenu(false);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggleFontMenu(false); });

/* ---------------- Splitter ---------------- */
const splitter = $('.splitter');
splitter.addEventListener('pointerdown', (e) => {
  splitter.setPointerCapture(e.pointerId);
  app.classList.add('resizing');
  const rect = $('.panes').getBoundingClientRect();
  const move = (ev) => setSplit(((ev.clientX - rect.left) / rect.width) * 100);
  const up = () => {
    app.classList.remove('resizing');
    splitter.removeEventListener('pointermove', move);
    splitter.removeEventListener('pointerup', up);
    savePrefs();
    view.requestMeasure();
  };
  splitter.addEventListener('pointermove', move);
  splitter.addEventListener('pointerup', up);
});
splitter.addEventListener('dblclick', () => { setSplit(50); savePrefs(); });

/* ---------------- Commands & shortcuts ---------------- */
const actions = {
  new: newFile,
  open: () => openFile(),
  openFolder,
  save: () => save(),
  saveAs: () => save(true),
  export: exportHtml,
  outline: () => toggleOutline(),
  theme: cycleTheme,
  font: () => toggleFontMenu(),
};

document.querySelector('.toolbar').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  if (btn.dataset.view) return setView(btn.dataset.view);
  const cmd = btn.dataset.cmd;
  if (actions[cmd]) return actions[cmd]();
  if (commands[cmd]) {
    if (prefs.view === 'preview') setView('split');
    commands[cmd](view);
  }
});

window.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  // Block browser behaviours that would lose work or look out of place.
  if (k === 'f5' || (mod && k === 'r') || (mod && k === 'p') || (mod && k === 'u') || (mod && k === 'g' && e.shiftKey)) { e.preventDefault(); return; }
  if (e.altKey && e.key === 'ArrowUp' && !mod) { e.preventDefault(); files.up(); return; }
  if (!mod) return;
  const map = {
    n: actions.new, o: e.shiftKey ? actions.openFolder : actions.open, s: e.shiftKey ? actions.saveAs : actions.save,
    1: () => setView('edit'), 2: () => setView('split'), 3: () => setView('preview'),
    '\\': actions.outline,
    '=': () => setZoom(prefs.zoom + 0.1), '+': () => setZoom(prefs.zoom + 0.1),
    '-': () => setZoom(prefs.zoom - 0.1), 0: () => setZoom(1),
  };
  if (e.shiftKey && k === 'e') { e.preventDefault(); exportHtml(); return; }
  const fn = map[k];
  if (fn) { e.preventDefault(); e.stopPropagation(); fn(); }
}, { capture: true });

// Ctrl + mouse wheel zoom
window.addEventListener('wheel', (e) => {
  if (!e.ctrlKey) return;
  e.preventDefault();
  setZoom(prefs.zoom + (e.deltaY < 0 ? 0.1 : -0.1));
}, { passive: false });

/* ---------------- Preview interactions ---------------- */
preview.addEventListener('click', async (e) => {
  const copy = e.target.closest('.copy-btn');
  if (copy) {
    const code = copy.closest('.code-block').querySelector('pre code')?.innerText ?? '';
    await navigator.clipboard.writeText(code);
    copy.textContent = 'Copied';
    setTimeout(() => { copy.textContent = 'Copy'; }, 1400);
    return;
  }
  const a = e.target.closest('a');
  if (!a) return;
  e.preventDefault();
  const href = a.getAttribute('href') || '';
  if (href.startsWith('#')) {
    const target = document.getElementById(decodeURIComponent(href.slice(1)));
    if (target) previewPane.scrollTo({ top: offsetIn(target, previewPane) - 16, behavior: 'smooth' });
  } else if (/^(https?:|mailto:)/i.test(href)) {
    if (isTauri) tauri.opener.openUrl(href); else window.open(href, '_blank');
  } else if (/\.(md|markdown|mdown|mkd|txt)(#.*)?$/i.test(href) && doc.path) {
    // Follow links to other local markdown files
    const rel = href.replace(/#.*$/, '');
    openFile(resolvePath(dirOf(doc.path), rel));
  }
});

/* ---------------- Drag & drop, close ---------------- */
if (isTauri) {
  tauri.webview.getCurrentWebview().onDragDropEvent((event) => {
    const { type } = event.payload;
    if (type === 'enter' || type === 'over') app.classList.add('dragging');
    else app.classList.remove('dragging');
    if (type === 'drop') {
      const file = event.payload.paths.find((p) => /\.(md|markdown|mdown|mkd|txt)$/i.test(p)) || event.payload.paths[0];
      if (file) openFile(file);
    }
  });

  // macOS: files opened from Finder while Inkpad is running.
  (await import('@tauri-apps/api/event')).listen('open-file', (e) => {
    if (e.payload && e.payload !== doc.path) openFile(e.payload);
  });

  const win = tauri.window.getCurrentWindow();
  win.onCloseRequested(async (event) => {
    if (!isDirty()) return;
    event.preventDefault();
    if (await confirmDiscard()) await win.destroy();
  });
}

/* ---------------- Boot ---------------- */
// Linux has no translucent backdrop; macOS uses vibrancy and Windows uses Mica.
if (!isTauri || platform === 'linux') document.documentElement.classList.add('no-mica');
if (platform !== 'windows') {
  // Show the platform's modifier key in tooltips. (Cmd+H is "Hide" on macOS, so the heading shortcut is Windows/Linux only.)
  document.querySelectorAll('[title]').forEach((el) => {
    el.title = el.title.replace(/Ctrl\+/g, MOD === '⌘' ? '⌘' : 'Ctrl+').replace(/ \(⌘H\)/, '');
  });
  if (platform === 'mac') document.querySelector('.font-option[data-font="sans"] small').textContent = 'San Francisco';
  if (platform === 'linux') document.querySelector('.font-option[data-font="sans"] small').textContent = 'System sans-serif';
}
app.dataset.view = prefs.view;
document.documentElement.style.setProperty('--zoom', prefs.zoom);
setSplit(prefs.split);
drawIcons();
applyTheme();
applyFont(prefs.font);
toggleOutline(prefs.outline);
setSideTab(prefs.sideTab);
setView(prefs.view);
setZoom(prefs.zoom);

const startPath = isTauri ? await tauri.core.invoke('initial_file') : null;
if (prefs.folder && !(startPath && !startPath.toLowerCase().startsWith(prefs.folder.toLowerCase()))) await files.setRoot(prefs.folder);
else files.render();
if (startPath) {
  try {
    loadDocument(await tauri.core.invoke('read_file', { path: startPath }), startPath);
    files.sync(startPath);
  } catch (e) {
    loadDocument(welcome, null);
    showError(e);
  }
} else {
  loadDocument(platform === 'mac' ? welcome.replace(/Ctrl \+ /g, '⌘ ') : welcome, null);
}
requestAnimationFrame(() => document.body.classList.add('ready'));
