// `#![...]` is an attribute that applies to the whole crate (this binary).
// `cfg_attr(condition, attribute)` applies the attribute only when the
// condition is true. Here: in release builds (`not(debug_assertions)`) mark
// the program as a Windows GUI app, so Windows does not open a console window
// next to the app window. In debug builds the console stays, so `println!`
// output is visible. On macOS this attribute has no effect.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

// The binary is intentionally tiny: all app code lives in the library crate
// (src/lib.rs, named `vapisa_pdf_tools_lib` in Cargo.toml). `::` is the path
// separator, like `/` in a file path: "function `run` inside that crate".
fn main() {
    vapisa_pdf_tools_lib::run()
}
