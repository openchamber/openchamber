# Desktop packages

A package is the NSH app with its own server from the same commit. Only the machine's owner builds and clicks there ([Machines](machines.md)). Others send the owner a commit and the exact question. The details of each step are in `packages/nsh/DESKTOP.md`, sections *The macOS test app* and *The Windows test app*.

| | Mac | Windows | Linux |
|---|---|---|---|
| Script, from a clean checkout on that machine | `node packages/nsh/tools/desktop/package-macos.mjs --out NEW_FOLDER` | `node packages/nsh/tools/desktop/package-windows.mjs --out NEW_FOLDER` | none |
| Quick | 84 s, about 200 s the first time in a checkout | 5 min unchanged, 10 with an engine patch, about 30 after changed Cargo features | |
| Full | 5 to 8 min | 1 h 15 min to 2 h | |
| State | Built and clicked through | Starts and passes the click-through except dictation. No installer | Never built or run, and no machine for it |

## Quick or full

`--quick` compiles only the engine parts that changed and skips link-time optimization. Use it when clicks alone judge the result. Times, sizes and a package that somebody keeps need the full one. `build.json` in the result says `"quick": true`, the commit and the seconds of each step.

- The server and its web pages are reused by a hash of their sources, so a commit that touches only `packages/nsh` builds the app alone.
- **Each home keeps one server.** Quick and full use different ones, and building a new one deletes the other. On Windows a quick package between two full ones can therefore cost the next full one the long server build. Ask before you make one there.
- Any change under `patches/nsh` compiles the patched engine crates again. Collect pending patches for one full build per machine.
- One build at a time in a home. Uncommitted changes switch the reuse off.

## The terminal's library

The app needs the pinned Ghostty library. The packagers check it first and stop when it is missing or not the one in `packages/nsh/ext/ghostty-term/archives.lock`. Leave `--allow-builtin-terminal` out: it packages a simpler terminal, and what you then see of the terminal is not the product.

It belongs at `$OPENCHAMBER_NSH_HOME/ghostty/83fb95624b04/TARGET/libghostty-vt.a`, on Windows `ghostty-vt-static.lib`. The build server keeps the ones for Apple silicon, Linux x64 and Windows x64 in `~/oc-workers/nsh-land/ghostty`, each named by its SHA-256. A rebuild gives other bytes and needs a new row in `archives.lock`, so keep these files. [Where each came from](../../../../packages/nsh/DOCUMENTATION.md#building-and-installing-the-archives).

## Click through a package

In `packages/nsh/tools/desktop`, all with `--app APP`:

| Script | What it plays |
|---|---|
| `seed-profile.mjs --profile DIR` | Makes a profile with sample chats. Run it first |
| `smoke.mjs --profile DIR --out DIR` | Start, chats, files, scroll, send, Settings, Mini Chat, quit and start again. `--no-model` without a provider key, `--close-to-tray` for that setting |
| `server-switch.mjs --out DIR`, `ssh-switch.mjs --out DIR` | Moving between servers, and over SSH. Any cookie or credential at the wrong server is a failure for the lead at once |
| `browser-panel.mjs --out DIR` | The browser panel |
| `stop.mjs APP` | Ends what still runs from that app. It takes the path alone |

Look at the pictures as well as `verdict.json`. For a small delta play only the steps it can reach.

Give a package a home and a data folder of its own. Opened without them it starts on the real profile of whoever owns the machine.

`batch.mjs --commit REF [--quick] [--build-only | --click-only]`, run on the maintainer's Mac, does package, seed and smoke on the shared Mac. `--help` lists the rest. The owner's further replay scripts are named in [Machines](machines.md).

## What the scripts cannot show

A person has to try these. Name each one as unproven in your report:

- the system's keyboard layout, dead keys and input methods: the driver sends finished characters
- the real microphone. On Windows no dictation step works at all
- dragging or copying a file from Finder
- how the caret rounds on a screen that is not Retina
- hover on the Mac, where the real pointer wins at the next redraw unless the step loads the owner's pointer helper
