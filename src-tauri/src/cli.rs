//! Command line arguments: which files the app was started with, and why.
//!
//! Explorer starts the app as
//! `vapisa-pdf-tools.exe --open "C:\a.pdf"` or `... --merge "C:\a.pdf"`.
//! With several files selected it starts one process per file, so launches
//! are collected here and handed to the window together.

use std::path::Path;
use std::sync::Mutex;

use serde::Serialize;

/// Name of the event that tells the window "there are new launches to pick up".
pub const FILES_OPENED_EVENT: &str = "files-opened";

/// What to do with the files.
///
/// An `enum` is a type with a fixed set of variants. `#[derive(...)]` asks
/// the compiler to write common trait implementations for us:
/// - `Debug`: printable with `{:?}` (needed by `assert_eq!` in tests)
/// - `Clone`, `Copy`: can be duplicated; `Copy` means a plain bitwise copy,
///   so a `Mode` can be passed around like a number
/// - `PartialEq`, `Eq`: comparable with `==`
/// - `Serialize` (from serde): convertible to JSON for the frontend
///
/// `rename_all = "lowercase"` makes the JSON values "open" and "merge".
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    /// Open the file as a document.
    Open,
    /// Combine the files into one new document.
    Merge,
}

/// One start of the program: the mode and the files it was given.
/// The frontend receives it as `{ "mode": "open", "paths": ["C:\\a.pdf"] }`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Launch {
    pub mode: Mode,
    pub paths: Vec<String>,
}

/// Turns raw arguments into a `Launch`.
///
/// `args` is the full argument list including the program name at index 0,
/// as `std::env::args()` gives it. `cwd` is the folder the program was
/// started from; relative paths are resolved against it, because the window
/// that ends up opening the file may be another process with another
/// working folder.
///
/// `&[String]` is a slice: a borrowed view of a list of strings. It accepts
/// a `&Vec<String>` or a part of one without copying anything.
pub fn parse_args(args: &[String], cwd: &Path) -> Launch {
    let mut mode = Mode::Open;
    let mut paths = Vec::new();

    // `.iter().skip(1)` walks the arguments without the program name.
    for arg in args.iter().skip(1) {
        // `match` on a string: `as_str()` turns the String into a `&str`
        // so it can be compared with the literals.
        match arg.as_str() {
            "--open" => mode = Mode::Open,
            "--merge" => mode = Mode::Merge,
            // A match "guard": this arm applies only if the condition holds.
            // Unknown flags and empty arguments are ignored.
            other if other.starts_with("--") || other.is_empty() => {}
            other => {
                let path = Path::new(other);
                // `join` appends to `cwd`; `to_path_buf` makes an owned
                // copy. Both branches produce the same type, a `PathBuf`.
                let absolute = if path.is_absolute() {
                    path.to_path_buf()
                } else {
                    cwd.join(path)
                };
                // A path is not guaranteed to be valid Unicode;
                // `to_string_lossy` replaces anything invalid, which is
                // enough to hand the path to the frontend as text.
                paths.push(absolute.to_string_lossy().into_owned());
            }
        }
    }

    Launch { mode, paths }
}

/// Launches that the window has not picked up yet.
///
/// The window cannot simply listen for an event per launch: when Explorer
/// starts ten processes at once, nine of them report to the first one before
/// its window has even loaded, and those events would be lost. So every
/// launch is stored here, and the window asks for "everything so far".
///
/// `Mutex` guards the list: launches arrive on one thread and are taken on
/// another, and Rust does not let two threads touch the same data unless it
/// is protected like this.
// `#[derive(Default)]` gives the type an "empty" value: an empty list
// behind an unlocked mutex.
#[derive(Default)]
pub struct PendingLaunches(Mutex<Vec<Launch>>);

impl PendingLaunches {
    /// Remembers a launch. Launches without files are dropped: they only
    /// mean "bring the window to the front".
    pub fn push(&self, launch: Launch) {
        if launch.paths.is_empty() {
            return;
        }
        // `lock()` waits until no other thread holds the mutex and returns
        // a guard; the list is reached through the guard, and the mutex is
        // released when the guard goes out of scope at the end of the
        // function. `lock()` fails only if another thread panicked while
        // holding the mutex, which does not happen with code this simple,
        // so `unwrap()` is acceptable here.
        self.0.lock().unwrap().push(launch);
    }

