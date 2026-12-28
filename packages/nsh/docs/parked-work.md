# Parked work

Changes that are written and not on `port/nsh`, as of 28 December 2026. The state comes from `land stale`, the recorded pairs and the notes of their authors. Nothing was run again for this list.

**The only full original of each change is the uncommitted tree of its landing copy**, `~/.openchamber-nsh/land/copies/NAME` on the maintainer's Mac. Never reset, clean or drop such a copy. A second copy as a patch is `~/.openchamber-nsh/archive/parked-copies/NAME.patch.gz`; its first line names the base. To bring one back, in a fresh copy from `land copy`:

```sh
gzip -dc ~/.openchamber-nsh/archive/parked-copies/NAME.patch.gz | tail -n +2 | git apply -3
```

`main-into-port` has no patch, because it is too large. `loop` and `land` are the commands of the [`nsh-dev` skill](../../../.agents/skills/nsh-dev/SKILL.md). If a [cut](../../../.agents/skills/nsh-dev/references/landing.md#a-cut) is on, the lead adds the name first.

Update this list in the landing that lands, drops or parks a change. `land stale` shows what is missing here.

## Every parked change, before it lands

1. `loop update` in its copy.
2. Read the diff against what landed since its base.
3. Run its tests and its pair again. Old results do not count for new files.
4. If it is not trivial, one `review-changes` review of the finished diff.
5. The command below. `S` is `~/.openchamber-nsh/archive/parked-scenarios`.

## Ready, in this order

### interface-size-px-boxes-3

Boxes, gaps and lists grow with Interface font size, as in React. 254 files, base `89761d1397`.

- Proven on its base: the `interface-size.mjs` pair has no differences, its tests passed, `land finish --no-submit` said READY.
- Left: the update and a recheck. A review scenario at 100% and 130% still had one difference before the last pair; look at it. The permission card's height limit follows the window at 100% too.

```sh
land finish -m 'fix(nsh): let boxes, gaps and lists grow with Interface font size as in React' --pair tools/nsh-lab/loop/scenarios/interface-size.mjs
```

### raw-html-picture-gap

Gaps around pictures written as HTML in Markdown match React. 7 files with an engine patch, base `77dc576b54`. It goes right after the one above.

- Proven on its base: the pair has no differences, READY.
- Left: a review found that images split by blank lines, and images in footnotes, add 10.4 px. Repair that first. `split.mjs` and `readme.mjs` beside the scenario may show it.

```sh
land finish -m 'fix(nsh): keep the gaps around HTML pictures in Markdown as in React' --pair S/raw-html-picture-gap/document-pictures.mjs
```

### closed-thinking-plain-preview

A closed thinking row shows plain text without Markdown signs. 6 files with Rust, base `e9a6748639`.

- Proven on its base: the pair has no differences on desktop and phone, READY.
- Left: only the steps for every change.

```sh
land finish -m 'fix(nsh): show plain text in a closed thinking row' --pair S/closed-thinking-plain-preview/thinking.mjs
```

### one-model-button

The model and agent pickers are one button each on touch screens, and a held finger shows a background command in a tooltip. 5 files, base `05037199cb`.

- Proven on its base: the pair has no differences on a phone and a tablet.
- Left: it never went through `land finish --no-submit`. A separate picture scenario had one difference.

```sh
land finish -m 'fix(nsh): make the model and agent pickers one button each on touch screens' --pair S/one-model-button/touch.mjs
```

## After the main merge

### main-into-port

Main up to version 2.12.1 (`39b3bfa64c`) merged into the port at `84294eb5aa`. About 5,800 files, an open merge without unmerged files.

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
- Left: move it onto the merge. Main changed the same screens. `waiting-recipient-actions` creates the same file `recipient-time.ts`, so land one and update the other.

```sh
land finish -m 'feat(nsh): connect the card of a shared page to its recipients' --pair S/shared-page-card/card.mjs
```

### waiting-recipient-actions

Resend, Cancel, Dismiss and "Use a link", and the times, in the list of pages that wait for an answer. 9 files, base `d962c7f8dc`.

- Proven on its base: the pair has no differences, with Ukrainian and German times.
- Left: the same as above. `shared-phone-text-sizes` changes the same list for phones.

```sh
land finish -m 'fix(nsh): wire the recipient actions and times of shared pages' --pair S/waiting-recipient-actions/actions.mjs
```

## Waits for a decision or a review

| Change | What it does | Waits for | Then |
|---|---|---|---|
| `markdown-link-favicons`, 13 files, engine patch | Site icons beside links in Markdown. The pair had no differences | The maintainer: the names of linked sites go to DuckDuckGo's icon service | Its scenario is gone. Write a new one, then `land finish -m 'feat(nsh): show site icons beside links in Markdown' --pair NEW` |
| `undrawn-spacing`, 7 files | React's spacing after a page that cannot be drawn in the chat | The lead: one difference of 1 px has to be accepted or repaired | Its scenario is gone too. `land finish -m "fix(nsh): keep React's spacing after a page that cannot be drawn" --pair NEW` |
| `editor-ssh-tabs`, 17 files, engine patch | Site icons on the Mac's browser panel tabs | A security review. The questions for it are in `~/.openchamber-nsh/handover/security-open.md`. Never run on a real Mac | `land finish -m 'feat(nsh): show site icons on browser panel tabs' --pair tools/nsh-lab/loop/scenarios/panel-tabs.mjs`, then a look on a Mac |

## Windows browser panel

Two copies, `win-browser-panel` (engine patches, app side, probe) and `win-browser-play` (the play that proves isolation). They were still being edited on 28 December, so ask the lead who has them.

- Proven: the rules of isolation in a separate probe on Windows, by review of the code, and the Windows compile check.
- Not proven: neither the engine patches nor the play has run inside the app on Windows.
- Left, in this order: a trial package with the panel on, the play on it, a look at the Mac's panel, then landing with the panel off, and last the switch. The whole order is `~/.openchamber-nsh/handover/win-browser-panel-handover.md`.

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
| `shared-phone-text-sizes`, 4 files | Text sizes in the list of sent pages | READY on its base. `land finish -m 'fix(nsh): match text sizes of sent pages on phones' --pair S/shared-phone-text-sizes/sizes.mjs`, after `waiting-recipient-actions` |
| `phone-extension-marks`, 4 files | Extension marks in the phone's chat list | Compared before its last edits. Its scenario is gone |
| `w7-phone-task-text`, 10 files | Text sizes in the scheduled task editor | One difference left. Its scenario is gone |
| `rtl-text-fields`, 2 files | What is left of the direction of Arabic and Hebrew fields | Do not land. The branch solved it another way |

## Owed by the lab

- Revert the compile change `84294eb5aa` together with the next change of the lab's own Rust. It gave no gain.
- A lone Rust change is compiled three times: in the copy, in the queue and for the base. Reusing the first is the largest cut left.

## Safe to drop, after a last look

At least four fifths of each is on the branch by another way: `stale-small-1`, `stale-small-2`, `lab-round-flaky`, `go-to-symbol`, `zoomed-picture-drag`, `phone-camera-capture`, `side-chat-permission-controls`, `w9-engine-tests`. `lab-proof-size` landed as `d99f7d646c`. `lab-oldtree` first has to prove that the stand-in `packages/nsh/scripts/nsh-zod.sh` can go. `win-clicks` stays until the driver steps `tray` and `hotkey` are landed from it.
