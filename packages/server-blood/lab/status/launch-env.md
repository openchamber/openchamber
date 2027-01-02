# What the launchers give the server

State of `bohdan/blood` on 1 January 2027, compared with the old server at `ee5b826bb2`.

A stand can set something no launcher sets, and then a feature works in checks and not for people. This page lists everything the server takes from its environment, who sets it, and what was broken because of it.

## How it was proven

On Linux x64 the packaged CLI, the desktop service (`packages/electron/server-service`), the script of the Docker image and a program that calls `startWebUiServer` of the npm package were started with a cleared environment, a login shell profile of an invented person and their own OpenCode plugins. The old CLI, the old desktop service and the old npm API ran beside them and got the same requests. Lines marked "from code" were only read.

Not run: macOS, Windows, a real Docker image (its start script ran in a sandbox instead) and the Nix package.

## Broken for people, by how much a person notices

### Fixed

| What a person saw | Cause | Place | Commit |
|---|---|---|---|
| Agents of the desktop app had no keys, proxy or programs of the person | The app passed a short list of names | `packages/electron/server-service/blood.mjs` | `9b6fff7948` |
| The tools `openchamber`, `schedule`, `render` and `secret` were gone for anybody with an OpenCode plugin of their own | The tool channel closed itself when a foreign plugin loaded. No stand had one; the stands have now | `server/local_plugin.blood` | `3db40bd072` |
| Without a password, a browser got 401 for live events and could not turn on push notifications until it had a cookie | The stands always sign in | `server/access_image.blood`, `server/push_runtime.blood` | `325afb5284`, `0d76369beb` |
| Docker had no dictation and no read-aloud: 404 | The image did not set `OPENCHAMBER_LOCAL_DICTATION`; the stands always set it | `Dockerfile` | `45b84a65c5` |
| The desktop app ignored `OPENCODE_HOST`, `OPENCODE_PORT`, `OPENCODE_SKIP_START` and refused `OPENCODE_JWT_SECRET` | Not passed | `packages/electron/server-service/blood.mjs` | `3933ae467d` |
| After a changed password or session secret, passkeys and sign-out everywhere answered 503 | Keys of another password were an error instead of an empty list | `domains/ocpasskey/passkeys.blood` | `3719082b0d` |
| On Windows an agent did not find Node or Git from a PATH folder written with a slash at the end | Entries were compared with their cleaned spelling | `server/durable.blood` | `89deef8c63`, not yet seen on Windows |
| On Windows the sign-ins of `gh`, `glab` and `gt` were not found | Programs were searched by the Unix rules and started without the system variables | `server/forge_host.blood`, `server/scm_cli.blood`, `server/scm_gh_cli.blood` | `89deef8c63`, `0d76369beb`, from code |
| `OPENCHAMBER_DATA_DIR` or `XDG_*_HOME` with a slash at the end or `..` was refused or ignored | Only the cleaned spelling counted | `server/durable.blood` | `89deef8c63` |
| A broken `OPENCODE_HOST` stopped the start, and a login in it was refused | The old server ignores the value, and drops the login | `server/external_core.blood` | `89deef8c63`, `0d76369beb` |
| Plugins in the Linux app could not read their secrets | The bundled OpenCode did not count as bundled | `server/health_fields.blood` | `99dce5a5b2` |
| A program that embeds the npm package gave its OpenCode only `/usr/bin:/bin` and none of its variables | A short list of names | `distribution/npm/api.mjs` | `0d76369beb` |
| A plugin that appeared in an open project stopped the chat with a trust question at once. The old server asked only after OpenCode closed the folder | Every request looked at the folder again | `server/trust_open.blood` | `5d6325e47f` |
| On Windows an agent of a server started by the command did not find a program installed since the person signed in. The app already asks the registry itself | No counterpart of `windows-registry-path.ts` | `server/login_shell.blood` | `bedcdefb86`, its parser by a test, not yet seen on Windows |
| In the desktop app a page that waits for a later answer did not come back after a reload: 400 | The server took the key of the window for a paired machine | `server/local_page_answer.blood` | `32da239cd2` |
| With network access turned on, the desktop app could not open a site from a linked machine: 401 | The same launch key | `server/node_preview.blood` | `32da239cd2`, from code |
| In the desktop app an extension could not read, start or answer a session: "Session not found" | The server asked itself with the key from its launch, which the window had replaced | `server/ext_calls.blood`, `server/ext_background.blood` | `01e5dfd672` |

