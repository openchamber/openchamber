# NSH edits

Got a filled [fix brief](BRIEF.md) as your task? Follow it and skip this file.

`~/projects/openchamber-nsh` is the lead's current Mac checkout of `port/nsh` for reading instructions and source. Keep it read-only. Each agent edits a separate landing copy on the Mac and uses the loop below for builds and tests on the build server, including TypeScript, Rust and engine patches.

**Never use `pkill` or `killall`, on the Mac or on a server.** To end a command of yours, run `~/.openchamber-nsh/loop stop` in its copy: it ends your own `loop` and `land` commands there and on the worker, and nobody else's. End other processes with `kill PID`, with the number you noted when you started them. On 25 December `pkill -f "land engine" -n` ended 18 commands of 17 sessions: macOS takes `-n` after the pattern as a second pattern. A command that somebody ended says `STOPPED by` and who it was.

Leave `~/projects/openchamber`, `main` and `bohdan/dev` untouched. Add no dependencies. Keep `~/.ssh` and every machine's `cleanup-20261218` archives untouched. Publish only through the queue to `port/nsh` when authorized. Ask Bohdan before any external issue, PR or message.

## Make one landing copy per task

```sh
~/.openchamber-nsh/land/land copy my-topic
cd ~/.openchamber-nsh/land/copies/my-topic
```

Choose your own short name. Run each command from the printed folder. A copy without work of its own is removed an hour after its last use if its change landed, otherwise after six; take a new one then. In a new shell, `cd` there again. If you already have a copy, run `~/.openchamber-nsh/loop update` there. It keeps local edits unstaged and saves a backup. Overlapping edits stop the update before any files change. Then run `~/.openchamber-nsh/loop update --marks` in the same copy: only the lines that both sides edited get conflict marks. Put them together and `git add` those files. Don't carry the change to another copy.

When other changes land, your worker folder stays on its base and your commands go on. One line says how many landings you are behind and whether they changed files you edited. After 12 hours without a command, or 15 minutes to 2 hours when the server needs the room, the worker folder is closed, and if its base is gone by then, your next command first moves your edits to a newer one and says so: read your files again then. When the server's disk is short, a copy on an old base moves sooner; one where `loop sh` ran is warned first. Nothing moves by itself while `land finish` or another command works in the copy, or while `land engine` waits for an engine for it. The landing queue merges your change with them. It lands on the comparison you made, and the pair plays again on the branch afterwards. If it differs there three times, the commit at fault is taken back: `land status` says which, with the facts. Then make a new copy, apply your change again and find out what it meets there. Move when you need their work or the line names your files: read any worker-only results with `~/.openchamber-nsh/loop inspect 'COMMAND'`, then run `~/.openchamber-nsh/loop update` to keep that worker folder in an archive for 3 hours without Cargo's output, or whole for 24 if a shell ran there, and resume from the new base with your local edits. Use `~/.openchamber-nsh/loop saved` and `~/.openchamber-nsh/loop inspect ID 'COMMAND'` to return to the old results.

## Reproduce, edit and prove

Run the relevant test and scenario before editing. Pick the actual files for your change. This example checks prompt history:

```sh
~/.openchamber-nsh/loop test tests/app/prompt-history-record.test.ts
~/.openchamber-nsh/loop pair tools/nsh-lab/loop/scenarios/composer.mjs --only recall
```

