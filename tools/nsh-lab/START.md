# NSH edits

Use the Mac client for every change, including TypeScript, Rust and engine patches. Keep this checkout and `~/projects/openchamber` untouched. The worker already has the dependencies, native cache, React and disposable projects.

## Make one landing copy per task

```sh
~/.openchamber-nsh/land/land copy my-topic
cd ~/.openchamber-nsh/land/copies/my-topic
```

Choose your own short name. Run each command from the printed folder. In a new shell, `cd` there again. If you already have a copy, run `~/.openchamber-nsh/loop update` there. It keeps the edits unstaged and saves a backup. Overlapping edits stop the update before any files change.

## Reproduce, edit and prove

Run the relevant test and scenario before editing. Pick the actual files for your change. This example checks prompt history:

```sh
~/.openchamber-nsh/loop test tests/composer/prompt-history.test.ts
~/.openchamber-nsh/loop pair tools/nsh-lab/loop/scenarios/composer.mjs --only recall
```

Edit in the copy. Every command sends the current files, including new files and deletions. Repeat the test and pair and run `~/.openchamber-nsh/loop types`. Check each result. `pair` runs the edited code itself. `show` and `view` are optional for interactive inspection. Keep scratch scenarios outside the copy, in their own temporary folder.

Pick the closest scenario in `tools/nsh-lab/loop/scenarios`. If none fits, [write a scenario](loop/README.md#scenarios) that records the behavior you changed with `note`. Use `motion` for anything that moves or responds to hover. Add `--sides react,nsh,tip` to see the unedited tip. A `DIFF` needs investigation. An incomplete comparison gives no proof. Check the pictures and the values, including cases where both apps did the wrong thing.

For Rust, engine patches, fault injection, real disposable files, two fixed versions or finding the first broken commit, see the [loop commands](loop/README.md). Keep all work in the loop. Report a missing capability to its owner. A private build requires a stated reason: `packaging`, `macos-windows`, `phone-apps` or `desktop-shell`.

## Land a finished change

Only when asked, after review and a completed React and NSH pair on the final files:

```sh
~/.openchamber-nsh/land/land submit -m "fix(nsh): describe the visible change"
```

The queue checks, builds, opens the app in Chrome and pushes to `port/nsh`. A failed check leaves your edits in place. After any edit, repeat the affected checks and the pair. Use `--accept-diff "reason"` only for a verified, expected difference. A closed queue means keep the copy and send the owner its name and evidence.

Always finish with `~/.openchamber-nsh/loop close` from the copy. This keeps your local edits, pins and pictures. Drop a clean copy with `~/.openchamber-nsh/land/land drop my-topic` from outside it after landing.