    /// Returns all stored launches and leaves the list empty.
    pub fn take_all(&self) -> Vec<Launch> {
        // `std::mem::take` swaps the list with an empty one and returns the
        // old contents, so nothing is copied. `&mut *guard` reaches through
        // the guard to the `Vec` it protects.
        std::mem::take(&mut *self.0.lock().unwrap())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Parses `args` (without the program name) as if started from /work.
    fn parse(args: &[&str]) -> Launch {
        // Build the Vec<String> that `parse_args` expects, with a program
        // name in front.
        let mut full = vec!["vapisa-pdf-tools".to_string()];
        full.extend(args.iter().map(|arg| arg.to_string()));
        parse_args(&full, Path::new("/work"))
    }

    #[test]
    fn no_arguments_means_open_with_no_files() {
        let launch = parse(&[]);

        assert_eq!(launch.mode, Mode::Open);
        assert!(launch.paths.is_empty());
    }

    #[test]
    fn a_bare_path_means_open() {
        let launch = parse(&["/docs/a.pdf"]);

        assert_eq!(launch.mode, Mode::Open);
        assert_eq!(launch.paths, ["/docs/a.pdf"]);
    }

    #[test]
    fn open_and_merge_flags_set_the_mode() {
        assert_eq!(parse(&["--open", "/docs/a.pdf"]).mode, Mode::Open);
        assert_eq!(parse(&["--merge", "/docs/a.pdf"]).mode, Mode::Merge);
    }

    #[test]
    fn the_flag_may_come_after_the_files() {
        let launch = parse(&["/docs/a.pdf", "/docs/b.pdf", "--merge"]);

        assert_eq!(launch.mode, Mode::Merge);
        assert_eq!(launch.paths, ["/docs/a.pdf", "/docs/b.pdf"]);
    }

    #[test]
    fn keeps_the_order_of_several_files() {
        let launch = parse(&["--merge", "/docs/b.pdf", "/docs/a.pdf", "/docs/c.png"]);

        assert_eq!(launch.paths, ["/docs/b.pdf", "/docs/a.pdf", "/docs/c.png"]);
    }

    #[test]
    fn relative_paths_are_resolved_against_the_working_folder() {
        let launch = parse(&["a.pdf", "sub/b.pdf", "/docs/c.pdf"]);

        // `Path::join` inserts the platform's own separator, so the expected
        // text differs: "/" on macOS and Linux, "\" on Windows.
        // `#[cfg(...)]` on a statement compiles it only on that platform.
        #[cfg(not(target_os = "windows"))]
        let expected = ["/work/a.pdf", "/work/sub/b.pdf", "/docs/c.pdf"];
        #[cfg(target_os = "windows")]
        let expected = [r"/work\a.pdf", r"/work\sub/b.pdf", "/docs/c.pdf"];

        assert_eq!(launch.paths, expected);
    }

    #[test]
    fn unknown_flags_and_empty_arguments_are_ignored() {
        let launch = parse(&["--verbose", "", "/docs/a.pdf", "--"]);

        assert_eq!(launch.mode, Mode::Open);
        assert_eq!(launch.paths, ["/docs/a.pdf"]);
    }

    #[test]
    fn paths_with_spaces_and_non_latin_letters_are_kept_as_they_are() {
        let launch = parse(&["--open", "/docs/Мой отчёт 2026.pdf"]);

        assert_eq!(launch.paths, ["/docs/Мой отчёт 2026.pdf"]);
    }

    // Windows paths are only absolute on Windows, so this test is compiled
    // only there.
    #[cfg(target_os = "windows")]
    #[test]
    fn windows_paths_are_absolute() {
        let launch = parse(&["--merge", r"C:\Users\me\a.pdf", r"\\server\share\b.pdf"]);

        assert_eq!(
            launch.paths,
            [r"C:\Users\me\a.pdf", r"\\server\share\b.pdf"]
        );
    }

    #[test]
    fn serializes_the_way_the_frontend_expects() {
        let launch = Launch {
            mode: Mode::Merge,
            paths: vec!["/docs/a.pdf".to_string()],
        };

        // The frontend relies on these exact field names and values.
        let json = serde_json::to_string(&launch).unwrap();
        assert_eq!(json, r#"{"mode":"merge","paths":["/docs/a.pdf"]}"#);
    }

    #[test]
    fn pending_launches_are_taken_once_and_empty_ones_are_dropped() {
        let pending = PendingLaunches::default();
        pending.push(parse(&["/docs/a.pdf"]));
        pending.push(parse(&[]));
        pending.push(parse(&["--merge", "/docs/b.pdf"]));

        let taken = pending.take_all();

        assert_eq!(taken.len(), 2);
        assert_eq!(taken[0].paths, ["/docs/a.pdf"]);
        assert_eq!(taken[1].mode, Mode::Merge);
        assert!(pending.take_all().is_empty());
    }
}
