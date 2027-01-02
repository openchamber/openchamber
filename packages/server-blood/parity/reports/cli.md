# The `openchamber` command: old at ee5b826bb2 against `blood`

Played on Linux x64 with the real npm packages and real servers: a person's own network with a second address, npm that brings the other version, both programs asked the same. Three columns: the old command alone is the measure, **new** is the new one alone, **updated** is a server started by the old command that `openchamber update` of the old version replaced with the new package. The new command then lists, restarts, updates and stops it.

After every step: who listens and where, answers without a password, with it and with a wrong one, the page, the user and umask of the server, a file it writes into a project, a setting it saves, access over the loopback, a domain, a tunnel, a machine name and a phone with its own token, owner of the package, owner and mode of every file in the profile.

| Case | Steps | New | Updated |
|---|---|---|---|
| no password | serve, restart, update, restart, update, stop | same | same |
| password from a variable, `--ui-password`, a file, exported in the shell | same steps | same | same |
| the same on `0.0.0.0` through `--host`, `--lan`, `OPENCHAMBER_HOST` | same steps | same | same |
| `OPENCHAMBER_ALLOW_UNAUTHENTICATED_LAN` given to `serve` only | same steps | 1 | same |
| `--api-only` | same steps | same | same |
| `--foreground` with a variable, a file, no password | same steps | same | same |
| umask 002, umask 077 | same steps | same | same |
| root, root with umask 002 on an open address | same steps | same | same |
| Bun instead of Node | same steps | same | same |
| three servers with three passwords: a variable, a network address, `--api-only` | update, restart, update, stop | same | same |
| `bun build/bin/cli.js --port N --json`, the old container | start, logs, stop | same | same |
| `node build/bin/cli.js serve --foreground` | same steps | same | same |
| `node build/server/index.js` | start, stop | same | same |
| startup service: variable, `--ui-password` on `0.0.0.0`, no password | enable, status, restart, update, restart, update, enable, disable | same | same |
| startup service and a background server beside it | update, update, stop | same | same |
| startup service enabled over a running server of the same port | as above | 2 | 2 |
| npm cannot install | update, then again | same | same |
| proxy variables in the shell, Bun, no exception for the loopback | update, update, stop | 3 | 3 |
| a server without a password, later a password in the shell | update, update, stop | same | same |
| the record of the server is lost | update, restart, stop | 4 | same |
| the same with a password of spaces only in the shell | restart, update, stop | 4 | same |
| installed by pnpm 10, pnpm 12, Yarn 1 or Bun, password on `0.0.0.0` | serve, restart, update, restart, update, stop | same | same |
| the same four managers, startup service with a password and two background servers with their own | update, status, update, restart, `kill -9` of the service | 7 | 7 |
| the Update button of the app, installed by npm, pnpm 10, pnpm 12, Yarn 1 or Bun | press, press, stop | same | same |
| the server dies of SIGSEGV | look, restart, update, again, stop | 6 | 6 |
| plain `npm install` over a running server, then restart | look, restart, stop | same | 5 |

And back: the **new** command starts a server, the old version is installed again and its command restarts it.

| Case | Result |
|---|---|
| password from a variable, `--ui-password` on `0.0.0.0`, a file, `--foreground`, no password | same, 5 |
| `--api-only`, then `update` of the old command | same |
| three servers with three passwords | same |

## Differences

1. Without the permission in the shell both refuse `restart` with the same words and code. The old one had already stopped the server by then, the new one leaves it running.
2. Two programs want one port, and who wins is chance, also in old against old. The password and the address held in every run.
3. The old command looks for its servers through the proxy and does not see them. The new one does.
4. The old command opens the server to everybody. The new one stops nothing and says: `Could not read the password of the server on port N. Stop it, update, then start it with --ui-password <password>.` Chosen: a server with a password never comes back without it.
5. Between `npm install` and the restart the running server has no page, `/` answers 404. The folder of the page differs between the versions. Everything else answers, the restart brings the page.
6. The old server stays down. The new one is back on its port and address with its password within seconds, and `status`, `restart`, `update` and `stop` know it. After `kill -9` and after every ordinary stop it stays down like the old one, apart from the startup service, which systemd starts again in both.
7. With pnpm 10 the file of the service names the folder of one version. The old `update` ends with `The startup service is not running N` and leaves the service on the old version, and so does the step from the old command to the new one. From then on `update` points the service at the new version itself. With pnpm 12 the old command starts the background servers again from the old version, and the new service moves them to its own version when it starts.
   The button of the old server does the same with pnpm 10 and 12: the new package is there, the old server runs on with its password, in old against old as well. `openchamber restart` then starts the new one. Seen with the published 2.12.0 and 2.12.1 from npmjs and pnpm 10.34.11 and 12.31.0: after the button 2.12.1 is installed and 2.12.0 runs. With pnpm 10 and the startup service `update` from 2.12.0 to 2.12.1 ends with the same error.
8. `startup enable` without a password over a service that has one: the old command opened the server to everybody, and its own advice after an update led there. The new one keeps the password. `--ui-password ""` or `startup disable` takes it away.
9. The Update button of a server that somebody else's service manager runs: a unit of the user, a unit of root, `openchamber.service` written by hand, Supervisor. Both install beside the running version, restart only that service and give the same answers, also for a second press, a password in a file, a unit of the system without the right to restart it (409), another update at work (409) and a unit whose name nobody gave (`UPDATE_RESTART_FAILED`). When the install fails or is killed halfway, both bring the version before back, the new one under Supervisor as well.

`openchamber status` of the new command also lists a server started directly as `node build/server/index.js`.

The package managers are the real programs with a registry on the same machine. The start is the published `@openchamber/web@2.12.1`.

## Files of a profile

No file or folder the old server had is more open than before. An existing folder and log keep their mode, and some files that were 644 are 600. Files only the new server has are 600, apart from a few without secrets that are 644 like the old logs: `opencode/stderr.log`, `opencode-trust.json`, `managed-opencode/web/PID.json`. The profile folder itself is 700.

## Permanent tests

- `integration/cli-commands/keep_tests.blood`: what is read before a stop, a refusal when the password cannot be read, the settings and release locks, the record with its password, and the settings of servers that wait for their turn in an update.
- `server/visitor_tests.blood`: the key of the server with a password and without one.
- `integration/cli-commands/build.sh --check FOLDER` runs the first group.

## Not checked

- macOS and Windows.
- The Update button while the service runs a command, in a container, and under a service of somebody else with pnpm, Yarn or Bun: played with npm only.
- The size limit of a registry: the archive of `web-linux-x64` has about 260 MB.
