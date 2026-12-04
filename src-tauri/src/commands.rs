//! Commands that the frontend can call with `invoke("name", { args })`.

// `use` brings a name into scope, like `import` in TypeScript.
use tauri::ipc::Response;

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
    // `std::fs::read` returns `Result<Vec<u8>, std::io::Error>`.
    // `map_err` converts the io::Error into our error type (String), because
    // an error sent to the frontend must be serializable.
    // The `?` operator: if the Result is Err, return it from the function
    // right away; if it is Ok, unwrap the value and continue.
    // `&path` passes a reference (a borrow): `read` only needs to look at the
    // string, so we keep ownership and can still use `path` in the message.
    let bytes = std::fs::read(&path).map_err(|error| format!("{path}: {error}"))?;

    Ok(Response::new(bytes))
}
