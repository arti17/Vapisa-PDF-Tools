//! Commands that the frontend can call with `invoke("name", { args })`.

// `use` brings names into scope, like `import` in TypeScript. The braces
// import several names from one module in a single line.
use std::ffi::OsString;
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::Path;

use tauri::ipc::Response;

// `crate::` is the root of our own crate: this imports from src/cli.rs.
use crate::cli::{Launch, PendingLaunches};

/// Returns the launches the window has not handled yet: the files the app
/// was started with, plus files from later starts that were forwarded to
/// this process. Each launch is returned only once.
///
/// `tauri::State` gives a command access to a value registered with
/// `.manage(...)` in lib.rs. Tauri finds it by its type, `PendingLaunches`.
///
/// This command is not `async`: it only moves a small list, so running it on
/// the main thread is fine. The returned `Vec<Launch>` is converted to a JSON
/// array automatically, because `Launch` implements `Serialize`.
#[tauri::command]
pub fn startup_files(pending: tauri::State<'_, PendingLaunches>) -> Vec<Launch> {
    pending.take_all()
}

/// Returns those of the given paths that already exist on disk.
///
/// The frontend calls this before writing several files at once (Split), so
/// it can ask one question about replacing instead of overwriting silently.
///
/// `Vec<String>` in the arguments is a JSON array of strings on the JS side:
/// `invoke("existing_files", { paths: ["C:/a.pdf", "C:/b.pdf"] })`.
///
/// `async` for the same reason as `read_file`: checking many files on a slow
/// network drive must not freeze the window.
#[tauri::command]
pub async fn existing_files(paths: Vec<String>) -> Vec<String> {
    which_exist(paths)
}

/// The logic of `existing_files`, as a plain function so that tests can call
/// it without Tauri.
fn which_exist(paths: Vec<String>) -> Vec<String> {
    // `into_iter()` consumes the vector and hands out the Strings themselves
    // (not references), so the ones that pass the filter can be returned
    // without copying. `filter` keeps the items for which the closure
    // returns true; `|path| ...` is a closure, Rust's arrow function.
    // `collect()` builds the result; its type comes from the return type.
    paths
        .into_iter()
        .filter(|path| Path::new(path).exists())
        .collect()
}

/// Reads a whole file and returns its raw bytes to the frontend.
///
/// `#[tauri::command]` is an attribute macro: it generates the glue code that
/// lets JavaScript call this function. The argument name `path` becomes the
/// key in the JS call: `invoke("read_file", { path: "C:/a.pdf" })`.
///
/// Why `async`: Tauri runs non-async commands on the main (UI) thread, so
/// reading a big file there would freeze the window. Async commands run on a
/// background thread pool instead.
///
/// Why `Response` and not `Vec<u8>`: a plain `Vec<u8>` would be serialized as
/// a JSON array of numbers ("[37,80,68,70,...]"), which is slow and several
/// times bigger than the file. `Response` sends the bytes as-is and JS
/// receives an `ArrayBuffer`.
///
/// The return type `Result<Response, String>` means "either Ok(bytes) or
/// Err(message)". On the JS side Ok resolves the promise, Err rejects it.
#[tauri::command]
pub async fn read_file(path: String) -> Result<Response, String> {
    // `fs::read` returns `Result<Vec<u8>, std::io::Error>`.
    // `map_err` converts the io::Error into our error type (String), because
    // an error sent to the frontend must be serializable.
    // The `?` operator: if the Result is Err, return it from the function
    // right away; if it is Ok, unwrap the value and continue.
    // `&path` passes a reference (a borrow): `read` only needs to look at the
    // string, so we keep ownership and can still use `path` in the message.
    let bytes = fs::read(&path).map_err(|error| format!("{path}: {error}"))?;

    Ok(Response::new(bytes))
}

/// Name of the request header that carries the target path for `write_file`.
const PATH_HEADER: &str = "x-file-path";

/// Writes the request body to a file, replacing it if it exists.
///
/// Usually command arguments travel as JSON. A PDF sent that way would become
/// a huge array of numbers, so this command takes the low-level
/// `tauri::ipc::Request` instead: the file bytes are the raw request body and
/// the path travels in a header. On the JS side:
/// `invoke("write_file", bytes, { headers: { "x-file-path": ... } })`.
///
/// `Request<'_>` has a lifetime parameter: it only borrows the body and the
/// headers from Tauri, it does not own them. `'_` asks the compiler to work
/// out how long that borrow lives.
///
/// `Result<(), String>`: `()` is the "unit" type, Rust's way to say "no
/// value". Success carries nothing, failure carries a message.
#[tauri::command]
pub async fn write_file(request: tauri::ipc::Request<'_>) -> Result<(), String> {
    // `let ... else` is pattern matching with an escape hatch: if the body is
    // the `Raw` variant, bind its bytes to `bytes`; otherwise run the `else`
    // block, which must leave the function.
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("write_file expects the file bytes as a raw request body".to_string());
    };

    // Each step below returns Option or Result. `ok_or` turns "None" into an
    // error, `map_err` rewrites an error, and `?` returns early on failure.
    let header = request
        .headers()
        .get(PATH_HEADER)
        .ok_or(format!("missing {PATH_HEADER} header"))?
        .to_str()
        .map_err(|error| format!("invalid {PATH_HEADER} header: {error}"))?;
    // HTTP headers are ASCII only, but paths may contain any characters
    // (for example Cyrillic), so the frontend percent-encodes the path
    // ("%D0%BF...") and it is decoded back here.
    let path = percent_encoding::percent_decode_str(header)
        .decode_utf8()
        .map_err(|error| format!("invalid {PATH_HEADER} header: {error}"))?;

    // `&*path` converts the decoded text (a `Cow<str>`) into a plain `&str`,
    // and `Path::new` views that string as a file path without copying it.
    write_atomically(Path::new(&*path), bytes).map_err(|error| format!("{path}: {error}"))
}

