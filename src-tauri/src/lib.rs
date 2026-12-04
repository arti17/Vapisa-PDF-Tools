//! Rust shell of Vapisa PDF Tools.
//!
//! All PDF logic lives in the frontend (src/pdf/). This crate only creates the
//! window and does file I/O and dialogs; CLI args and single-instance handling
//! come in later stages.

// `mod commands;` tells the compiler that the file `commands.rs` is part of
// this crate. Without this line the file would not be compiled at all.
mod commands;

/// Builds and runs the Tauri application. Called from `main.rs`.
///
/// `pub` makes the function visible outside this crate, so the binary crate
/// (main.rs) can call it.
pub fn run() {
    // This is the "builder" pattern: each method takes the builder, changes
    // one setting and returns the builder again, so calls can be chained.
    tauri::Builder::default()
        // Native "Open file" / "Save file" dialogs, called from the frontend
        // through @tauri-apps/plugin-dialog.
        .plugin(tauri_plugin_dialog::init())
        // Registers the functions that the frontend may call with `invoke`.
        // `generate_handler!` takes a list of command functions; a command
        // that is not listed here cannot be called from JavaScript.
        .invoke_handler(tauri::generate_handler![
            commands::read_file,
            commands::write_file
        ])
        // `generate_context!()` is a macro (note the `!`): at compile time it
        // reads tauri.conf.json and embeds the config and icons in the binary.
        .run(tauri::generate_context!())
        // `run` returns a `Result`: either Ok or an error. `expect` says
        // "if this is an error, stop the program (panic) with this message".
        // That is fine here: if the app cannot start there is nothing to recover.
        .expect("error while running tauri application");
}