### Open

| What a person sees | Place | Owner | Proof |
|---|---|---|---|
| The desktop app without a password asks a browser on the same computer to sign in. The old one let it in | `server/access_image.blood` | "Прибрати packages/web" | run, group 13 |
| On Linux `/snap/bin` is not added to PATH. Only matters when the login shell does not add it | `server/durable.blood` | OpenCode | run |

## Small requests that looked different

Asked with the key of the window of both desktop servers, each with its own OpenCode.

| Request | Verdict |
|---|---|
| `GET /api/environment/claude-sign-in` | Fixed by the group of enterprise mode: the same command, with and without `home` |
| `canSaveSecrets` of `GET /api/environment` | Fixed by the same group |
| `GET /api/openchamber/render/later` | Was 400 in the app, fixed, see above |
| `GET /api/desktop/work` | Same: 200 and the same first byte for the window, 403 without its key. The 404 came from a stand that did not start the old server as an app |
| `models` of `GET /api/openchamber/node/status` | Same: both say none until OpenCode has loaded its plugins, then the same 10 |

## Differences that are left on purpose

- Terminals and commands no longer get `OPENCODE_SERVER_PASSWORD`. They do see `OPENCHAMBER_DATA_DIR` and `OPENCHAMBER_VERSION`. No other secret of the server reaches them.
- `NO_PROXY` of OpenCode also gets `::1`.
- `OPENCHAMBER_TUNNEL_*` starts a tunnel only in Docker. In the command neither server does it.
- A percent sign in the host of `OPENCODE_HOST` makes the value invalid. The old server decoded it.
- Keys of an old password stay on disk until the next use of passkeys. They work again only if the old password comes back.
- A plugin of the person sees the tool channel, as it saw `OPENCHAMBER_AGENT_TOOL_TOKEN` before. The channel also shows it whether cards and workflows are on, and lets it take a pull request wake-up. Passwords and secrets do not go through it.

## Everything the server reads

"Every Linux/macOS package" is the script `bin/openchamber-server`, which every start on these systems goes through, Docker, the app and the npm API included. "The person" means no launcher sets it: it comes from the shell and reaches the server through the CLI, the app and the npm API, and through `docker run -e`. "Stand" is `parity/stand.ts`, "life" is `parity/opencode/life.ts`, "lab" is `lab/stand.mjs`. Names with "ordinary path" belong to single checks, and nothing breaks without them.

