# The cut

The desktop version handed over to the maintainer for testing by hand, 28 December 2026. A reader with no history of the port starts here. To work on the port, start a session with the skills [`nsh-dev`](../../../.agents/skills/nsh-dev/SKILL.md) and [`nsh-lead`](../../../.agents/skills/nsh-lead/SKILL.md).

Paths that start with `~/.openchamber-nsh` are on the maintainer's Mac and not in this repository.

## The commit

- **Commit:** `8f3663929e1c4fa8530dc8a1d2f86601786eff66` on `port/nsh`, 28 December 2026. Both packages are built from it.
- **What it repeats:** React as merged from main on 19 December 2026. What main got after that is not in it.
- **The branch is further on.** `21d57c3ee3` repairs a dead "Add project" row in the project picker beside the message field. In the packages use Cmd+K then O, or File > Add Workspace. The File menu appears about 1.5 s after the launch.
- **Mac package:** full build. `app.zip` has SHA-256 `1b31b675987108c1aada55504d76c8375f7a330ff775ecf40e0938f1f0648e89`, the executable `56d1867920752960294e03512e6c763fdfb394b683e4d4012d8fa7e57be58cc7`.
- **Windows package:** the executable has SHA-256 `ded0ff86611a8fefcc4b5749f80c336ce8a5eb974578da20cb64d66dbb264997`. There is no installer.

## What it is and how to open it

"OpenChamber NSH Test" is a test app that runs beside the ordinary OpenChamber. It starts its own server and its own bundled OpenCode and keeps its own data, so it has none of your chats or logins. **The project folders you open in it are the real ones:** what an agent changes there is changed for good.

### Mac

```sh
open "$HOME/.openchamber-nsh/packages/8f3663929e-mac/OpenChamber NSH Test.app"
```

- Data: `~/Library/Application Support/dev.openchamber.nsh.testbuild`. On the maintainer's Mac this folder is left from earlier December tests, so the app opens with that old test profile.
- Quit leaves its server running, because "Keep server running" is on by default, as in Electron.
- It is signed ad hoc and not notarized.
- `README.md` beside the app has the same facts for the person who tests.

### Windows