For how a component looks, `~/.openchamber-nsh/loop compare UNIT` [names every difference from React at once](loop/README.md#compare-a-unit), without a scenario. Fix them all, run it again, then play one pair.

Edit in the copy. **While you work, check looks with `loop compare` and behavior with [`loop probe`](loop/README.md#take-single-steps): it opens both apps once and takes single steps in seconds, also after an edit.** Or name one test file. Do not run tests or checks to prepare the landing: [`land finish`](#land-a-finished-change) makes the full proof once, at the end. Name `packages/ui` tests there with `--test`, it does not choose those itself.

`~/.openchamber-nsh/loop test` runs the own tests of the components you edited. For code that more than five files import it runs the 40 affected files closest to your edit. `--wide` runs every affected one. `--all` runs all NSH tests. You can also name files, including any `packages/ui` tests. Each file runs once, and [a `NEW?` or `UNKNOWN` failure](loop/tests/README.md#a-tip-without-a-record) gets its answer in a later run. `--wide` waits for these answers instead. Check the [report](loop/tests/README.md) for new failures. Until the record of your base is ready, they are compared with the last one before it.

`~/.openchamber-nsh/loop gate` checks types, lint, new comments and file sizes, as the queue does, and `loop lint` only new comments, rules, file sizes, translation keys and the lint of the server, in about 20 s. Both look first, on your Mac and in a second or two, for new comments, other findings of the ratchet and files over 800 lines, and stop there. `loop test`, `types` and `pair` look too and say it, but go on. `land finish` runs both, `submit` runs `loop gate`. `pair` runs the edited code itself. `show` and `view` are optional for interactive inspection. Keep scratch scenarios outside the copy, in their own temporary folder.

Pick the closest scenario in `tools/nsh-lab/loop/scenarios`. If none fits, find the steps with `loop probe`, record the behavior you changed with `note` and save them as [a scenario](loop/README.md#scenarios). Do not play a pair to find out what is on the screen. Use `motion` for anything that moves or responds to hover. Add `--sides react,nsh,tip` to see the unedited tip. A `DIFF` needs investigation. An incomplete comparison gives no proof. Check the pictures and the values, including cases where both apps did the wrong thing.

For Rust, engine patches, fault injection, disposable files, two fixed versions or finding the first broken commit, see the [loop commands](loop/README.md). Report a missing capability to the lead. No private full builds.

## Land a finished change

For lab edits [refresh the inventory](DOCUMENTATION.md#update-the-inventory) before landing. Check wording in context; follow root `AGENTS.md` for review of nontrivial code. Even a docs-only submission requires a completed React and NSH pair in the copy. For instructions alone, use the `recall` example above as a smoke test. Look for `Pair recorded for` and keep the scenario and its pictures until the queue has answered: it keeps a copy of them.

```sh
~/.openchamber-nsh/land/land submit -m "fix(nsh): describe the visible change"
```

**Or take all last steps at once.** When the table of `loop compare` is empty, run this as a background command of your harness (`background: true`) and start the next task in another copy. Never put `&` at its end and never use `nohup`: the harness wakes you when the command ends, and only then.

```sh
~/.openchamber-nsh/land/land finish -m "fix(nsh): describe the visible change" --test tests/ui/button.test.tsx --pair tools/nsh-lab/loop/scenarios/composer.mjs --only recall
```

It looks for a conflict with what has landed, runs `loop lint`, the test (without `--test` those that `loop test` chooses), the checks of `loop gate` and the pair on the same files, the last three at the same time, and submits. After a failure it submits nothing: it breaks off the pair and names what the test and the checks found. Leave `--pair` out if the last pair of this copy still counts. For a merge of `main` use `submit`.

If somebody else lands your change, give `--no-submit` instead of `-m`: the command takes the same steps and stops before the queue. `land finish -m` on the same files then does not run again what passed.

The pair has to play the files that land. A component that the app does not show yet you compare with `loop compare`. If you still put its fixture into `App.tsx` for a look, take it out before `finish` and name a scenario that the app itself can play.

`submit` first makes the checks of `loop gate`, unless this tree passed them already, and refuses a change with a finding. The queue then checks your change together with the others, builds, opens the app in Chrome and pushes. A failed check leaves your edits in place. After any edit, repeat the affected checks.

**Do not wait for the landing.** Run `submit` as a background command too, the same way, and start the next task at once, in another copy. It prints how long the last changes took from this command to the branch, usually minutes, and `land status` shows the same. A change with new Rust takes longer, because it [compiles first](land/README.md#new-rust). The command stays until the queue has answered. Its last line is `LANDED` with the commit, `REFUSED` or, with `--no-submit`, `READY`. Long silence is no failure: `land status my-topic` says which step it is at, or how it ended.

**One pair is enough while the drawing stays the same.** Your last pair counts for the landing if you changed only tests, docs or whole comment lines of TypeScript, JavaScript or Rust after it, for example after a review. Do not repeat it for that. For other edits that do not change what is drawn, such as a rename, a type or a comment behind code, add `--same-drawing "reason"`: the reason and the files go into the commit message. After an edit that does change it, run the pair again. The pair plays on the branch after the landing in any case, and a change whose later edits did change the drawing is [taken back](land/README.md#replays-after-the-landing).

Use `--accept-diff "reason"` only for a verified, expected difference. A closed queue means keep the copy and send the owner its name and evidence.

When you no longer need the current worker folder, `~/.openchamber-nsh/loop close` deletes it, including any worker-only files. Local edits, pins, pictures and archived folders survive it. Archives go when the copy lands or [with age](DOCUMENTATION.md#copy-and-worker-lifetime). `land drop` deletes them and the current worker folder at once. Use `~/.openchamber-nsh/loop update --archive` before closing to save the current folder too. Drop a clean copy with `~/.openchamber-nsh/land/land drop my-topic` from outside it after landing.
