# The `openchamber` command on Windows: old JS command at ee5b826bb2 against the native one

Both commands ran on the same machine under Wine 9 with separate profiles, compared byte by byte for output, error text, JSON and exit code. The old one is the npm package 2.12.1 with the build of ee5b826bb2. npm is the real 11.19.1 against a private registry. Wine has no PowerShell and reports no owner of a port, so the stand replaces `powershell.exe` and `schtasks.exe` with programs that log their arguments, and the launcher asks the server for its PID. In the row where the old command updates to the new one, a program that swaps the package folders stands in for npm: npm under Wine is slower than the 10 seconds the old command gives it. Real npm had installed the same two packages over the old one before. Real Windows was not available.

| Command | Result | Note |
|---|---|---|
| `--help`, `-h`, `help`, `--version`, unknown commands and options | same | with and without `--json` |
| help of `tunnel`, `startup`, `connect-url`, `update`, `session`, `schedule`, `models`, `projects`, `control`, `host`, `serve`, `logs`, `status`, `stop`, `restart` | same | |
| `tunnel completion bash`, `zsh`, `fish`, unknown shell | same | |
| `tunnel providers`, `ready` | same | |
| `tunnel doctor` | same | the server advised the Linux install command on Windows and macOS, fixed here |
| `tunnel status`, `stop` | same | the server lists the JSON fields of a port in another order |
| `tunnel start` | same up to the tunnel | refusals, `--dry-run`, server start. No tunnel was opened |
| `tunnel profile add`, `list`, `show`, `remove` | same | a name with a space and a quote, `--show-secrets`, `--dry-run`, duplicate names |
| `connect-url` | same | `--server`, `--qr`, `--name`, a server on 127.0.0.1 and on 0.0.0.0 |
| `startup status`, `enable`, `disable` | same | the `schtasks` calls, the wrapper and the saved variables are equal. The wrapper starts `openchamber.exe` where the old one had `node cli.js` |
| `session`, `schedule`, `models`, `projects`, `control`, `host` | same | the server writes project paths as `C:/…`, the old one `C:\…` |
| `serve`, `status`, `stop`, `restart`, `logs` | same | refusals, `--quiet`, `--json`, one port, all ports |
| `restart` with a password | same | 401 without it, 200 with the old one, the address stays 0.0.0.0 |
| `update` with a running server and a password | same | npm replaces the package while the server runs. Afterwards 401 without the password, 200 with the old one, the address stays 0.0.0.0 |
| the old command updates to the new one | works | `update` of 2.12.1 replaces its package, starts `openchamber.exe` from the new one and reports success. Then 401 without the password, 200 with the old one, the address stays 0.0.0.0. `restart` and the next `update` of the new command keep all three |
| a startup task of the old command after the update | works | the saved command line `node build/bin/cli.js serve --foreground …` starts the new server with the saved password. `stop` ends it and leaves no process |
| a server its launcher started again after a crash | works | `status`, `restart` and `stop` follow the new PID. The stand gave the launcher a restart loop, the shipped one has none yet |
| the old command beside a server the new one started | same | `run/openchamber-PORT.json` and `.pid` as the old command wrote them, with the password, or only the path when it came from a file. Under Wine the old command lists such a server, stops it and restarts it: 401 without the password, 200 with it, also on 0.0.0.0. It lists and stops a foreground one. The `.pid` names the launcher, which ends its server with it |
| three servers with three passwords, started one after another as the old `update` does | same | the package of d080c22d58 under Wine, real old servers, the real old `update` and real npm: each comes back with its own password and address, also after `restart` of the new command, and `stop` leaves nothing. With PowerShell silent all three start too, before the fix in `server/places.blood` the third refused |
| a server that crashes, with a real OpenCode | works | the package of d080c22d58 under Wine, server ended with 0x80000100 and 0xC0000005: it is back with the same password and address, the session is there and one OpenCode runs. It is a new OpenCode: on Windows the job of the server ends it, so unlike on Linux an answer in progress is cut off |

## Not checked

- Prompts and Ctrl+C in a Windows console. Wine runs here without one.
- `schtasks` and the PowerShell script that finds the processes of the task, on a real Task Scheduler.
- NTFS renaming of the package folder after its running programs moved out of it, and npm's directory junctions.
- A server started as administrator and an update from a normal terminal.
- `update` through pnpm, yarn and bun on Windows. Only the command lines are covered by tests.
