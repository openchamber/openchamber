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
- The same update with the startup service on through pnpm, Yarn and Bun.
- The size limit of a registry: the archive of `web-linux-x64` has about 260 MB.
