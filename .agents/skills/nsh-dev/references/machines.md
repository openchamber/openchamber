# Machines

**These facts expire. Written on 28 December 2026.** Check the ones you rely on, and correct this page in the landing that finds one wrong.

Every machine has one owner at a time, named by the lead. Ask the owner instead of connecting. Two agents on one machine have broken each other's builds and measurements.

| Machine | What for | Until |
|---|---|---|
| Build server | Everything `loop` and `land` do | No end known |
| Second Mac, address in `packages/nsh/tools/desktop/batch.mjs` | Mac packages, clicks, macOS engine tests, measurements | **Early January 2027.** Then nothing of ours may stay there |
| Windows laptop, folder `E:\ocw`, address in `~/.openchamber-nsh/handover/win-linux-desktop-handover.md` | Windows packages and clicks | No end known. Another team uses `E:\oc-ssh` and the WSL system `nsh-lanes`: leave both |
| Linux desktop | Nothing | No machine was approved |

The exe-dev machines are not ours, and `nsh-proof-2` belongs to another project. Never connect to them.

## Build server

`~/.openchamber-nsh/bb.sh 'COMMAND'` runs one command there. Prefer `loop inspect` and `loop sh`, which stay inside your copy.

- 32 processors and 47 GiB of memory, of which all lab work together may take 38. Commands wait their turn. Starting one again loses its place.
- Disk decides more than memory. Compiled Rust fills it, a sweep every 5 minutes empties it, and under 50 GiB free compiling waits. `land status` shows it. `systemctl --user is-active nsh-disk-sweep.timer` must say `active`.
- Its clock is UTC, two hours behind the maintainer's in winter.
- `~/oc-workers/nsh-switch-test` holds a running server whose owner is unknown. Leave it and `nsh-proof/tools`, which it runs from.
- The lab's limits are set in `tools/nsh-lab/loop/admission.py`, `loop/worker.py` and `land/build`.

## Second Mac

It is a colleague's own Mac, on their own account.

- Never read or write its `~/.ssh`, its real home or its real OpenChamber settings. Touch nothing outside `~/oc-workers`. A step that installed something once wrote into the real settings, so step files start through the guard in `guard.noindex/play`.
- Nothing runs while a person uses it. Every job goes through `~/oc-workers/nsh-proof/mac2-admission.py`, which refuses then.
- A measurement gets the Mac alone. Clicks may run beside a build. `quiet.sh status` says who holds it.
- Warn the lead under 45 GiB free. Name build folders `*.noindex`, or Spotlight reads 20 GB of build output.

The owner's scripts are in `~/.openchamber-nsh/ops/lead/desktop-batch` on the maintainer's Mac and are not in Git. The first lines of each say what it does.

| Script | What it does |
|---|---|
| `prebuild.sh COMMIT [b\|c]` | Builds and keeps a package without the screen. `QUICK=1` makes a quick one |
| `click.sh COMMIT` | The usual clicks, about 4 minutes. Builds first if nothing is kept |
| `switch.sh PACKAGE_COMMIT STEPS_COMMIT`, `ssh-new.sh`, `browser.sh COMMIT` | Servers, SSH, browser panel |
| `walk.sh`, `sends.sh`, `scrolls.sh`, `extras.sh`, each with COMMIT | First presses and Settings, 17 sends, scrolling, links and attachments |
| `final.sh COMMIT` | The whole pass with engine tests, on a full package |
| `probe.sh NAME COMMAND` | A run under 10 minutes in the next gap |
| `bg.sh NAME COMMAND` | A long run that survives a restart of OpenCode |

Only the keys of the providers that the maintainer named go into a test profile, through `keys.py`. Never an OAuth login.

## Windows laptop

1. Make a commit of the tree to try, and send it as a bundle: `git bundle create next.bundle refs/win/ship --not LAST_COMMIT`, then `scp` to `E:/ocw/next.bundle`.
2. Delete `E:\ocw\package.exit` and run `powershell -NoProfile -ExecutionPolicy Bypass -File E:\ocw\start.ps1 -Commit COMMIT`.
3. The log is `package.log`, the exit code `package.exit`, the result `E:\ocw\packages\COMMIT-quick`.

If the web pages changed, first run `node packages/nsh/tools/desktop/web-dist.mjs FOLDER` in a clean landing copy after `loop gate`, and copy the result into `E:\ocw\home\web-dists`. Building them on the laptop took 940 s.

The first start of a new package is slow, because Defender reads every file. Somebody has to be signed in with the screen unlocked for clicks.
