//! Rust shell of Vapisa PDF Tools.
//!
//! All PDF logic lives in the frontend (src/pdf/). This crate only creates the
//! window and, in later stages, does file I/O, dialogs, CLI args and
//! single-instance handling.

/// Builds and runs the Tauri application. Called from `main.rs`.
///
/// `pub` makes the function visible outside this crate, so the binary crate
/// (main.rs) can call it.
pub fn run() {
    // This is the "builder" pattern: each method takes the builder, changes
    // one setting and returns the builder again, so calls can be chained.
    // Plugins (`.plugin(...)`) and commands (`.invoke_handler(...)`) will be
    // added to this chain in later stages.
    tauri::Builder::default()
        // `generate_context!()` is a macro (note the `!`): at compile time it
        // reads tauri.conf.json and embeds the config and icons in the binary.
        .run(tauri::generate_context!())
        // `run` returns a `Result`: either Ok or an error. `expect` says
        // "if this is an error, stop the program (panic) with this message".
        // That is fine here: if the app cannot start there is nothing to recover.
        .expect("error while running tauri application");
}
