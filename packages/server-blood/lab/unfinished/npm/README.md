# npm: unfinished work

Every npm module that was written is in the tree. This directory holds checks nobody has run against a package with the current server, and work without code. `INSTALL` is `stable` or `canary` from [the npm lab](../../npm/DOCUMENTATION.md). Run everything with a cleared environment and a disposable HOME.

| Work | State | Next step |
|---|---|---|
| `platform-guard` | The guard in `select.mjs`, `launch.cjs` and `pack.mjs` is in the tree. A normal install works | Damaged downloads and an update from 2.12.1 |
| `start-command` | `node build/server/index.js` and API-only mode are in the tree, a server test covers the pages | Run the probe on both packages |
| `dictation` | Dictation is open to a server started by npm or the CLI, a server test covers sign-in | Compare the routes with 2.12.1 |
| `voice-mac` | Never ran on a Mac | Build a darwin-arm64 pair and run it |
| Self-update from Settings | `lib/self-update` matches the 2.12.1 tests | Replace one private version with another through a local registry |
| Isolated spaces | Off in a normal launch, see below | Decide and write the server part |
| System routes | In `server/system.blood` and `server/project_confirm.blood` | Compare with `main` through the installed package |
| Other platforms | No npm package of macOS, Windows or Linux arm64 was built from this tree | `pack.mjs` with all inputs |

## platform-guard

npm treats a component it cannot verify as optional. npm 11.19.1 and 12.2.3 delete the rejected files after all scripts, so an install could report success without a server. With 2.12.1 replaced by a package without the guard:

| npm | Archive | Exit | `openchamber` |
|---|---|---|---|
| 11.19.1 | good | 0 | works |
| 11.19.1 | one damaged bit | 0 | missing |
| 11.19.1 | cut or unavailable | 1 | npm restores 2.12.1 |
| 12.2.3 | good | 0 | missing, scripts are blocked |
| 12.2.3 | damaged, cut or unavailable | 0 | missing |

`matrix.mjs DIR NPM_ROOT VERSION WORK PORT` repeats this for the current package. `DIR` holds the web and linux-x64 archives of `VERSION`, `NPM_ROOT` is an unpacked npm. `update-2121.mjs DIR NPM_ROOT NEW WORK PORT good,bit,cut,gone http,cli` lets the published 2.12.1 update itself, with `openchamber-web-2.12.1.tgz` in `DIR`. `registry.mjs` serves both and damages an archive on request. It downloads other packages from npm, so run it once with a network to fill `DIR/cache`.

`integration/native-npm-owner/owner/linux.c` must also accept a package that already has `bin/openchamber.exe`. The code is in the tree, the update was not run.

## start-command

`probe.mjs INSTALL` starts the server directly, with passwords, signals, an occupied port, IPC, symlinks and imports, and prints what it saw as JSON. Compare the output with 2.12.1. It kills leftover processes, so run it in its own PID and network namespace:

```sh
bwrap --unshare-all --die-with-parent --clearenv --ro-bind /usr /usr --symlink usr/lib /lib \
  --symlink usr/lib64 /lib64 --symlink usr/bin /bin --ro-bind /etc/passwd /etc/passwd --ro-bind /etc/hosts /etc/hosts \
  --proc /proc --dev /dev --tmpfs /tmp --perms 0755 --tmpfs /home --dir /opt/npm \
  --ro-bind "$INSTALL/node_modules" /opt/npm/node_modules --ro-bind probe.mjs /opt/probe.mjs \
  --setenv PATH /usr/bin:/bin --setenv HOME /tmp --chdir /tmp /usr/bin/node /opt/probe.mjs /opt/npm
```

## dictation

`matrix.mjs INSTALL api|token|cli managed none|models WORK` asks every `/api/dictation` route without a sign-in, with a wrong token and signed in. Set `OPENCHAMBER_DATA_DIR` to an empty private profile. Save each result as `NAME.LAUNCH.managed.MODELS.json` beside the files from `answers-2.12.1` and run `expect.mjs DIRECTORY NAME`.

`none` needs no downloads. `models` needs:

- `VOICE_MODELS` with `sherpa-onnx-parakeet-uk-v3-int8-8edc8db7`, from the address in `subpaths/lib/dictation/local/model-catalog.ts`.
- `HOLOS_FILES` with the files of `holos-uk-v1`, about 565 MB, from the downloader beside the catalog.
- `HOLOS_FILES/human.wav`, 238 KB, 16 kHz mono speech that starts with "Well, I don't wish". It is not published by this project. Any recording works after a change of the expected text in `expect.mjs`.

Differences known from an older server: Python found in the profile runs only after its folder matches the built-in SHA256, and `parakeet-uk-v3-int8` can be downloaded or deleted only from the desktop window. In 2.12.1 anyone signed in can do that. An external OpenCode needs `OPENCHAMBER_DOCKER=1`, without it `OPENCODE_HOST` is ignored silently.

## voice-mac

Needs Apple silicon, macOS 14, Node 24, 6 GB of disk and a darwin-arm64 pair. In a directory with both packages installed:

```sh
node check-mac.mjs holos-uk-v1 ./models
node check-mac.mjs qwen3-tts-0.6b ./models
```

The downloads are 637 MB for the `mlx` engine and 1,845 MB for `qwenMlx`. Both runs must print `PASS`, and the Ukrainian and English phrases in the WAV files must be clear.

## Isolated spaces in a normal launch

Changing Git is open in an installed launch, `git_opened` in `server/access.blood`. Spaces are not. Setting `OPENCHAMBER_LOCAL_SPACES=docker-place` alone is not enough:

1. `git_opened` turns Git changes off while that value is set, so both cannot work together yet.
2. `place_writes` needs `OPENCHAMBER_LOCAL_GIT_WRITES=1` and `OPENCHAMBER_SPACE_PROJECT` equal to the launch folder.
3. `place.go` also needs `OPENCHAMBER_SPACE_OWNER` and `OPENCHAMBER_SPACE_TOOLS`. They must stay the same for an existing record.
4. `git_current` needs a pin, which `git_grant` gives only with `GIT_CONFIG_NOSYSTEM=1` and with `HOME` and `XDG_CONFIG_HOME` inside the profile or project.
5. `place.go` keeps one space in `place.json`. It accepts the Docker place, the launch project and an allowlist without domains, and lists no logins or providers.
6. `OPENCHAMBER_LOCAL_SPACES=no-places` gives empty lists and the switch only.

Next: remove points 1 to 4 for an installed launch, then create, open and apply a space with a real container through `startWebUiServer`, `openchamber serve` and the desktop. Before enabling anything, check requests without a sign-in, with a foreign Origin, with `..` and outside symlinks, from a paired device and through Relay.

## System routes

`GET /api/system/info`, `GET /api/system/free-port`, `POST /api/system/probe-url`, `POST /api/openchamber/directory` and `POST /api/debug/heap-dump` have server tests. Points to compare with `main`:

- `info` is public. `port` and `tunnelUrl` appear only for a signed-in caller, and a URL ticket does not count. `main` also has `containerInstanceId`, `system_info` does not.
- `probe-url` accepts `localhost`, `127.0.0.1`, `[::1]` and `0.0.0.0` after URL normalization, never follows redirects and stops after 1.5 seconds.
- `directory` stores the real path and answers 400 for a missing path, a file or a folder without access. `create: true` makes the folder.
- `heap-dump` is OpenCode's route. The file can contain keys and prompts and stays on that machine.
