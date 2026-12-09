//! Rust shell of Vapisa PDF Tools.
//!
//! All PDF logic lives in the frontend (src/pdf/). This crate only creates the
//! window and does file I/O, dialogs, command line arguments and
//! single-instance handling.

// `mod name;` tells the compiler that the file `name.rs` is part of this
// crate. Without these lines the files would not be compiled at all.
mod cli;
mod commands;

use std::path::Path;

// Traits must be in scope for their methods to be usable: `Emitter` provides
// `app.emit(...)`, `Manager` provides `app.state()` and
// `app.get_webview_window(...)`.
use tauri::{AppHandle, Emitter, Manager};

use cli::PendingLaunches;

/// Stores a launch for the window and tells it to come and get it.
fn deliver(app: &AppHandle, launch: cli::Launch) {
    // `state::<T>()` looks up the value registered with `.manage(...)` by
    // its type. `::<T>` ("turbofish") names the type explicitly.
    app.state::<PendingLaunches>().push(launch);
    // The event carries no data: the window answers by calling the
    // `startup_files` command. If the window is not loaded yet, nobody hears
    // the event, and the window picks the launch up when it starts.
    // `let _ =` ignores the Result on purpose: there is nothing useful to do
    // if notifying fails.
    let _ = app.emit(cli::FILES_OPENED_EVENT, ());
}

/// Builds and runs the Tauri application. Called from `main.rs`.
///
/// `pub` makes the function visible outside this crate, so the binary crate
/// (main.rs) can call it.
pub fn run() {
    // The arguments this process was started with.
    // `collect()` gathers an iterator into a collection; the type annotation
    // tells it which one.
    let args: Vec<String> = std::env::args().collect();
    // `unwrap_or_default()`: if the current folder cannot be read, use an
    // empty path instead of failing.
    let cwd = std::env::current_dir().unwrap_or_default();
    let pending = PendingLaunches::default();
    pending.push(cli::parse_args(&args, &cwd));

    // This is the "builder" pattern: each method takes the builder, changes
    // one setting and returns the builder again, so calls can be chained.
    tauri::Builder::default()
        // Must be the first plugin. When the app is started while it is
        // already running, the new process does not open a second window:
        // it sends its arguments to the running one and exits. The closure
        // below runs in the already running process.
        // `|app, args, cwd| { ... }` is a closure: a function without a
        // name, here taking three parameters.
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            deliver(app, cli::parse_args(&args, Path::new(&cwd)));

            // Bring the existing window to the front.
            // `if let Some(x) = ...` runs the block only if a value is there.
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        // Native "Open file" / "Save file" dialogs, called from the frontend
        // through @tauri-apps/plugin-dialog.
        .plugin(tauri_plugin_dialog::init())
        // Updates: checks the address from tauri.conf.json (plugins.updater)
        // for a newer version, downloads its installer and verifies the
        // signature against the public key from the same config before
        // running it. All of it is driven from the frontend
        // (@tauri-apps/plugin-updater); nothing is installed on its own.
        // `Builder::new().build()` is the builder pattern again: this plugin
        // has options, so it is built instead of created with `init()`.
        .plugin(tauri_plugin_updater::Builder::new().build())
        // Lets the frontend restart the app after an update was installed.
        .plugin(tauri_plugin_process::init())
        // Hands `pending` over to Tauri, which keeps it for the lifetime of
        // the app. Commands and `app.state()` reach it by its type.
        .manage(pending)
        // Registers the functions that the frontend may call with `invoke`.
        // `generate_handler!` takes a list of command functions; a command
        // that is not listed here cannot be called from JavaScript.
        .invoke_handler(tauri::generate_handler![
            commands::read_file,
            commands::write_file,
            commands::startup_files,
            commands::existing_files
        ])
        // `generate_context!()` is a macro (note the `!`): at compile time it
        // reads tauri.conf.json and embeds the config and icons in the binary.
        .run(tauri::generate_context!())
        // `run` returns a `Result`: either Ok or an error. `expect` says
        // "if this is an error, stop the program (panic) with this message".
        // That is fine here: if the app cannot start there is nothing to recover.
        .expect("error while running tauri application");
}
