---
name: nsh-dev
description: Use when changing, testing, comparing, reviewing, landing or packaging the NSH port (branch `port/nsh`), or resuming such work. Covers any edit under `packages/nsh`, `patches/nsh`, `ext/openchamber-native` or `tools/nsh-lab`, the `loop` and `land` commands, pairs against React, engine patches, the landing queue, and Mac, Windows and Linux packages of the NSH app.
---

# Working on the NSH port

NSH draws the OpenChamber interface without React. The port repeats what React does in `packages/ui`, and a change is proven by playing the same steps in both apps.

`loop` below is `~/.openchamber-nsh/loop` and `land` is `~/.openchamber-nsh/land/land`. Neither is on `PATH`. Run them from your landing copy.

| When | Read |
|---|---|
| You need a command that is not on this page | [Command map](references/commands.md) |
| A landing waits, is refused or taken back, a cut is on, or a test is flaky | [Landing queue](references/landing.md) |
| The edit is Rust or an engine patch | [Rust and engine patches](references/engine-patches.md) |
| You build or click through a desktop package | [Desktop packages](references/desktop-packages.md) |
| You touch the build server, the second Mac or the Windows laptop | [Machines](references/machines.md), facts that expire |
| You look for work, or see something wrong that your task does not name | [Known defects and differences](../../../packages/nsh/docs/known-defects-and-differences.md). Some differences there are kept on purpose |
| A feature is missing altogether | [Not in this cut](../../../packages/nsh/docs/not-in-this-cut.md) |
| Somebody may have written your change already | [Parked work](../../../packages/nsh/docs/parked-work.md), then `land stale` |
| You take over after a cut | [The cut](../../../packages/nsh/docs/CUT.md): its commit, packages and proof |
| You plan the work of others or decide what proves a change | the `nsh-lead` skill |

Your task is a filled [fix brief](../../../tools/nsh-lab/BRIEF.md)? Follow the brief. It has the same rules in short.

## Rules

- **Edit only in your landing copy.** `~/projects/openchamber-nsh` is the lead's, for reading, and can be days behind the branch. Read instructions and code in your copy.
- **Nothing is built, installed, type-checked or tested on the maintainer's Mac.** `loop` does it on the build server.
- **Stop only what is yours**, with `loop stop` or by a PID you recorded. `pkill` and `killall` end other agents' work.
- Leave `~/projects/openchamber`, `main`, `bohdan/dev`, `~/.ssh` and the `cleanup-20261218` folders on every machine alone.
- Add no dependencies. Publish only through the queue, to `port/nsh`. Ask Bohdan before an issue, a PR or a message outside.
- **A tool cannot do what you need? Stop and ask the lead.** A private build or a server of your own takes the memory and disk of everybody, and its result proves nothing to the queue.

## Keep the state documents true

Change them in the same landing as the code:

- You repair a listed defect: delete its row. Repaired in part: rewrite the row to what is left. You find one and don't repair it: add a row with what a person sees and how to see it.
- You land, drop or park a change: change `parked-work.md`. You add a missing feature: change `not-in-this-cut.md`.
- **A security lead never goes into the repository, which is public.** Tell the lead, who keeps `~/.openchamber-nsh/handover/security-open.md`.

## From an edit to its result

### 1. Take a copy

```sh
~/.openchamber-nsh/land/land copy my-topic
cd ~/.openchamber-nsh/land/copies/my-topic
```

One copy per task. If one with your name exists, look at `git status` there first: it may hold work that did not land. You may commit in the copy or leave the edits uncommitted: the queue takes everything since the copy left the branch and writes its own commit with your `-m`. Stay on your base while you work, because the queue puts your change on top of what others land. Run `loop update` when you need their work or a command says that you both edited a file.

### 2. See what is wrong

```sh
loop compare UNIT        # looks: every difference from React in one table
loop probe start         # behavior: both apps stay open and take single steps
loop probe 'await side.click({ label: "Settings" })'
```

A unit is a folder of `packages/nsh/units`. `compare` does not see borders, corners, shadows, icons or motion.

Some units differ on a clean branch too, because React's reading holds parts that NSH draws as one: `file-position-editor` (94 differences), `code-mirror-editor`, `markdown-body-components`. Run the same command in a copy without edits before you believe such a row. What stands inside an editor needs `probe` or a scenario.

### 3. Write a short scenario of your own

