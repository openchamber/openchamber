# The composer on Windows: what NSH 0.9.0 does, and the risks

Read from the NSH source at `v0.9.0` (`crates/nsh-platform-windows/src/text_input.rs`, `richedit.rs`, `keymap.rs`,
`docs/dev/windows.md`) and the NSH tracker. Nothing here was run on Windows.

## How an `Input` edits on Windows

A multiline `Input` is a windowless RichEdit (msftedit's `ITextServices2` on NSH's `ITextHost2`), drawn with
`TxDrawD2D` into the window's Direct2D target. Input methods come through Text Services Framework with
`SES_USECTF`; the IME is attached to the window only while an editable field has the focus
(`ImmAssociateContextEx`, #3026). `IMF_IMEALWAYSSENDNOTIFY` makes RichEdit send `EN_CHANGE`/`EN_SELCHANGE` during a
composition, which NSH turns into `onCompositionChange`. Keys an IME takes arrive as `VK_PROCESSKEY` and never fire
`keymap` bindings (`keymap.rs`), so the composer's Up/Down/Enter/Tab bindings for the suggestion list cannot steal
a candidate key. Undo is RichEdit's multilevel undo; `insertText` is one undo step; paste goes through `onPaste`
(text, HTML, a clipboard image as a file, Explorer's files as `uris`) and then `EM_REPLACESEL`. Dictation (Win+H),
the emoji panel (Win+.) and the touch keyboard are TSF clients of the same field.

## Risks, most likely first

| # | Risk | Evidence | What the composer does about it |
|---|---|---|---|
| 1 | `onChange` carries only committed text during a composition (macOS carries the marked text too). A Send while composing would send without the word being composed; `commitComposition()` with a value set during the composition cancels the composition (`CPS_CANCEL`) instead of committing it | Forms guide, *Input methods*; `text_input.rs` `commit_composition` picks `CPS_CANCEL` when a JS value is pending | `Composer` never sets the value while composing on Send: it calls `commitComposition()` first and sends on the composition's end (300 ms fallback). Needs a run with Microsoft Pinyin and the Japanese IME |
| 2 | TSF through `SES_USECTF` only: `TXTBIT_ADVANCEDINPUT`, the path Office uses for the modern TSF features, aborts msftedit in NSH's host. Win11's newer IME features and reconversion may behave like an older RichEdit | `docs/dev/windows.md` *Text inputs*: "`TXTBIT_ADVANCEDINPUT` aborts msftedit" | None possible in the app; an NSH issue if a run shows a gap |
| 3 | IME commits arrived only with the next key (fixed before 0.9.0, #1985 / 60c5e9a68); the fix depends on notes being drained after TSF edit sessions outside the field's own messages, a path that has regressed before | NSH issue #1985, commits 60c5e9a68, f5b0524cc "harden IME/backend switches" | The IME tests in `tests/ui/composer.ime.test.tsx` cannot run on Windows (the probe drives AppKit); a Windows run needs a person with Microsoft Pinyin |
| 4 | One paragraph direction for the whole field: `PFM_RTLPARA` follows the app's layout direction, so a Hebrew or Arabic line typed into an English UI keeps a left-to-right base. macOS gives each paragraph its natural direction; the React composer gives each line its majority direction | `text_input.rs` paragraph format, `wEffects = if config.rtl { 1 } else { 0 }` | Gap. Fix belongs in NSH: per-paragraph `PFM_RTLPARA` from the paragraph's first strong character, as `nsh-platform-macos` `natural_rtl` does for labels |
| 5 | `commitComposition` and the end of a composition go through IMM32 (`ImmNotifyIME`) while input arrives through TSF; TSF-only IMEs rely on the IMM32 compatibility layer for it | `text_input.rs` `notify_composition` | Covered by the same manual run as #1 |
| 6 | Every change reads the whole text (`committed_text`, `TxGetText`) and compares it with the last one: O(length) per key on the UI thread. With a 50k prompt that is two 100 KB copies per key; likely well under a millisecond, unmeasured | `text_input.rs` `report_text` | Measure with the latency test's method once a Windows host can run it |
| 7 | A file dropped on the field: before 0.7.x the Win32 backend registered no OLE drop target at all (#3395); fixed in 3cb17ac24. The drop on the field goes through NSH's window-level target, not RichEdit's own OLE embedding | NSH issue #3395 | `onFileDrop` sits on the composer box, as on macOS |
| 8 | Spell checking (`IMF_SPELLCHECKING`) and touch keyboard prediction follow `autoCorrect`. React keeps autocorrect on for Windows so its text suggestions can replace a half-typed word (`composer/DOCUMENTATION.md`, *Why Windows keeps autocorrect on*); RichEdit with `IMF_TKBPREDICTION` is the native path for those suggestions, untested. With a Ukrainian keyboard RichEdit's spelling also rewrote words (`word` to `Word`); `patches/nsh/windows-spelling-keeps-text.md` stops that and keeps the marks | `text_input.rs` lang options | `Composer` turns `autoCorrect` on for Windows, iOS and Android and off on macOS and Linux, as `composerAutoCorrect` does |
| 9 | `nsh test --target windows` has `app.paste` only headless, macOS, iOS and the web: pastes can only be checked by hand on Windows | testing docs, `paste` step | Manual |
