# core, engine, js, desktop platforms: Let native code read the files of a user's paste, once

An input's `onPaste` gives local files copied in a file manager (Finder, Explorer, a Linux file manager) as `file:` URLs only, and JS cannot read a path. An app that wants such a paste to attach the files, as it attaches a drop's, has to read them in its own Rust. A function that reads whatever URLs JS hands it, though, reads any file JS can name; checking the URLs against `Clipboard.readFiles` narrows that to what is on the clipboard, but still lets JS read a copied file at any time, with no paste at all, and JS can cause a paste itself (`Menu.perform("paste")`).

The engine is the one place that sees every paste the platform delivers (`EventKind::Paste`), and the platforms know which pastes the app asked for. What native code lacks is a way to ask which files the user's last paste carried.

This adds:

- `PasteEvent::app_performed` (core): the app performed this paste, not the user. Not given to JS.
- `nsh_core::paste_grant` (core):
  - `perform_as_app(app, f)` and `app_performing()` (doc-hidden): a thread-local flag the platforms set around `DesktopCommand::PerformMenuRole`, and read into `app_performed` as they read a paste. Nested calls keep an outer `true`; the flag is restored when `f` returns or unwinds.
  - `record_paste(&PasteEvent)` (doc-hidden): the engine records the `file:` URLs of each paste as it dispatches it, after `limit_paste`, replacing the previous record. A paste without files, or one the app performed, clears it.
  - `take_pasted_files(requested) -> Vec<String>`: of `requested`, the URLs the last user's paste carried, each once, in `requested`'s order. The record is consumed by the call whatever it returns, and gives nothing once it is older than `PASTE_GRANT_TTL` (5 seconds, on `crate::time`'s clock, so a test clock moves it).
- The desktop platforms mark the pastes `PerformMenuRole` causes (below).
- `nsh-js`'s `Host` no longer lets JS read an app-performed paste's files: `grant_user_files` (`host.rs`), which it calls before `onPaste` and which opens the pasted paths to `fs/promises` for the VM's run (`nsh_core::runtime::grant_user_files`, `runtime/fs.rs`) even without declared `fs` permissions, skips a paste with `app_performed`. A user's paste and a drop grant as before.

Native code reading a paste's files calls `take_pasted_files` with the URL list JS passes it and reads only what comes back: a list JS made up, a read with no paste before it, a paste JS caused, a second read of the same paste, or a read seconds later gets nothing. Nothing changes for an app that does not call it. No JS API is added, so there are no declarations.

An app tells a patched engine from an older one at build time: the patch adds the module, so the app's crate gates its use behind a Cargo feature (OpenChamber's `openchamber-native` has `paste-grant`) and, without it, keeps telling the user to attach copied files with the picker.

## Routes from JS into a paste, covered

Every way JS reaches an input's paste handling goes through `DesktopCommand::PerformMenuRole` (TS `Menu.perform`, `nsh-js/src/desktop.rs`; Rust `perform_menu_role`, `nsh-core/src/element/desktop.rs`). Each desktop platform handles it inside `perform_as_app(true, ..)`, and its paste reader copies the flag into the event:

- macOS: `chrome.rs` `perform` sends `paste:` with `NSApplication::sendAction_to_from`, which runs the first responder's `paste:` / `pasteAsPlainText:` (`TextArea` and `FieldEditor` in `text_input.rs`) synchronously, so `pasting` reads the flag set.
- Windows: `chrome.rs` `choose` sends a synthetic Ctrl+V through `input::key`, which reaches `text_input::key` and `paste` synchronously; `paste` reads the flag. (`selectable_view::menu_role` handles read-only text and makes no paste event.)
- Linux: `chrome.rs` `choose` defers the edit roles to an idle callback; it takes the flag when the command comes and runs the callback inside `perform_as_app` with it. There `keymap::menu_command` or `activate_action("clipboard.paste")` emits `paste-clipboard` synchronously, and `pasting` takes the flag before the clipboard's asynchronous read.
- Web, iOS, Android: `Menu.perform` does nothing off the desktop, and their clipboards give no file URLs.

Both grants follow the same provenance: the engine's one-shot record (`paste_grant`) and the VM's lasting `fs/promises` access to the pasted paths (`nsh-js` `grant_user_files`) are made only for a paste whose `app_performed` is false.

Routes that make no paste event: `InputRef.insertText` / `setText` (`Command::InsertText`), `Clipboard.write*`, `keymap` bindings (they call the app's handlers, not the input's paste).

Not reachable from JS, and left recording as the user's paste: the dev agents' paste (`agent.rs` on each platform) and `nsh test`'s `app.paste`, driven from outside the app.

A paste chosen by the user from an app-drawn `MenuBar` (`nsh-base`) also goes through `perform_menu_role`, so it is marked as the app's and grants nothing: the safe side, since the engine cannot tell it from the app's own call. The system menu bar, context menus and keyboard shortcuts are the user's.

## Before submitting, verify

- On macOS, Windows and Linux, a paste of files copied in the file manager into an `Input` with an `onPaste` listener, by the keyboard shortcut, the menu bar's Paste and the context menu's Paste, records exactly the event's `uris`, and `take_pasted_files` with that list returns it once, then nothing.
- `Menu.perform("paste")` from JS with files on the clipboard reaches `onPaste` with their `uris` as before, `take_pasted_files` returns nothing, and `fs/promises` `readFile` of those paths is refused as before the paste; on Linux also when the idle callback runs after a user's paste.
- After a user's paste of the same files, `readFile` of their exact paths succeeds, as before this patch.
- A paste of text or an image only (no `uris`) clears an earlier record.
- `nsh test`'s simulated paste (`app.paste`) still records, so an app's tests can exercise it.
- With several windows, a paste in one replaces the record of a paste in another (one record per process is enough: a person pastes in one place at a time).
- `crate::time::now` is the engine thread's clock; a native function called from JS runs on that thread, so the TTL compares times on one clock.
