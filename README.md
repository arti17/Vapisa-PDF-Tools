# Vapisa PDF Tools

A small desktop app for Windows 10 and 11 that edits PDFs at the page level, the way Preview
does on a Mac: delete, extract, reorder and rotate pages, merge files, and turn images into a
PDF. It also adds itself to the Explorer right-click menu.

Everything happens on your computer. Files are never uploaded anywhere.

## Features

- Open a PDF with the Open button, by dropping it into the window, or from Explorer
- Page thumbnails with selection: click, Ctrl+click, Shift+click, Ctrl+A
- Adjustable thumbnail size
- Large page preview with zoom: double-click a page or press Space
- Right-click menu on pages
- Delete and rotate the selected pages
- Reorder pages by dragging, one page or a whole selection at once
- Add other PDFs and JPG/PNG images after the selected page or at the end
- Build a new PDF from several images (each image becomes an A4 page)
- Extract the selected pages into a new PDF
- Split a document into several files: every page, every N pages, or by page ranges
- Insert blank pages
- Save and Save as, with undo and redo for every edit

### Explorer integration

The installer adds these for the current user, without administrator rights:

| Where                         | Item                                              |
| ----------------------------- | ------------------------------------------------- |
| Right-click on a PDF          | Open in Vapisa PDF Tools, Merge into PDF          |
| Right-click on JPG/PNG images | Images to PDF                                     |
| Send to                       | Vapisa PDF Tools                                  |
| Open with                     | Vapisa PDF Tools (the default app is not changed) |

On Windows 11 the right-click items are under "Show more options". Selecting several files and
choosing Merge into PDF or Images to PDF opens them as one new document.

### Keyboard shortcuts

| Action              | Keys                  |
| ------------------- | --------------------- |
| Open                | Ctrl+O                |
| Save / Save as      | Ctrl+S / Ctrl+Shift+S |
| Undo / Redo         | Ctrl+Z / Ctrl+Y       |
| Rotate left / right | Ctrl+L / Ctrl+R       |
| Delete pages        | Del                   |
| Select all          | Ctrl+A                |
| Clear selection     | Esc                   |
| Preview a page      | Space or double-click |
| About               | F1                    |

In the preview: Left / Right change the page, Ctrl+wheel and Ctrl+Plus / Ctrl+Minus zoom,
Ctrl+0 fits the page, Esc or Space closes.

## Good to know

- Saving copies the pages into a new PDF. Bookmarks, form fields and links between pages are
  not kept.
- Password-protected PDFs and PDFs protected against changes cannot be opened.
- Supported files: PDF, JPG and PNG.

## Install

Download the latest `..._x64-setup.exe` from the
[Releases](https://github.com/arti17/Vapisa-PDF-Tools/releases/latest) page and run it. The app
installs for the current user and does not need administrator rights.

The app checks for a new version when it starts and offers to update itself. You can also check
by hand in the About window (F1).

The installer is not code-signed, so Windows SmartScreen shows a warning the first time:
choose "More info", then "Run anyway".

## Build from source

Requirements:

- [Node.js](https://nodejs.org) LTS
- [Rust](https://rustup.rs)
- On Windows: Visual Studio Build Tools with "Desktop development with C++"
- On macOS (development only): Xcode Command Line Tools

```sh
npm ci
npm run tauri dev      # run the app in development mode
npm run tauri build    # build the installer (on Windows)
```

The installer is written to `src-tauri/target/release/bundle/nsis/`.

Other commands:

```sh
npm run lint           # ESLint and type check
npm run test           # frontend unit tests
cd src-tauri
cargo clippy           # Rust lints
cargo test             # Rust unit tests
```

After installing on Windows, `scripts/check-windows-integration.ps1` checks that the Explorer
entries are in place; run it with `-Removed` after uninstalling to check that nothing is left.

## How it works

- Built with [Tauri 2](https://tauri.app), Vue 3 and TypeScript.
- All PDF work is done in the frontend: [PDF.js](https://mozilla.github.io/pdf.js/) renders the
  thumbnails and [pdf-lib](https://github.com/cantoo-scribe/pdf-lib) builds the saved file.
- The Rust side only reads and writes files, shows dialogs, parses command line arguments and
  keeps the app to a single window.
- A document is a list of references to pages of the source files. Edits change only that list;
  the real PDF is built when you save, and the source files are never modified in place.
- Files are saved to a temporary file in the same folder first and then renamed over the target.

```
src/                 Vue app
  components/        toolbar, page grid, thumbnails, preview, About window
  stores/            document state, selection, undo and redo
  pdf/               rendering, building PDFs, images to pages
  i18n/en.json       all interface text
src-tauri/           Rust shell
  src/               commands, command line arguments
  windows/hooks.nsi  Explorer integration written by the installer
```
