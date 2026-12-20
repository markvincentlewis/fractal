# Fractal

A small reader for academic papers that explains every technical word in them.

Open a PDF or paste in some text, press **Define terms**, then hold Ctrl and point at a word to see what it means. Ctrl-click keeps the popup open. The words inside a popup can be defined the same way, and so on down.

Popups can also elaborate on a term step by step, give an example, or draw a diagram. Tabs, text and definitions can be saved together in one session file (`.fractal`).

## Models

Fractal works with Claude, OpenAI and compatible services, Gemini, and models running on your own computer through Ollama or LM Studio. You bring your own API key. It is kept in the Mac's Keychain and is sent only to the service it belongs to.

Text you ask Fractal to define is sent to the model you chose. With a model on your own computer, it stays there.

## Building it on a Mac

You need Apple's Command Line Tools (`xcode-select --install`) and [Rust](https://rustup.rs). Then:

```bash
./build-mac.sh
```

This makes `Fractal.app`, about 5 MB, for the kind of Mac it is built on. It needs macOS 14.5 or later. A Windows version is planned but has not been built yet.

## What is where

| Path | What it holds |
|---|---|
| `ui/app.js` | The reader: finding terms, popups, tabs, sessions, settings |
| `ui/bridge.js` | The page's link to the app, and the session file format |
| `ui/sample.js` | The sample page and its definitions |
| `src-tauri/src/main.rs` | Window, menus, files, key storage, quitting |
| `src-tauri/src/providers.rs` | Talking to each model service |
| `test/` | Checks that drive the real app against pretend model services |

## Testing

The checks need [Node](https://nodejs.org). A window opens for about half a minute and closes by itself.

```bash
(cd src-tauri && cargo build --profile selftest --features selftest,tauri/custom-protocol)
test/run.sh /tmp/fractal-test node
```

Without a session file from the first, Electron-based Fractal as a third argument, the checks on opening one will fail.

## Credits

PDFs are read by [PDF.js](https://mozilla.github.io/pdf.js/) 3.11.174, from Mozilla, under the Apache License 2.0. The app is built with [Tauri](https://tauri.app).