| Name | Read in | Set by | Stands set it | Without it | In the old server |
|---|---|---|---|---|---|
| `OPENCHAMBER_ACCOUNT_API_URL` | `server/image.blood:62` | Linux/macOS CLI, Windows CLI | no | public account service | yes |
| `OPENCHAMBER_ACCOUNT_RELAY_URL` | `server/image.blood:64` | Linux/macOS CLI, Windows CLI | no | public relay | yes |
| `OPENCHAMBER_AGENT_SHELL_GENERATION` | `server/opencode_left.blood:21` | the server itself | no | set by the server for its own OpenCode, used to find processes left by a crash | no |
| `OPENCHAMBER_AGENT_SHELL_TOKEN` | `server/opencode_left.blood:20` | the server itself | no | same as above | no |
| `OPENCHAMBER_AGENT_TOOL_TOKEN` | `server/access.blood:192` | the server itself | no | a random one per start | yes |
| `OPENCHAMBER_ALLOWED_EXTENSIONS` | `domains/occapabilities/extensions.blood:20` | the person | no | every extension allowed | yes |
| `OPENCHAMBER_ALLOW_DEV_ORIGINS` | `domains/occapabilities/policy.blood:52` | the person | no | only own origins | yes |
| `OPENCHAMBER_ALLOW_REMOTE_OPENAI_COMPAT_URLS` | `server/voice_speech.blood:43` | the person | no | speech addresses on this machine only | yes |
| `OPENCHAMBER_ALLOW_UNAUTHENTICATED_LAN` | `server/main.blood:85` | Linux/macOS CLI, Windows CLI | no | a network address needs a password | yes |
| `OPENCHAMBER_API_ONLY` | `server/access.blood:137` | Linux/macOS CLI, Windows CLI, npm API | no | the page is served | yes |
| `OPENCHAMBER_APNS_ENVIRONMENT` | `server/push_relay.go:373` | the person | no | production | yes |
| `OPENCHAMBER_APNS_P8` | `server/push_apns.go:22` | the person | no | pushes go through the relay | yes |
| `OPENCHAMBER_APNS_P8_PATH` | `server/push_apns.go:25` | the person | no | pushes go through the relay | yes |
| `OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR` | `server/health_fields.blood:73` | every Linux/macOS package | stand, life | an OpenCode of the machine is searched | yes |
| `OPENCHAMBER_CHATS_DIR` | `server/managed_chats.blood:4` | Linux/macOS CLI, Windows CLI | no | chats folder of the settings | yes |
| `OPENCHAMBER_DATA_DIR` | `server/access.blood:141` | Linux/macOS CLI, Windows CLI, desktop app, npm API | stand, life, lab | ~/.config/openchamber | yes |
| `OPENCHAMBER_DESKTOP_LAN_ACCESS_ACTIVE` | `server/access.blood:45` | desktop app | no | no network access for the app | yes |
| `OPENCHAMBER_DESKTOP_LAN_ACCESS_BLOCKED_REASON` | `server/access.blood:131` | desktop app | no | no reason shown | yes |
| `OPENCHAMBER_DESKTOP_NOTIFY` | `server/access.blood:99` | desktop app | no | no native notifications | yes |
| `OPENCHAMBER_DOCKER` | `server/external_core.blood:54` | Docker | stand | OPENCHAMBER_TUNNEL_* ignored | no |
| `OPENCHAMBER_DOCKER_BIND` | `server/access.blood:44` | nobody, the image uses `OPENCHAMBER_HOST` | no | loopback only | no |
| `OPENCHAMBER_ELECTRON_DEV` | `domains/occapabilities/policy.blood:53` | the person | no | no development origins | yes |
| `OPENCHAMBER_EMBEDDED_FORWARD` | `server/main.blood:644` | Windows CLI, desktop app, npm API | no | no SSH port requests to the host program | no |
| `OPENCHAMBER_EMBEDDED_GUESTS` | `server/main.blood:646` | npm API | no | built-in extensions of the package | no |
| `OPENCHAMBER_EMBEDDED_NETWORK` | `server/main.blood:642` | npm API | no | loopback only | no |
| `OPENCHAMBER_EMBEDDED_UPDATES` | `server/main.blood:643` | Windows CLI, desktop app, npm API | no | the host program is not asked about updates | no |
| `OPENCHAMBER_FOREGROUND_BIND` | `server/access.blood:43` | Linux/macOS CLI, Windows CLI | no | loopback | no |
| `OPENCHAMBER_FRAME_ANCESTORS` | `server/web_answer.blood:93` | the person | no | no foreign frames | yes |
| `OPENCHAMBER_FS_UPLOAD_MAX_BYTES` | `server/main.blood:145` | the person | no | built-in limit | yes |
| `OPENCHAMBER_GITHUB_CLIENT_ID` | `server/access.blood:147` | the person | no | built-in id | yes |
| `OPENCHAMBER_GITHUB_SCOPES` | `server/access.blood:148` | the person | no | built-in list | yes |
| `OPENCHAMBER_GITLAB_CLIENT_ID` | `server/access.blood:149` | the person | no | built-in id | yes |
| `OPENCHAMBER_GUEST_FRAME_INLINE` | `server/ext_host.blood:22` | the person | no | off | yes |
| `OPENCHAMBER_GUEST_UPLOAD_MAX_BYTES` | `server/ext_host.blood:17` | the person | no | built-in limit | yes |
| `OPENCHAMBER_HANDOFF` | `server/access.blood:77` | every Linux/macOS package, Linux/macOS CLI, Windows CLI, npm API | no | an ordinary start | no |
| `OPENCHAMBER_JEV_API_KEY` | `domains/occapabilities/policy.blood:203` | the person | no | no safety endpoint | yes |
| `OPENCHAMBER_JEV_FORMAT` | `domains/occapabilities/policy.blood:203` | the person | no | no safety endpoint | yes |
| `OPENCHAMBER_JEV_MODEL` | `domains/occapabilities/policy.blood:202` | the person | no | no safety endpoint | yes |
| `OPENCHAMBER_JEV_URL` | `domains/occapabilities/policy.blood:202` | the person | no | no safety endpoint | yes |
| `OPENCHAMBER_LAN_URL` | `server/access.blood:171` | Windows CLI | no | address found from the network cards | yes |
| `OPENCHAMBER_LIMIT_GENERATION` | `server/opencode_left.blood:25` | the server itself | no | set by the server itself, as AGENT_SHELL | no |
| `OPENCHAMBER_LOCAL_BROWSER_SESSION` | `server/access.blood:179` | Linux/macOS CLI, Windows CLI | no | cookie sign-in decided by CLI_UI | no |
| `OPENCHAMBER_LOCAL_CLASSIFIER_PORT` | `server/access.blood:114` | nobody | no | ordinary path | no |
| `OPENCHAMBER_LOCAL_CLI_UI` | `server/access.blood:123` | Linux/macOS CLI, Windows CLI, npm API, Docker | stand, life, lab | not the command's server: the key is required | no |
| `OPENCHAMBER_LOCAL_CONTAINER_INSTANCE_ID` | `server/access.blood:177` | Docker | no | no container id in /api/system/info | no |
| `OPENCHAMBER_LOCAL_DESKTOP_CHANNEL` | `server/main.blood:639` | desktop app | no | no app channel | no |
| `OPENCHAMBER_LOCAL_DICTATION` | `server/access.blood:136` | Linux/macOS CLI, Windows CLI, desktop app, npm API, Docker | stand | dictation and read-aloud answer 404 | no |
| `OPENCHAMBER_LOCAL_DIRECTORY` | `server/access.blood:110` | every Linux/macOS package, Linux/macOS CLI, Windows CLI, desktop app, npm API, Docker | stand, life, lab | the server does not start | no |
| `OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE` | `server/access.blood:197` | every Linux/macOS package, Windows CLI | no | ordinary path | no |
| `OPENCHAMBER_LOCAL_DIST` | `server/access.blood:113` | Linux/macOS CLI, Windows CLI, desktop app, npm API, Docker | stand, life, lab | no page | no |
| `OPENCHAMBER_LOCAL_GIT_DESTINATION` | `server/main.blood:778` | nobody | no | ordinary path | no |
| `OPENCHAMBER_LOCAL_GIT_EMPTY_SESSIONS` | `server/main.blood:775` | every Linux/macOS package, Windows CLI | no | ordinary path | no |
| `OPENCHAMBER_LOCAL_GIT_LIVE_URL` | `server/git_live.blood:68` | nobody | no | ordinary path | no |
| `OPENCHAMBER_LOCAL_GIT_WRITES` | `server/access.blood:65` | nobody | no | ordinary path | no |
| `OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION` | `server/access.blood:109` | every Linux/macOS package, Windows CLI | no | own OpenCode, own password | no |
| `OPENCHAMBER_LOCAL_OPENCODE_BINARY` | `server/access.blood:115` | every Linux/macOS package, Windows CLI, desktop app, Docker | lab | the program is searched | no |
| `OPENCHAMBER_LOCAL_OPENCODE_CONFIG` | `server/trust.blood:21` | nobody | no | ordinary path | no |
| `OPENCHAMBER_LOCAL_OPENCODE_CONFIG_CONTENT` | `server/trust.blood:33` | nobody | no | ordinary path | no |
| `OPENCHAMBER_LOCAL_OPENCODE_CONFIG_DIR` | `server/trust.blood:20` | nobody | no | ordinary path | no |
| `OPENCHAMBER_LOCAL_OPENCODE_DISCOVER` | `server/access.blood:116` | every Linux/macOS package | stand, life | the launcher names the program | no |
| `OPENCHAMBER_LOCAL_OPENCODE_HOME` | `server/trust.blood:18` | nobody | no | ordinary path | no |
| `OPENCHAMBER_LOCAL_OPENCODE_PORT` | `server/access.blood:107` | every Linux/macOS package, Windows CLI | no | own OpenCode | no |
| `OPENCHAMBER_LOCAL_OPENCODE_XDG_CONFIG_HOME` | `server/trust.blood:19` | nobody | no | ordinary path | no |
| `OPENCHAMBER_LOCAL_OWNER_FORK` | `server/control_session_fork.blood:10` | nobody | no | ordinary path | no |
| `OPENCHAMBER_LOCAL_OWNER_MOVE` | `server/access.blood:79` | nobody | no | ordinary path | no |
| `OPENCHAMBER_LOCAL_PERSISTENT` | `server/durable.blood:22` | every Linux/macOS package, Linux/macOS CLI, Windows CLI, desktop app, npm API, Docker | stand, life, lab | no lasting profile | no |
| `OPENCHAMBER_LOCAL_PROFILE` | `server/access.blood:112` | every Linux/macOS package, Linux/macOS CLI, Windows CLI, npm API | no | profile of OPENCHAMBER_DATA_DIR | no |
| `OPENCHAMBER_LOCAL_SATELLITE_URL` | `server/access.blood:78` | nobody | no | ordinary path | no |
| `OPENCHAMBER_LOCAL_SCM_FIXTURE` | `server/access.blood:143` | nobody | no | ordinary path | no |
| `OPENCHAMBER_LOCAL_SCM_ORIGIN` | `server/access.blood:144` | nobody | no | ordinary path | no |
| `OPENCHAMBER_LOCAL_SERVER_ID` | `server/access.blood:185` | nobody | no | identity kept in the profile | no |
| `OPENCHAMBER_LOCAL_SESSION_WORK` | `server/account_routes.blood:20` | nobody | no | ordinary path | no |
| `OPENCHAMBER_LOCAL_TIMER_DIRECTORIES` | `server/timer_projects.blood:7` | nobody | no | ordinary path | no |
| `OPENCHAMBER_LOCAL_TOKEN` | `server/access.blood:106` | every Linux/macOS package, Linux/macOS CLI, Windows CLI, desktop app, npm API, Docker | stand, life, lab | the server does not start | no |
| `OPENCHAMBER_LOCAL_UI_PASSWORD` | `server/access.blood:121` | Linux/macOS CLI, Windows CLI, desktop app, npm API, Docker | stand, life, lab | no password | no |
| `OPENCHAMBER_NODE_INSTALL_SPEC` | `server/main.blood:645` | the person | no | the released package | yes |
| `OPENCHAMBER_OPENCODE_HOSTNAME` | `server/external_core.blood:11` | Windows CLI, Docker | no | own OpenCode on 127.0.0.1 | yes |
| `OPENCHAMBER_OVERVIEW_ENABLED` | `server/access.blood:132` | the person | no | choice of the settings | yes |
| `OPENCHAMBER_PLUGIN_KEY_FILE` | `domains/ocextplugin/vault.blood:173` | the server itself | life | set by the server for its own OpenCode | yes |
| `OPENCHAMBER_PROXY_TIMEOUT_MS` | `server/access.blood:182` | the person | no | built-in limit | yes |
| `OPENCHAMBER_PUBLIC_ORIGIN` | `server/access.blood:49` | the person | no | origin remembered from requests | yes |
| `OPENCHAMBER_PUSH_RELAY_DISABLED` | `server/push_relay.go:370` | the person | no | relay used | yes |
| `OPENCHAMBER_PUSH_RELAY_URL` | `server/access.blood:159` | the person | no | public relay | yes |
| `OPENCHAMBER_RATE_LIMIT_MAX_ATTEMPTS` | `server/access.blood:173` | the person | no | built-in limit | yes |
| `OPENCHAMBER_RATE_LIMIT_NO_IP_MAX_ATTEMPTS` | `server/access.blood:174` | the person | no | built-in limit | yes |
| `OPENCHAMBER_RELAY_URL` | `domains/occapabilities/policy.blood:61` | the person | no | public relay | yes |
| `OPENCHAMBER_RUNTIME` | `server/access.blood:100` | desktop app | no | web | yes |
| `OPENCHAMBER_SKIP_ONBOARDING` | `domains/occapabilities/policy.blood:51` | the person | stand, life, lab | first-run screen shown | yes |
| `OPENCHAMBER_SKIP_OPENCODE_START` | `server/access.blood:165` | Linux/macOS CLI, Windows CLI, Docker | no | own OpenCode starts | yes |
| `OPENCHAMBER_SPACE_IDLE_STOP_FILE` | `server/space_inside.blood:26` | the server itself | no | set inside isolated spaces only | yes |
| `OPENCHAMBER_SPACE_PERMISSION_DEFAULT_FILE` | `server/space_inside.blood:27` | the server itself | no | set inside isolated spaces only | yes |
| `OPENCHAMBER_SPACE_PROJECT` | `server/access.blood:77` | the server itself | no | set inside isolated spaces only | no |
| `OPENCHAMBER_SPACE_TASK_TITLE_FILE` | `server/space_inside.blood:28` | the server itself | no | set inside isolated spaces only | yes |
| `OPENCHAMBER_SPACE_USER_TASK_TITLE_FILE` | `server/space_inside.blood:29` | the server itself | no | set inside isolated spaces only | yes |
| `OPENCHAMBER_SYSTEMD_UNIT` | `server/access.blood:84` | the person | no | not managed by systemd | yes |
| `OPENCHAMBER_TERMINAL_PATH` | `domains/octerminal/registry.blood:82` | desktop app | no | PATH of the server | no |
| `OPENCHAMBER_TRUSTED_PROXIES` | `server/access.blood:172` | the person | no | no proxy trusted | yes |
| `OPENCHAMBER_TUNNEL_CONFIG` | `server/tunnel_boot.blood:9` | Docker | no | no tunnel at start | yes |
| `OPENCHAMBER_TUNNEL_HOSTNAME` | `server/tunnel_boot.blood:11` | Docker | no | no tunnel at start | yes |
| `OPENCHAMBER_TUNNEL_MODE` | `server/tunnel_boot.blood:8` | Docker | no | no tunnel at start | yes |
| `OPENCHAMBER_TUNNEL_PROVIDER` | `server/tunnel_boot.blood:7` | Docker | no | no tunnel at start | yes |
| `OPENCHAMBER_TUNNEL_TOKEN` | `server/tunnel_boot.blood:10` | Docker | no | no tunnel at start | yes |
| `OPENCHAMBER_UPDATE_API_URL` | `server/access.blood:94` | the person | no | public update service | yes |
| `OPENCHAMBER_UPDATE_OWNER` | `server/main.blood:580` | every Linux/macOS package, Linux/macOS CLI, Windows CLI, npm API | no | no self-update | no |
| `OPENCHAMBER_VAPID_SUBJECT` | `server/push_runtime.blood:10` | the person | no | built-in address | yes |
| `OPENCHAMBER_VERSION` | `server/access.blood:160` | every Linux/macOS package, Windows CLI, desktop app, npm API | stand, life | version built into the server | yes |
| `OPENCODE_CONFIG` | `server/durable.blood:479` | Linux/macOS CLI, Windows CLI | life | files OpenCode finds itself | yes |
| `OPENCODE_CONFIG_CONTENT` | `server/durable.blood:476` | the person | life | files OpenCode finds itself | yes |
| `OPENCODE_CONFIG_DIR` | `server/durable.blood:477` | Linux/macOS CLI, Windows CLI | life | files OpenCode finds itself | yes |
| `OPENCODE_HOST` | `server/external_core.blood:73` | Linux/macOS CLI, Windows CLI, Docker | life | own OpenCode starts | yes |
| `OPENCODE_JWT_SECRET` | `domains/ocuisecret/native.c:27` | the person | no | secret kept in the profile | yes |
| `OPENCODE_PASSWORD` | `server/external_core.blood:129` | Docker | no | no password for a foreign OpenCode | yes |
| `OPENCODE_SERVER_PASSWORD` | `server/external_core.blood:130` | the person | life | same as OPENCODE_PASSWORD | yes |
| `OPENCODE_SKIP_START` | `server/access.blood:164` | Linux/macOS CLI, Windows CLI, Docker | stand, life | own OpenCode starts | yes |