/// Writes `bytes` to `path` so that the file is never left half-written.
///
/// The data goes to a temporary file in the same folder first and is then
/// renamed over the target. A rename within one folder is atomic: other
/// programs see either the complete old file or the complete new one. If
/// anything fails (disk full, no permission, target locked by another
/// program), the original file is untouched.
///
/// `&Path` and `&[u8]` are borrowed views: this function only reads the path
/// and the bytes, the caller keeps owning them.
fn write_atomically(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let file_name = path
        .file_name()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "path has no file name"))?;

    // ".report.pdf.1234.tmp" next to the target. The process id keeps two
    // running copies of the app from using the same temporary file.
    let mut temp_name = OsString::from(".");
    temp_name.push(file_name);
    temp_name.push(format!(".{}.tmp", std::process::id()));
    // `with_file_name` returns a new path with the last component replaced.
    let temp_path = path.with_file_name(temp_name);

    // A closure (`|| { ... }`) called right away: it groups the steps that
    // can fail, so one `if` below can clean up after any of them.
    let result = (|| {
        let mut file = File::create(&temp_path)?;
        file.write_all(bytes)?;
        // Ask the OS to really put the data on disk before the rename.
        file.sync_all()?;
        // A file is closed when its variable goes out of scope; `drop` ends
        // that scope now. On Windows a file must be closed before it can be
        // renamed.
        drop(file);
        // Replaces the target if it exists, on Windows too.
        fs::rename(&temp_path, path)
    })();

    if result.is_err() {
        // Best effort: the temporary file may not even exist. `let _ =`
        // says "I am ignoring this Result on purpose".
        let _ = fs::remove_file(&temp_path);
    }
    result
}

// `#[cfg(test)]`: this module is compiled only for `cargo test`.
#[cfg(test)]
mod tests {
    // `super::*` imports everything from the parent module (this file).
    use super::*;
    use std::path::PathBuf;

    /// Creates an empty folder for one test inside the system temp folder.
    fn test_dir(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("vapisa-pdf-tools-{}-{name}", std::process::id()));
        // Leftovers from an earlier run, if any.
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// Names of all entries in a folder, sorted.
    fn entries(dir: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }

    #[test]
    fn reports_only_the_paths_that_exist() {
        let dir = test_dir("exists");
        let present = dir.join("present.pdf");
        let missing = dir.join("missing.pdf");
        fs::write(&present, b"x").unwrap();

        // `to_string_lossy` turns a path into text; `into_owned` makes it a
        // String we own.
        let as_text = |path: &PathBuf| path.to_string_lossy().into_owned();
        let found = which_exist(vec![as_text(&present), as_text(&missing)]);

        assert_eq!(found, vec![as_text(&present)]);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn reports_nothing_for_an_empty_list() {
        assert!(which_exist(Vec::new()).is_empty());
    }

    #[test]
    fn writes_a_new_file() {
        let dir = test_dir("new");
        let path = dir.join("Отчёт 2026.pdf");

        write_atomically(&path, b"%PDF-new").unwrap();

        assert_eq!(fs::read(&path).unwrap(), b"%PDF-new");
        // No temporary file is left behind.
        assert_eq!(entries(&dir), ["Отчёт 2026.pdf"]);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn replaces_an_existing_file() {
        let dir = test_dir("replace");
        let path = dir.join("report.pdf");
        fs::write(&path, b"old and much longer content").unwrap();

        write_atomically(&path, b"new").unwrap();

        assert_eq!(fs::read(&path).unwrap(), b"new");
        assert_eq!(entries(&dir), ["report.pdf"]);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn keeps_the_target_and_leaves_no_temp_file_when_the_rename_fails() {
        let dir = test_dir("fail");
        // A non-empty folder in place of the target: a file cannot be renamed
        // over it, so the last step fails after the temp file was written.
        let path = dir.join("report.pdf");
        fs::create_dir(&path).unwrap();
        fs::write(path.join("inside.txt"), b"keep me").unwrap();

        let result = write_atomically(&path, b"new");

        assert!(result.is_err());
        assert_eq!(entries(&dir), ["report.pdf"]);
        assert_eq!(fs::read(path.join("inside.txt")).unwrap(), b"keep me");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn fails_when_the_folder_does_not_exist() {
        let dir = test_dir("missing");

        let result = write_atomically(&dir.join("no-such-folder").join("report.pdf"), b"new");

        assert!(result.is_err());
        assert!(entries(&dir).is_empty());
        fs::remove_dir_all(&dir).unwrap();
    }
}
