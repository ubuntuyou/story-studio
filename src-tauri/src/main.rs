//! main.rs — the Tauri shell.
//!
//! Spawns the existing Node server as a sidecar, opens one window on it,
//! and stops the sidecar on exit. Navigation rules live in shell_rules.rs;
//! this file only supplies the Tauri calls. The shell reads no vault or
//! project files: it only locates the bundled `server/` resource.

// A release build on Windows must not open a console window.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod shell_rules;

use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
#[cfg(unix)]
use std::sync::atomic::AtomicU32;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use shell_rules::{app_url, navigation_action, NavigationAction, APP_PORT};
use tauri::webview::{DownloadEvent, NewWindowResponse};
use tauri::{AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_dialog::{MessageDialogButtons, MessageDialogResult};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

/// The spawned sidecar, if it is running.
struct Sidecar(Mutex<Option<Child>>);

/// Find the bundled Node binary. Tauri packs resources under Resources/ in
/// a dev run and under Resources/_up_/ in a .app bundle; the file name
/// carries the target triple, so match on the prefix.
fn find_sidecar_binary(resource_dir: &Path) -> Option<PathBuf> {
    for base in [resource_dir, &resource_dir.join("_up_")] {
        let dir = base.join("binaries");
        let entries = std::fs::read_dir(&dir).ok()?;
        for entry in entries.flatten() {
            let name = entry.file_name();
            if name.to_string_lossy().starts_with("story-studio-node") {
                return Some(entry.path());
            }
        }
    }
    None
}

/// Set once the Stay/Leave decision says Leave, so the close we request
/// ourselves is not intercepted again.
static CLOSE_CONFIRMED: AtomicBool = AtomicBool::new(false);

/// The sidecar's PID, for the Unix signal handler below.
#[cfg(unix)]
static SIDECAR_PID: AtomicU32 = AtomicU32::new(0);

/// SIGTERM/SIGINT bypass Tauri's `RunEvent::ExitRequested`, so install a
/// handler that stops the sidecar before exiting. Unix only; a Windows
/// graceful quit still goes through `RunEvent`.
#[cfg(unix)]
fn install_signal_handlers() {
    unsafe extern "C" fn on_signal(_signal: libc::c_int) {
        let pid = SIDECAR_PID.load(Ordering::SeqCst);
        if pid != 0 {
            libc::kill(pid as libc::pid_t, libc::SIGTERM);
        }
        libc::_exit(0);
    }
    unsafe {
        libc::signal(libc::SIGTERM, on_signal as libc::sighandler_t);
        libc::signal(libc::SIGINT, on_signal as libc::sighandler_t);
    }
}

/// Poll `GET /api/version` until it answers 200, up to 10 seconds.
fn server_ready() -> bool {
    for _ in 0..100 {
        if let Ok(mut stream) =
            TcpStream::connect(("127.0.0.1", APP_PORT))
        {
            let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
            if stream
                .write_all(b"GET /api/version HTTP/1.0\r\nHost: 127.0.0.1:4600\r\n\r\n")
                .is_ok()
            {
                let mut buf = [0u8; 256];
                if let Ok(n) = stream.read(&mut buf) {
                    // Node answers HTTP/1.1 even to an HTTP/1.0 request.
                    if n > 0
                        && buf[..n].starts_with(b"HTTP/")
                        && buf[..n].windows(4).any(|w| w == b" 200")
                    {
                        return true;
                    }
                }
            }
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    false
}

/// Spawn the Node sidecar on `server/index.js` and wait until it answers.
/// Passes `VAULT` and `PROJECT_ROOT` through when the parent set them.
fn spawn_sidecar(app: &AppHandle) -> Result<Child, String> {
    let resource_dir = app
        .path()
        .resource_dir()
        .map_err(|e| format!("resource directory: {e}"))?;
    // Tauri packs resources under Resources/ in a dev run and under
    // Resources/_up_/ in a .app bundle. Accept both.
    let server_path = resource_dir
        .join("server")
        .join("index.js")
        .canonicalize()
        .or_else(|_| resource_dir.join("_up_").join("server").join("index.js").canonicalize())
        .map_err(|_| "bundled server/index.js not found")?;
    // The Node binary ships as a resource, not an externalBin: Tauri
    // re-signs externalBin with the Hardened Runtime flag, which breaks
    // Node's JIT (SIGTRAP). A resource is sealed, not signed.
    let node_path = find_sidecar_binary(&resource_dir).ok_or("bundled Node binary not found")?;
    // On Windows, `canonicalize` returns a `\\?\C:\...` path. Node cannot
    // load a script from that form (EISDIR on `C:`), so remove the prefix.
    let mut command = Command::new(dunce::simplified(&node_path));
    command
        .arg(dunce::simplified(&server_path))
        .env("PORT", APP_PORT.to_string())
        // The sidecar exits when this pipe closes. `Child` keeps our end open,
        // so the OS closes it when the shell ends, also after a crash.
        .env("EXIT_WITH_PARENT", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    for key in ["VAULT", "PROJECT_ROOT"] {
        if let Ok(value) = std::env::var(key) {
            command.env(key, value);
        }
    }
    #[cfg(windows)]
    {
        // Node is a console program; without this flag it opens a console.
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = command.spawn().map_err(|e| format!("spawn sidecar: {e}"))?;
    // Drain the sidecar's output so its pipes never fill.
    if let Some(mut pipe) = child.stdout.take() {
        std::thread::spawn(move || {
            let mut buf = String::new();
            let _ = pipe.read_to_string(&mut buf);
            eprint!("{buf}");
        });
    }
    if let Some(mut pipe) = child.stderr.take() {
        std::thread::spawn(move || {
            let mut buf = String::new();
            let _ = pipe.read_to_string(&mut buf);
            eprint!("{buf}");
        });
    }
    if server_ready() {
        Ok(child)
    } else {
        let _ = child.kill();
        let _ = child.wait();
        Err(format!("server did not answer on port {APP_PORT}"))
    }
}

/// Show the error dialog for a failed start, then exit.
fn fail_start(app: &AppHandle, detail: &str) {
    let handle = app.clone();
    let detail = detail.to_string();
    std::thread::spawn(move || {
        let _ = handle
            .dialog()
            .message(format!(
                "Story Studio cannot start.\n\nPort {APP_PORT} could not be used: {detail}"
            ))
            .title("Story Studio cannot start")
            .blocking_show();
        std::process::exit(1);
    });
}

/// Ask Stay/Leave when the window closes with unsaved editor text.
/// `window.__storyStudioDirty` is a read-only getter over the editor
/// session's dirty flag (web/app.js). A clean page closes at once.
fn handle_close(window: tauri::WebviewWindow) {
    if CLOSE_CONFIRMED.load(Ordering::SeqCst) {
        return;
    }
    let window_eval = window.clone();
    if window
        .eval_with_callback(
            "window.__storyStudioDirty === true",
            move |result| {
                let dirty = result.trim_matches('"') == "true";
                if !dirty {
                    CLOSE_CONFIRMED.store(true, Ordering::SeqCst);
                    let _ = window_eval.close();
                    return;
                }
                let handle = window_eval.app_handle().clone();
                let window_close = window_eval.clone();
                std::thread::spawn(move || {
                    let choice = handle
                        .dialog()
                        .message("You have unsaved changes.")
                        .title("Story Studio")
                        .buttons(MessageDialogButtons::OkCancelCustom(
                            "Leave".to_string(),
                            "Stay".to_string(),
                        ))
                        .blocking_show_with_result();
                    if choice == MessageDialogResult::Ok {
                        CLOSE_CONFIRMED.store(true, Ordering::SeqCst);
                        let _ = window_close.close();
                    }
                });
            },
        )
        .is_err()
    {
        CLOSE_CONFIRMED.store(true, Ordering::SeqCst);
        let _ = window.close();
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(Sidecar(Mutex::new(None)))
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    if !CLOSE_CONFIRMED.load(Ordering::SeqCst) {
                        api.prevent_close();
                        if let Some(webview) = window.app_handle().get_webview_window("main") {
                            handle_close(webview);
                        }
                    }
                }
            }
        })
        .setup(|app| {
            match spawn_sidecar(app.handle()) {
                Ok(child) => {
                    #[cfg(unix)]
                    {
                        SIDECAR_PID.store(child.id(), Ordering::SeqCst);
                        install_signal_handlers();
                    }
                    *app.state::<Sidecar>().0.lock().unwrap() = Some(child);
                }
                Err(detail) => {
                    // No window: fail_start shows the error and exits.
                    fail_start(app.handle(), &detail);
                    return Ok(());
                }
            }
            let handle = app.handle().clone();
            let handle_new_window = app.handle().clone();
            let last_download: Mutex<Option<PathBuf>> = Mutex::new(None);
            let window = WebviewWindowBuilder::new(
                app,
                "main",
                WebviewUrl::External(app_url(APP_PORT).parse().expect("app URL")),
            )
            .title("Story Studio")
            .inner_size(1400.0, 900.0)
            .min_inner_size(1000.0, 640.0)
            .on_navigation(move |url| match navigation_action(url.as_str(), APP_PORT) {
                NavigationAction::Allow => true,
                NavigationAction::External => {
                    let _ = handle.opener().open_url(url.as_str(), None::<&str>);
                    false
                }
                NavigationAction::Deny => false,
            })
            .on_new_window(move |url, _features| {
                if navigation_action(url.as_str(), APP_PORT) == NavigationAction::External {
                    let _ = handle_new_window.opener().open_url(url.as_str(), None::<&str>);
                }
                NewWindowResponse::Deny
            })
            // macOS cancels every download when no handler is set. The webview
            // supplies the Downloads folder and a file name that is not in use.
            .on_download(move |webview, event| {
                match event {
                    DownloadEvent::Requested { destination, .. } => {
                        *last_download.lock().unwrap() = Some(destination.clone());
                    }
                    DownloadEvent::Finished { success, .. } => {
                        let path = last_download.lock().unwrap().take();
                        // WebView2 shows its own download panel. The other
                        // webviews show nothing, so show the file instead.
                        if let (true, false, Some(path)) = (success, cfg!(windows), path) {
                            let _ = webview.opener().reveal_item_in_dir(path);
                        }
                    }
                    _ => {}
                }
                true
            })
            .build()?;
            let _ = window;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Story Studio")
        .run(|app, event| {
            if matches!(event, RunEvent::ExitRequested { .. } | RunEvent::Exit) {
                if let Some(mut child) = app.state::<Sidecar>().0.lock().unwrap().take() {
                    let _ = child.kill();
                    let _ = child.wait();
                }
            }
        });
}