- Folder on the Windows laptop: `E:\ocw\packages\8f3663929e1c4fa8530dc8a1d2f86601786eff66`
- Open: in Explorer, double-click `Open OpenChamber NSH Test.cmd` in that folder. The first start takes about 25 s.
- **Do not open the exe directly.** It would use the settings of the ordinary OpenChamber.
- Data: `my-profile` beside the launcher, apart from the installed OpenChamber.
- `app.zip` there, 212 MB, is the app without the launcher.
- The browser panel is off there. See [Known defects](#known-defects-and-what-is-missing).

### Web

There is no web preview of this commit.

## What was proven

### Mac, on this package

| What | Result |
|---|---|
| Terminal: look and typing | 18 of 18, 28.5 ms per letter |
| Caret after a restored draft, pictures in Markdown, interface size | 4 of 4 |
| Panel edges | 9 of 9 |
| Browser panel | 18 of 18 |
| Letters typed right after the start | 7 of 7 |
| Mixed text sizes and scrolling | 9 of 10. The tenth is a fault of the measurement, not of the app |
| Start screens | 3 of 5. Both failures are `start-strip-dead`, below |

Evidence: `~/.openchamber-nsh/handover/mac2-builder-handover.md`.

### Windows, on this package

| What | Result |
|---|---|
| First two starts, when Windows reads every new file | 23.9 and 19.6 s. Electron 26.0 and 23.1 s |
| Later starts | 10.3 and 10.9 s. Electron 10.6 and 10.4 s |
| Letters typed right after the window appears | 35 of 36 starts kept all. One lost all 8 |
| Three more first starts | No letters lost |
| One letter typed right after the mouse goes down, forced | Lost in 20 of 40 plays |
| Click-through of the app | Passed, except the 2 dictation steps, which only a person can do |
| Title bar strip during the start, when ready and with the server missing | Passed |
| Typing goes on after a restored draft | Passed |
| Terminal | 10 of 10 |
| Data files open and their readers end | Passed. One case is unproven: a slow CSV as the last tab |
| Links, typing outside fields, Ukrainian letters | Passed |
| "What works" and Diagnostics open | Passed |
| No Browser button, and no Browser tab left over from an older profile | Passed |
| Selected text | Good in the message field in light, dark and after a theme switch, in file search and in the terminal. Three places are not, below. The file editor was not judged |

Evidence: `~/.openchamber-nsh/evidence/bohdan-build/windows-final-8f3663929e`.

### Not a fair comparison yet

Do not judge smoothness against today's React from this cut: the port repeats React of 19 December. The lab has had no command that times speed since 27 December.

## Carried from an earlier package

- **Mac:** the other steps passed on an earlier full package and were not played again on this one. Every step by name, under the package it passed on (`7d831d6ca4`, `7e3fa13f63`, `f9ba32637c` or `84294eb5aa`), is in `carried.md` beside the app.
- **Windows:** nothing. All parts were played on this package.

## Only a person can check

Nobody has reported any of these yet.

- the live microphone. Dictation on the Mac was played from a file
- a file copied in Finder
- input methods (Japanese, Chinese) and dead keys
- the real Ukrainian system layout. The scripts sent Cyrillic letters
- the caret on a screen that is not Retina
- dragging the Windows title strip with a real mouse
- dragging the strip at the top of the Mac start screen with a real mouse
- on Windows also: dictation, the emoji panel, dead keys, and typing and pressing by hand during a start

## Known defects and what is missing

The full lists are [Known defects and differences](known-defects-and-differences.md) and [Not in this cut](not-in-this-cut.md). What a tester meets first:

| Name | What a person sees |
|---|---|
| `package-dead-add-project` | "Add project" beside the message field does nothing. Repaired on the branch, see [The commit](#the-commit) |
| `early-drag-letter` | Mac: a letter typed right after dragging a panel edge during the start can be lost |
| `start-strip-dead` | Mac: a double click on the top strip of the window does nothing while the server starts and on the "Could not start" screen |
| `browser-tab-icons` | Browser panel tabs show a globe in place of the site's icon. Switched off until a security review |
| `windows-first-start-loses-letters`, `windows-letter-at-press-lost` | Windows: the two losses of letters in the table above |
| `windows-field-selection-pale`, `windows-reply-selection-invisible` | Windows: selected text in Settings search and in a file comment is white on pale blue, hard to read in dark. A selected chat reply shows its toolbar and no highlight |
| `windows-space-localhost` | Windows: a localhost link or project action of an isolated space opens this computer's localhost in your browser, not the space's. The fix is inside the parked browser panel |
| Browser panel on Windows | Off. In its one trial, on `ad40496257`, 16 of 30 steps passed: no new window opens, and a refused address shows a blank page |
| No add button in the sidebar with zero projects | The same in React. Main's new onboarding should cover it, to be checked after the merge |

Repaired in this cut: letters typed at machine speed no longer arrive late (`late-z-engine`).

**Nobody looked at** the Overview, Workflows and Lead columns, the file tree column of the diff view, or, on the Mac, the recovery screen of a lost connection.

**Not in the cut at all:** a Linux app, which was never built or run, installers, release signing, the updater and more in [Not in this cut](not-in-this-cut.md).

Security leads are not listed in this public repository. They are in `~/.openchamber-nsh/handover/security-open.md`.

## Decisions the maintainer still owes

- What the test by hand shows: whether this cut is good enough to go on to the merge of main.
- Site icons beside links in Markdown: they would send the names of linked sites to DuckDuckGo's icon service. The change is [parked](parked-work.md#waits-for-a-decision-or-a-review) until you decide.

## What comes next, in order

After the maintainer's test:

1. Lift the cut: delete `~/.openchamber-nsh/land/cut`. Until then only the copies named in it land.
2. Revert the compile change `84294eb5aa`. It gave no gain.
3. Land the merge of main `39b3bfa64c` alone: [main-into-port](parked-work.md#main-into-port). Its backup is in `~/.openchamber-nsh/parked/main-into-port`.
4. Look at a start with zero projects.
5. Port the screens that changed in main, part by part: `~/.openchamber-nsh/handover/main-catchup-parts.md`.

After 30 December, whatever step the rest is at: the security review of the browser panel's tab icons.

Every other unfinished change, with its patch and landing command, is in [Parked work](parked-work.md).

### Outside the port

- `a7cb680eff` is pushed to `bohdan/dev`: React puts the caret at the end of a restored draft.
- `45776c50df` is only a local commit in `~/projects/openchamber`, not pushed: the sessions a lead starts are no longer compacted early.

## Machines, and until when

- **Build server:** the lab is fully stopped at the handover. `loop` and `land` need it, so start it first: `~/.openchamber-nsh/lab-line/lab-line-handover.md`.
- **Second Mac:** the test app, its data and our build folders are removed. A new package there needs a fresh checkout: `~/.openchamber-nsh/handover/mac2-builder-handover.md`.
- **Windows laptop:** keeps the package above and a stopped WSL system, `desktop-owner-linux`. How to remove it: `~/.openchamber-nsh/handover/win-linux-desktop-handover.md`.
- What each machine is for, and facts that expire: [Machines](../../../.agents/skills/nsh-dev/references/machines.md).
