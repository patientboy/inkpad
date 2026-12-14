// Hide the console window in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// A file the OS asked us to open before the page was ready to receive it (macOS "Open with").
struct PendingFile(Mutex<Option<String>>);

const SKIP_DIRS: &[&str] = &["node_modules", "target", "$RECYCLE.BIN", "System Volume Information"];
const MD_EXTS: &[&str] = &["md", "markdown", "mdown", "mkd"];

#[derive(Serialize)]
struct Entry {
    name: String,
    path: String,
    is_dir: bool,
}

fn is_markdown(p: &Path) -> bool {
    p.extension()
        .and_then(|e| e.to_str())
        .map(|e| MD_EXTS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

fn skipped(name: &str) -> bool {
    name.starts_with('.') || SKIP_DIRS.iter().any(|s| s.eq_ignore_ascii_case(name))
}

fn sort_entries(v: &mut [Entry]) {
    v.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
}

#[tauri::command]
fn read_file(path: String) -> Result<String, String> {
    let bytes = fs::read(&path).map_err(|e| e.to_string())?;
    // Strip a UTF-8 BOM if present, and tolerate invalid UTF-8.
    let bytes = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(&bytes);
    Ok(String::from_utf8_lossy(bytes).into_owned())
}

#[tauri::command]
fn write_file(path: String, contents: String) -> Result<(), String> {
    fs::write(&path, contents).map_err(|e| e.to_string())
}

/// The file to open at startup: from macOS "Open with", or from the command line (Windows, Linux).
#[tauri::command]
fn initial_file(pending: tauri::State<PendingFile>) -> Option<String> {
    if let Some(p) = pending.0.lock().ok().and_then(|mut g| g.take()) {
        return Some(p);
    }
    std::env::args()
        .skip(1)
        .find(|a| !a.starts_with('-') && Path::new(a).is_file())
}

/// Folders and markdown files directly inside `path`, folders first.
#[tauri::command]
fn list_dir(path: String) -> Result<Vec<Entry>, String> {
    let mut out = Vec::new();
    for e in fs::read_dir(&path).map_err(|e| e.to_string())?.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        if skipped(&name) {
            continue;
        }
        let p = e.path();
        let is_dir = p.is_dir(); // follows symlinks/junctions
        if !is_dir && !is_markdown(&p) {
            continue;
        }
        out.push(Entry { name, path: p.to_string_lossy().into_owned(), is_dir });
    }
    sort_entries(&mut out);
    Ok(out)
}

/// Markdown files anywhere under `root` whose name contains `query`.
#[tauri::command]
fn find_files(root: String, query: String) -> Vec<Entry> {
    let q = query.to_lowercase();
    let mut out = Vec::new();
    let mut stack = vec![PathBuf::from(root)];
    let mut visited = 0;
    while let Some(dir) = stack.pop() {
        visited += 1;
        if visited > 20_000 || out.len() >= 300 {
            break;
        }
        let Ok(rd) = fs::read_dir(&dir) else { continue };
        for e in rd.flatten() {
            let name = e.file_name().to_string_lossy().into_owned();
            if skipped(&name) {
                continue;
            }
            let p = e.path();
            if p.is_dir() {
                stack.push(p);
            } else if is_markdown(&p) && name.to_lowercase().contains(&q) {
                out.push(Entry { name, path: p.to_string_lossy().into_owned(), is_dir: false });
            }
        }
    }
    sort_entries(&mut out);
    out
}

/// Create an empty "Untitled.md" (or "Untitled 2.md", ...) in `dir` without overwriting anything.
#[tauri::command]
fn create_note(dir: String) -> Result<String, String> {
    for n in 1..1000 {
        let name = if n == 1 { "Untitled.md".to_string() } else { format!("Untitled {n}.md") };
        let p = Path::new(&dir).join(name);
        match fs::OpenOptions::new().write(true).create_new(true).open(&p) {
            Ok(_) => return Ok(p.to_string_lossy().into_owned()),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.to_string()),
        }
    }
    Err("Couldn't find a free file name".into())
}

/// Move a file to the Recycle Bin / Trash (recoverable). Folders are refused.
#[tauri::command]
fn trash_file(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    if !p.is_file() {
        return Err("Only files can be deleted here.".into());
    }
    trash::delete(p).map_err(|e| e.to_string())
}

fn main() {
    let app = tauri::Builder::default()
        .manage(PendingFile(Mutex::new(None)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![read_file, write_file, initial_file, list_dir, find_files, create_note, trash_file])
        .build(tauri::generate_context!())
        .expect("error while building Inkpad");

    app.run(|_handle, _event| {
        // macOS delivers files opened from Finder as an event rather than as arguments.
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = &_event {
            use tauri::{Emitter, Manager};
            for url in urls {
                if let Ok(path) = url.to_file_path() {
                    let path = path.to_string_lossy().into_owned();
                    if let Ok(mut g) = _handle.state::<PendingFile>().0.lock() {
                        *g = Some(path.clone());
                    }
                    let _ = _handle.emit("open-file", path);
                }
            }
        }
    });
}
