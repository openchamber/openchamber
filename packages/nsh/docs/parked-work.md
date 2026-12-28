# Parked work

Changes that are written and not on `port/nsh`, as of 28 December 2026. The state comes from `land stale`, the recorded pairs, the notes of their authors, and each patch tried on `70bf7f3067` by Git alone. No parked change was built, tested or compared again for this list.

Each change is saved in `~/.openchamber-nsh/parked/NAME` on the maintainer's Mac: `change.patch`, `base.txt` with its base commit and, where one is left, `scenario/`. Its landing copy may still be in `~/.openchamber-nsh/land/copies/NAME`. To bring one back:

```sh
~/.openchamber-nsh/land/land copy NAME-2 && cd ~/.openchamber-nsh/land/copies/NAME-2
git apply -3 ~/.openchamber-nsh/parked/NAME/change.patch   # leaves conflict marks where it clashes
```

[main-into-port](#main-into-port) is saved in another form. `doc-trial-look` exists only as a copy, so never clean or drop it. `loop` and `land` are the commands of the [`nsh-dev` skill](../../../.agents/skills/nsh-dev/SKILL.md). If a [cut](../../../.agents/skills/nsh-dev/references/landing.md#a-cut) is on, the lead adds the name first.

Update this list in the landing that lands, drops or parks a change. `land stale` shows what is missing here.

## Every parked change, before it lands

1. Bring it back as above, or `loop update` in its copy.
2. Read the diff against what landed since its base.
3. Run its tests and its pair again. Old results do not count for new files.
4. If it is not trivial, one `review-changes` review of the finished diff.
5. The command below. Write `$P` as `~/.openchamber-nsh/parked`, or set it first: `P=~/.openchamber-nsh/parked`.

## Finished on their base

### doc-trial-look

A highlighted line in Files starts at the gutter, 6 px before its text, as in React, and so does an open Git change. The comment card and the edge of the gutter stand where React's do. 4 files, committed in its copy as `26660a0ce1` on `70bf7f3067`.

- Proven on its base: the `editor-line-fill.mjs` pair has no differences, 21 tests in 4 files and `loop gate` passed. `land finish` was never run.
- Left: `loop test --wide` and one review, because `CodeMirrorEditor` is shared. The strip behind an open comment card still starts 6 px late and ends 2 px early: the engine cuts each block to the text area, so that needs an engine patch and can land apart. No test guards the fill, only the scenario. Not looked at: phones, a desktop package, long lines scrolled sideways.

```sh
land finish -m 'fix(nsh): start a highlighted line in Files at the gutter as in React' --test tests/ui/render-file-source-editor.test.tsx tests/ui/code-mirror-editor.test.tsx tests/ui/code-mirror-editor-git-hunks.test.tsx tests/ui/file-position-editor.test.tsx --pair tools/nsh-lab/loop/scenarios/editor-line-fill.mjs
```

In the same landing the row `editor-line-fill-6px` of the [known defects](known-defects-and-differences.md) shrinks to the strip behind the comment card.

### closed-thinking-plain-preview

A closed thinking row shows plain text without Markdown signs. 6 files with Rust, base `e9a6748639`.

- Proven on its base: the pair has no differences on desktop and phone, READY.
- Left: clashes in `mod.rs` and `needs-engine.ts`, and one review of the Rust.

```sh
land finish -m 'fix(nsh): show plain text in a closed thinking row' --pair $P/closed-thinking-plain-preview/scenario/thinking.mjs
```

### one-model-button

The model and agent pickers are one button each on touch screens, and a held finger shows a background command in a tooltip. 5 files, base `05037199cb`.

- Proven on its base: the pair has no differences on a phone and a tablet.
- Left: applies without a clash. It never went through `land finish --no-submit`. A separate picture scenario had one difference.

```sh
land finish -m 'fix(nsh): make the model and agent pickers one button each on touch screens' --pair $P/one-model-button/scenario/touch.mjs
```

## After the main merge

### main-into-port

Main up to version 2.12.1 (`39b3bfa64c`) merged into the port at `84294eb5aa`. About 5,800 files, an open merge without unmerged files, in the copy `main-into-port`.

It has a backup in `~/.openchamber-nsh/parked/main-into-port`: `HEAD` and `MERGE_HEAD` name the two parents, `worktree-vs-head.patch.gz` holds every changed file that Git knows, and `untracked.tgz` six new files. On 28 December these commands gave exactly the files of the copy, in a throwaway clone. If the copy is lost, in a fresh copy:

```sh
B=~/.openchamber-nsh/parked/main-into-port
git checkout --detach "$(cat $B/HEAD)"
git merge --no-commit --no-ff -s ours "$(cat $B/MERGE_HEAD)"
gzip -dc $B/worktree-vs-head.patch.gz | git apply && tar xzf $B/untracked.tgz
```

- Proven on 27 December: the full suite with 18,565 passed and nothing new failing, 15 of 16 start scenarios, all 26 Settings pages, types and the bundle. The sixteenth, `typed-at-start`, also fails on the port without the merge.
- Not run again after the last repair, in Settings > Snippets: the full suite and the start scenarios.
- Left: update to the branch and settle new conflicts. `loop gate` stops at two rule counts, 371 to 376 and 557 to 570. The queue compares a merge with the same merge made by Git alone, so it should accept them. Nobody has tried.
- After it: the screens that changed in main have to be copied from React. The list is `~/.openchamber-nsh/handover/main-catchup-parts.md`, and the state of the merge is `main-catchup-handover.md` beside it.

```sh
loop pair tools/nsh-lab/loop/scenarios/whole.mjs
land submit -m 'chore(nsh): merge main 2.12.1 into the port'
```

Play `start.mjs` before `whole.mjs`: the last pair is the one that counts. `land finish` refuses merges, so the full suite is yours to run. The queue lands a merge alone, with both parents ([how](../../../tools/nsh-lab/land/README.md)).

### shared-page-card

The card of a page, message or plan that an agent wants to share gets its recipients and sends them. On the branch the card in the chat is drawn but not connected. 22 files, base `15f43915f7`. It adds about 31 s to a web package, because the page's script is built with it. Desktop packages do not contain that script yet.

- Proven on its base: the pair has no differences for pages, messages and plans on desktop and phone, READY.
- Left: after `waiting-recipient-actions`, which creates the same file `recipient-time.ts`. Main changed the same screens. Clashes in `DOCUMENTATION.md`, `PageRow.tsx`, `shared-page-card.tsx` and `react.jsonl.xz`: record that one again, never merge it. One review.

```sh
land finish -m 'feat(nsh): connect the card of a shared page to its recipients' --pair $P/shared-page-card/scenario/card.mjs
```

### waiting-recipient-actions

Resend, Cancel, Dismiss and "Use a link", and the times, in the list of pages that wait for an answer. 9 files, base `d962c7f8dc`.

- Proven on its base: the pair has no differences, with Ukrainian and German times.
- Left: applies without a clash today, but main changed the same screens. It goes before `shared-page-card`. `shared-phone-text-sizes` changes the same list for phones.

```sh
land finish -m 'fix(nsh): wire the recipient actions and times of shared pages' --pair $P/waiting-recipient-actions/scenario/actions.mjs
```

## Waits for a decision or a review

| Change | What it does | Waits for | Then |
|---|---|---|---|
| `markdown-link-favicons`, 13 files, engine patch | Site icons beside links in Markdown. The pair had no differences | The maintainer: the names of linked sites go to DuckDuckGo's icon service | Clashes in `view.rs`, `nsh.json`, `series`, `part-text.tsx` and `markdown-renderer-impl.tsx`, one review, then `land finish -m 'feat(nsh): show site icons beside links in Markdown' --pair $P/markdown-link-favicons/scenario/favicons.mjs`. The scenario may not be the last version that was played |
| `undrawn-spacing`, 7 files | React's spacing after a page that cannot be drawn in the chat | The lead: one difference of 1 px has to be accepted or repaired | Clashes in 6 of its 7 files, so writing it again is probably shorter. `land finish -m "fix(nsh): keep React's spacing after a page that cannot be drawn" --pair $P/undrawn-spacing/scenario/page-gap.mjs`. The scenario may not be the last version that was played |
| `editor-ssh-tabs`, 17 files, engine patch | Site icons on the Mac's browser panel tabs | A security review. The questions for it are in `~/.openchamber-nsh/handover/security-open.md`. Never run on a real Mac | A clash in `series`, a trial on a Mac, then `land finish -m 'feat(nsh): show site icons on browser panel tabs' --pair tools/nsh-lab/loop/scenarios/panel-tabs.mjs` |

## Windows browser panel

Parked on 28 December after its only trial. Two patches in `~/.openchamber-nsh/parked`: `win-browser-panel` with the panel on, and `win-browser-panel-off`, the same with it switched off on Windows. `BASE.txt` beside each names its base commit.

- Trial in a Windows package of `ad40496257`: 16 of 30 steps passed. No new window opens, and a refused address shows a blank page. A few failures may be faults of the play. The Mac's panel passed 18 of 18 on the same commit.
- Not proven: isolation inside the app on Windows. Popups were not tested for it at all.
- Left, in this order: find why no new window opens and why a refused address is blank, correct the play, repeat all of it in a Windows package, then land. The details are in `~/.openchamber-nsh/handover/win-browser-panel-handover.md`.
- The patch also holds the fix of `windows-space-localhost` from the [known defects](known-defects-and-differences.md), which does not need the panel.

```sh
land finish -m 'feat(nsh): keep each page of the Windows browser panel apart, switched off' --pair tools/nsh-lab/loop/scenarios/start.mjs
```

## Speed and memory, not proven

None of these may land on its present evidence.

| Change | Idea | State | Next |
|---|---|---|---|
| `start-wasm` | Links the engine parts of the start into the main program instead of 25 side modules | Not built, not measured | Build the compiler with it. A larger main module may delay the first row. Agree with the lead how to time it: the lab has no timing command now |
| `rust-row` | The sidebar row drawn in Rust | Less CPU in the benchmark list. No gain shown while scrolling, and it lacks what the row got since | Measure scrolling on a Mac before any more code |
| `web-layer` | Page elements in place of the canvas | Parts landed, switched off | Take only what the branch lacks. What the landed parts owe: `~/.openchamber-nsh/handover/web-layer-owed.md` |
| `win-names` | Names in the JS engine are built on first use | Its review left two small faults. Never compared with React | Repair both, run the engine tests, read the memory of an extra window |
| `win-zod` | An extra window builds zod's parts on use. Measured: its JS heap fell from 36.6 to 28.5 MB, the first window's rose by 0.7 MB | No engine tests, no review, no reading on a Mac | One reading of an extra window on a Mac |

## Phones, parked by the order of work

| Change | What it does | State |
|---|---|---|
| `shared-phone-text-sizes`, 4 files | Text sizes in the list of sent pages | READY on its base. Clash only in the generated `page-classes.cases.json`: make it again with `bun tools/page-css/generate.mjs` through `loop sh`. `land finish -m 'fix(nsh): match text sizes of sent pages on phones' --pair $P/shared-phone-text-sizes/scenario/sizes.mjs`, after `waiting-recipient-actions` |
| `phone-extension-marks`, 4 files | Extension marks in the phone's chat list | Compared before its last edits. Applies without a clash. The scenario of that pair is gone |
| `w7-phone-task-text`, 10 files | Text sizes in the scheduled task editor | In its last pair the open lists were not read on the NSH side. Clashes in 5 files. It changes the shared `select.tsx` and `date-time.tsx`, so also `loop test --wide` and one review. `$P/w7-phone-task-text/scenario/final.mjs` is what is left of its scenarios |
| `rtl-text-fields`, 2 files | What is left of the direction of Arabic and Hebrew fields | Do not land. The branch solved it another way |

## Owed by the lab

- Revert the compile change `84294eb5aa` together with the next change of the lab's own Rust. It gave no gain.
- A lone Rust change is compiled three times: in the copy, in the queue and for the base. Reusing the first is the largest cut left.

## Safe to drop, after a last look

At least four fifths of each is on the branch by another way: `stale-small-1`, `stale-small-2`, `lab-round-flaky`, `go-to-symbol`, `zoomed-picture-drag`, `phone-camera-capture`, `side-chat-permission-controls`, `win-clicks`. `lab-proof-size` landed as `d99f7d646c`. `lab-oldtree` first has to prove that the stand-in `packages/nsh/scripts/nsh-zod.sh` can go. `w9-engine-tests` landed in part as `19c83405c5`; do not land the rest, a patch of it is kept.
