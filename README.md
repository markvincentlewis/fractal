# Fractal

A small reader for academic papers that explains every technical word in them.

Open a PDF or paste in some text, press **Define terms**, then hold Ctrl and point at a word to see what it means. Ctrl-click keeps the popup open. The words inside a popup can be defined the same way, and so on down.

Popups can also elaborate on a term step by step, give an example, or draw a diagram. Tabs, text and definitions can be saved together in one session file (`.fractal`).

The idea behind this application is to utilize the power of LLMs for human conceptualization, and keep focus on primary sources. I found that asking LLMs to summarize concepts removed too much of the human element in learning- the idea here is that you hold control when you need help with a term, and then release control to read the file as normal, so that the help is only there when you want it. 

## Download

| For | File | Size |
|---|---|---|
| Windows 10 and 11 | [Fractal-Windows-setup.exe](https://github.com/markvincentlewis/fractal/releases/latest/download/Fractal-Windows-setup.exe) | 2 MB |
| Macs with Apple chips (M1 and later) | [Fractal-Mac-Apple-chips.dmg](https://github.com/markvincentlewis/fractal/releases/latest/download/Fractal-Mac-Apple-chips.dmg) | 3 MB |
| Macs with Intel chips | [Fractal-Mac-Intel.dmg](https://github.com/markvincentlewis/fractal/releases/latest/download/Fractal-Mac-Intel.dmg) | 3 MB |

On a Mac, drag Fractal into Applications and open it. When the warning appears, go to System Settings, Privacy & Security, scroll down and choose **Open Anyway**. Fractal needs macOS 14.5 or later.

On Windows, if SmartScreen steps in, choose **More info**, then **Run anyway**.

These independent applications will require an LLM model to function. You can connect to Anthropic, ChatGBT, or Google with API Keys. You can also use local LLMs. If you have a simple monthly subscription you might want to consider importing straight into your LLM interface, so that you don't have to pay for API access. 

## Use it inside an interface (avoid API fees)

I built a Claude page which works well with the $20 subscription. [claude/fractal.html](claude/fractal.html) is the whole reader as a single page for [Claude](https://claude.ai). 

To add it, download that file, give it to Claude and ask:

> Make this file into an artifact exactly as it is, without rewriting it. Let the page use the `sample` capability, to ask Claude for definitions, and the `downloads` capability, to save sessions.

The page saves sessions as `.fractal.json`. The app opens those, and the page opens the app's `.fractal` files.

If you post this file into any LLM interface, like ChatGBT, it should be able to generate its own page based off this formulation. If you have an existing subscription to a service this would be choice of use. 

## Models

Fractal works with Claude, OpenAI and compatible services, Gemini, and models running on your own computer through Ollama or LM Studio. You bring your own API key. It is kept in the Mac's Keychain or the Windows Credential Manager, and is sent only to the service it belongs to.

Text you ask Fractal to define is sent to the model you chose. With a model on your own computer, it stays there.

## Building it on a Mac

You need Apple's Command Line Tools (`xcode-select --install`) and [Rust](https://rustup.rs). Then:

```bash
./build-mac.sh
```

This makes `Fractal.app`, about 5 MB, for the kind of Mac it is built on.

## Building it on Windows

You need [Rust](https://rustup.rs) with Microsoft's C++ Build Tools, and [Node](https://nodejs.org). Then, in this folder:

```bash
npx @tauri-apps/cli@2.13.1 build --bundles nsis
```

GitHub also builds and tests all three versions on every push, as set out in `.github/workflows/build.yml`.

## What is where

| Path | What it holds |
|---|---|
| `ui/app.js` | The reader: finding terms, popups, tabs, sessions, settings |
| `ui/bridge.js` | The page's link to the app |
| `ui/session.js` | The session file formats |
| `ui/sample.js` | The sample page and its definitions |
| `src-tauri/src/main.rs` | Window, menus, files, key storage, quitting |
| `src-tauri/src/providers.rs` | Talking to each model service |
| `claude/` | The Claude page, which `ruby claude/build.rb` makes from `ui/` |
| `test/` | Checks that drive the real app against pretend model services |

## Testing

The checks need [Node](https://nodejs.org). A window opens for about half a minute and closes by itself.

```bash
(cd src-tauri && cargo build --profile selftest --features selftest,tauri/custom-protocol)
test/run.sh /tmp/fractal-test node test/data/first-fractal.fractal
```

For the Claude page, run `node test/claude.js` and open the address it prints. The result appears in the tab's title.

## Credits

PDFs are read by [PDF.js](https://mozilla.github.io/pdf.js/) 3.11.174, from Mozilla, under the Apache License 2.0. The app is built with [Tauri](https://tauri.app). [THIRD-PARTY.txt](THIRD-PARTY.txt) lists everything inside it, with licences.
