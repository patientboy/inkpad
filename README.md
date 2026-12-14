# Inkpad

A modern Markdown reader and editor for Windows 11, macOS and Linux, built with [Tauri 2](https://tauri.app) (Rust + WebView2), CodeMirror 6 and markdown-it.

- Mica (Windows) / vibrancy (macOS) window backdrop, Fluent-style UI, light/dark/system theme
- Edit, Split and Read views with synced scrolling and a resizable divider
- Sidebar with a file browser (folder tree, find-a-file, new note, delete to Recycle Bin/Trash, browse into or up out of folders) and a heading outline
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

## Downloads

GitHub Actions builds Windows (`.exe` installer), macOS (universal `.dmg`) and Linux (`.deb`, `.rpm`, `.AppImage`) on every push; see the Actions tab. Pushing a tag like `v0.1.0` also creates a draft release with them attached.

The macOS build is not notarized: the first time, right-click the app and choose **Open**, or run `xattr -cr /Applications/Inkpad.app`.

## Shortcuts

On macOS use ⌘ wherever Ctrl is listed.


| Keys | Action |
| --- | --- |
| Ctrl+N / O / S / Shift+S | New, open, save, save as |
| Ctrl+Shift+O | Open folder |
| Ctrl+Shift+E | Export HTML |
| Ctrl+1 / 2 / 3 | Edit / Split / Read view |
| Ctrl+\ | Toggle sidebar |
| Alt+Up | Parent folder in the file browser |
| Del | Delete the selected file (to Recycle Bin/Trash) |
| Ctrl+B / I / K / H / ` | Bold, italic, link, cycle heading, inline code |
| Ctrl+Shift+X | Strikethrough |
| Ctrl+F | Find & replace |
| Ctrl+= / − / 0, Ctrl+wheel | Zoom |