Read in the usual way by both servers and passed on to OpenCode: `HOME` (`USERPROFILE` on Windows), `PATH`, `SHELL`, `XDG_*_HOME`, `TMPDIR`, `TZ`, `HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY`, `NO_PROXY`, `NODE_EXTRA_CA_CERTS`, `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `GH_*`, `GIT_SSH`, `GIT_SSH_COMMAND`, `DBUS_SESSION_BUS_ADDRESS`, `DO_NOT_TRACK`. Also `OPENCHAMBER_ENTERPRISE_MODE`, `OPENCHAMBER_ALLOW_NETWORK_ACCESS`, `OPENCODE_BINARY`, `OPENCODE_PORT`, `OPENCHAMBER_OPENCODE_PORT` and `OPENCHAMBER_INTERNAL_PORT`, whose names reach the code through a helper.

The launchers themselves read `OPENCHAMBER_HOST`, `OPENCHAMBER_PORT`, `OPENCHAMBER_UI_PASSWORD` and `OPENCHAMBER_UI_PASSWORD_FILE`.

## What the stands still set for themselves

`OPENCHAMBER_LOCAL_DICTATION`, `OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR` and, by default, a password. `parity/stand.ts` without `--managed` runs as Docker with a foreign OpenCode. A feature proven only there is not proven for the command, the app or a server without a password.
