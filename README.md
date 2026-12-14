# Inkpad

A modern Markdown reader and editor for Windows 11, built with [Tauri 2](https://tauri.app) (Rust + WebView2), CodeMirror 6 and markdown-it.

- Mica window backdrop, Fluent-style UI, light/dark/system theme
- Edit, Split and Read views with synced scrolling and a resizable divider
- Sidebar with a file browser (folder tree, find-a-file, new note) and a heading outline
- Writing font picker: Segoe UI Variable, Literata serif or JetBrains Mono
- Word count, reading time, zoom
- Formatting toolbar and shortcuts, find & replace, syntax-highlighted code blocks with copy buttons
- Task lists, tables, local images, links between `.md` files
- Open via dialog, drag & drop, or "Open with" (registers `.md` on install); export to standalone HTML
- Unsaved-changes prompt on close / new / open

## Develop

```powershell
npm install
npm run tauri dev
```

## Build

```powershell
npm run tauri build
```

The app is written to `src-tauri/target/release/inkpad.exe` and the installer to `src-tauri/target/release/bundle/nsis/`.

## Shortcuts

| Keys | Action |
| --- | --- |
| Ctrl+N / O / S / Shift+S | New, open, save, save as |
| Ctrl+Shift+O | Open folder |
| Ctrl+Shift+E | Export HTML |
| Ctrl+1 / 2 / 3 | Edit / Split / Read view |
| Ctrl+\ | Toggle sidebar |
| Ctrl+B / I / K / H / ` | Bold, italic, link, cycle heading, inline code |
| Ctrl+Shift+X | Strikethrough |
| Ctrl+F | Find & replace |
| Ctrl+= / − / 0, Ctrl+wheel | Zoom |