Take the closest file in `tools/nsh-lab/loop/scenarios`, or save your probe steps with `loop probe save FILE`. Keep it to the steps that show your change: a whole-suite scenario costs minutes for every edit. [How to write one](../../../tools/nsh-lab/loop/README.md#scenarios).

Record what a person sees with `note`. Use `motion` for anything that opens, closes, moves or answers the pointer. Note only facts that stay the same from run to run.

Keep the scenario in `tools/nsh-lab/loop/scenarios` if it guards the fix, and [refresh the inventory](references/commands.md#change-the-lab), which lists every file there. Otherwise keep it outside the copy.

### 4. Edit, then look again

```sh
loop test tests/ui/button.test.tsx                  # the test files of what you touched
loop try tools/nsh-lab/loop/scenarios/composer.mjs --only recall
```

`loop try` plays only NSH, against React's kept answer. It is the quick look after each edit and no proof for a landing. Play a new scenario with it until it reaches its end. **Look at the picture after the first `same`**: the lines compare only what you noted. For a fill or a border, note the place of the text beside it too. After an edit of React, the server or Rust use `loop pair`.

### 5. Land

Look for `Cut:` in `land status` first. If there is one and it does not name your copy, run the command below with `--no-submit` in place of `-m`, then read [A cut](references/landing.md#a-cut).

```sh
land finish -m "fix(nsh): what a person sees" --test tests/ui/button.test.tsx --pair tools/nsh-lab/loop/scenarios/composer.mjs --only recall
```

It runs lint, types, the tests and the pair at the same time and submits. Don't run them yourself before it. It picks the NSH tests of your edit, never those of `packages/ui`: name these with `--test`. Several scenarios go in one `--only a,b`.

Run it as a background command of your harness, never with `&` or `nohup`, and end your turn. Its end wakes you. The last line is `LANDED` with the commit or `REFUSED` with the reason. `land status my-topic` says where it is.

Look at the pictures of the pair as well as its lines. Both apps can be wrong in the same way.

## What is fast, what is slow, and why

Measured in December 2026. Ask `land status` for today's landing times.

| Step | Time | Why |
|---|---|---|
| Edit to result with `loop try` | 14 to 36 s | Your files are bundled over a compiled base, and only NSH plays. Measured: 14 to 17 s with `composer.mjs --only recall`; 25.6 and 27.2 s with a scenario that itself waits about 10 s; 35.5 s with the same one when React had to play too, the first time and after an edit of the scenario |
| One test file | 5 s, up to 38 s if it opens the whole chat | |
| `loop pair`, one short scenario | 16 to 60 s, 43 s with that same scenario | `motion` plays the apps one after the other |
| Small landing from `land finish` | about 3 min at the median | The queue itself takes about a minute |
| Rust of ours | 1 to 2 min for each step more | Cargo compiles our crate |
| Engine patch | several minutes more | The patched crates and all that use them compile again |
| Mac package, quick / full | 84 s / 5 to 8 min | Full compiles with link-time optimization |
| Windows package, full | 1 h 15 min to 2 h | See [Desktop packages](references/desktop-packages.md) |

So try an idea in TypeScript before Rust, name your tests and your scenario, and gather engine edits into one landing.

## How much proof

| Change | Proof |
|---|---|
| Small: looks, spacing, wording, one component | Its own tests and one pair, both in one `land finish`. Add a test that fails without the fix. Where only the pair can see it, keep the scenario in the repository and say so in your report. No second round, no `--wide`, no reviewer |
| Code shared by three or more screens, also when only one of them uses what you add, shared state, sync, security, engine patches, the landing tools, or over 150 lines outside tests | The same, `loop test --wide`, and one review of the finished diff |
| Engine patch that moves text or changes the value of a field | The above and a trial on a Mac **before** landing. The web pair cannot show what AppKit does |
| Markdown only | No pair and no tests. Land it with `land submit -m "docs(nsh): ..."`, because `land finish` asks for a pair here too |
| A merge of main | A pair, then `land submit`. `land finish` refuses merges |

- **A defect that comes only sometimes.** Force the order with a delay, a held response or a paused timer, so that it fails every time without the fix. Then `loop pair FILE --before HEAD` once is the proof. A row of lucky passes proves nothing. Only if it cannot be forced: `loop pair FILE --chance "LINE"`, which works out how many plays the fix needs.
- **Speed is timed after the landing**, never as its proof: the edit loop runs a slow engine. Compare old and new in 20 plays that take turns, because the load of the server moves single runs. `loop` has no timing command since 27 December 2026, so agree with the lead on what measures it. `loop pair FILE --only NAME --profile` shows where time goes, not how long it takes.
- **One review.** Run `land finish --no-submit ...`, then the reviewer runs `land review` in the copy and reads the diff it names. After the fixes the same command names only what changed since, once. The author decides what is still in dispute and says why in `-m`. A declined security finding goes to the lead.
- **After a move to a newer base** repeat only what `loop update` says no longer counts.
- `--same-drawing "reason"` keeps the last pair after an edit that draws the same. `--accept-diff "reason"`, on `land submit`, is for a difference that you looked at and want.

## Traps

- **`loop test` ends with 0 for `KNOWN` failures.** Read the lines. `NEW` and `UNSTABLE` are yours, `KILLED FOR MEMORY` and `LOST` are the machine's. [All labels](../../../tools/nsh-lab/loop/tests/README.md).
- **A stale base.** If `land status` says `BASE BEHIND`, new copies start from old code. A difference may be one that is already repaired: compare with `--sides react,nsh,tip`.
- **React in a comparison is `packages/ui` inside the port**, as merged from main on 19 December 2026 with a few fixes since. The released app can behave differently.
- **Never run `du`, `find` or `grep -r` over `~/oc-workers` or the home folder on the build server.** Mounted copies make it millions of files, and everybody's commands slow down. Name the folder you need.
- **OpenCode freezes on Linux when no inotify instance is free.** A server that hangs at start is this before it is your edit. `/health` then says `openCodeWatchShortage`.
- **A copy is not a store.** It goes an hour after its change landed. Files made with `loop sh` exist only on the server and expire.
- After a refusal, fix the cause it names. The same command again without an edit gives the same answer.

## Find what the code does not say

- `packages/nsh/DOCUMENTATION.md` is over 300 KB. `grep -n '^#'` it and read one section. The same goes for `packages/nsh/DESKTOP.md`.
- The nearest `DOCUMENTATION.md` under `packages/nsh/src/app/*` owns the rules of that part.
- What an engine component accepts: `loop inspect 'grep -n -A40 "interface EditorStyles" packages/nsh/.nsh/types/nsh/base.d.ts'`. The types exist only on the server. If a style is in the types and does nothing, read the component in the [patched sources](references/engine-patches.md#write-a-patch).
- How the lab works inside: [its documentation](../../../tools/nsh-lab/DOCUMENTATION.md).
