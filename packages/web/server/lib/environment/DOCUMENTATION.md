# Environment

## Purpose

Environment variables the user gives OpenChamber for the processes it starts:
the managed OpenCode, Git, the terminal (and the project actions it runs),
worktree setup commands and `/api/fs/exec`. There are two layers:

- **user**: typed in Settings → General, for everything above;
- **project**: typed in Settings → Projects, plus an optional environment
  command (`direnv export json`, `devenv print-dev-env --json`, a script of
  `export` lines) whose output adds variables. Only for Git, the terminal,
  project actions, setup commands, exec and the shell commands agents run in
  that project and its worktrees.

The managed OpenCode server, project environment commands, agent shell
overrides and terminal sessions exclude `OPENCHAMBER_UI_PASSWORD` and
`OPENCHAMBER_UI_PASSWORD_FILE` after merging their variables. OpenChamber
also declines to reuse an OpenCode process that still has either variable.

## Modules

- `variables.ts`: pure helpers. The name rule (`isVariableName`) refuses
  `__proto__`, which fits the pattern but replaces an object's prototype when
  assigned as a key, and which no tool reads. Reading command output
  (`parseEnvironmentOutput`) recognizes devenv/nix JSON, flat JSON from
  direnv, `NAME=value` lines, and `env -0`. Only entries typed `exported` in
  nix output become variables; the builder's `var`, `array` and hook entries
  are its own shell state (IFS, PS4), not a child's environment. direnv's
  `null` for an unset name is skipped because an overlay has nothing to
  remove. The Nix build sandbox's own values are dropped: `HOME` when it is
  `/homeless-shelter`, and the temp variables when they point at
  `NIX_BUILD_TOP`. devenv's shell hook repairs them in a shell and a plain
  spawn has no hook, so a user's own HOME or temp value is left alone.
  `$NAME` and `${NAME}` expand against earlier lines and then the base
  environment; an unknown reference stays literal so a value is never
  emptied by accident, and only `\$` is unescaped so a Windows path such as
  `C:\Tools` survives. Output with no recognized variable answers null, so
  Settings can say the output was not understood instead of applying
  nothing. `overlayEnvironment` puts PATH-like values in front of the
  inherited list (duplicates dropped) and replaces everything else. It
  reuses the inherited spelling of a list variable (`Path` on Windows), so
  the child never gets both `PATH` and `Path`.
- `store.ts`: `<dataDir>/environment.json`, mode 0600, written atomically and
  by one writer at a time in this process. A write goes to a temporary file
  and is renamed, which keeps that file's mode, so a wider file left by an
  older version becomes 0600. A project's entry is keyed by its identity id
  (`storageIdOf`, `../project-identity`): `git_<hex>` for a repository, so
  every checkout of it shares the variables, secrets and command, or the
  path-derived project id (`path_<base64url>`, `path_sha256_<hex>`) for a
  folder without a remote. Callers keep passing the project id. A save
  through one checkout drops the command output kept for every checkout of
  that identity (`projectIdsSharing`). `adoptProject` moves an entry to
  another key when a project's identity changes, the target's value winning
  a clash; a joined entry over the variable limits is refused, so the
  source entry stays under its old key and the identity module keeps the move
  pending. The id pattern also keeps `__proto__` out of the projects record. The parsed document stays in
  memory because Git reads it on every command, polling included. This
  module is the file's only writer, and a failed read is not kept and is
  retried on the next call. A file that exists but cannot be read or parsed
  throws `EnvironmentStoreError`; it never reads as empty, because a write
  on top would erase every stored value. Patches: a string sets, `null`
  removes, an absent name stays. `secrets` are the values the user saved on
  an agent's `secret.run` card (`../openchamber-control/secret-run.ts`) or in
  Settings, per project or, under `user`, for all projects: `projectSecrets` and
  `userSecrets` read them for that command, `projectEntry` and
  `userVariables` leave them out, so no spawn gets them, and Settings
  (Projects → Environment, and General) lists their names, never a value, and
  adds, replaces and removes them. A value typed in Settings follows the card's
  rules (`isSecretName` and `isSecretValue` in `variables.ts`: a name of at
  most 64 characters; a value not blank, without NUL, at most
  `MAX_SECRET_VALUE_LENGTH`), checked by the two PUT routes, so it runs like one
  saved on a card. The store itself keeps the older, wider limits, so a secret
  saved before those rules still syncs, lists in Settings and removes;
  `secret.list` leaves out a name `secret.run` would refuse as an env. A
  `__proto__` name is refused rather than dropped, so no write answers
  success for a change it did not save. `onlyNewSecrets: true` in a patch is
  Settings' Add: under the write queue, a name that already has a saved value
  at that level throws `SecretExistsError` (the route's `409`
  `secret_exists`) and nothing of the patch is saved, so adding never
  overwrites a value; Replace and the card write without it. `removeSecrets` is the card's Forget: it removes names from both
  places in one write, only while each holds the value the card showed, and
  throws `EnvironmentConflictError` otherwise without removing anything.
  Inside an isolated space the store is created with `savesSecrets: false`
  and refuses any `secrets` change, since the container's file is not the
  host's and Settings would never show it. A version from before `secrets` drops them when it reads the file
  (zod strips unknown keys), and its next write leaves them out: going back a
  version loses the saved secrets, while the variables survive.
- `runtime.ts`: `createEnvironmentRuntime` decides what each spawn gets.
  `forDirectory(dir)` finds the project (a configured project containing the
  directory, or for a linked worktree the project at the same place in the
  primary checkout, read from the `.git` file because Git itself asks this
  runtime for its environment, and only while that worktree's git dir names
  the checkout back in its `gitdir` file, so a hand-written `.git` file, or a
  symlink to another worktree's, cannot claim another repository's variables or saved secrets) and layers user variables, command output,
  then project variables. The lookup runs only when the store holds a
  project's variables or command, so the Git polling of a user who
  configured nothing, saved secrets aside, pays nothing. `forOpenCode()` answers `opencode service set env` variables under
  the user variables. `forClaudeQuota()` reads only `CLAUDE_CONFIG_DIR`, with
  user over service over inherited precedence. It propagates Settings read
  errors so quota cannot silently substitute the default account. The service
  file stays best-effort, as it is for managed OpenCode. Enterprise mode reads
  only the inherited value, without consulting either overlay source.
  `applyToDirectory(dir, env)` is the overlay consumers
  call. `forAgentShell(dir)` answers command output and project variables
  only, for a project whose `agents` flag is on and never in enterprise mode;
  an agent's command counts as a user action, so it may run the command. `projectIdFor(dir)` answers the same project lookup alone, for the
  saved secrets. Before offering a session grant, `agentShellVariableNames`
  returns the names of the project variables the shell would receive. A dynamic
  environment returns `null` because the approval check cannot run a command to
  discover its output.
- `agent-shell.ts`: the project layer for agents' shell commands. OpenCode's
  `shell` `create.before` hook (since 2.2.4) runs before every shell command
  an agent or the user starts in OpenCode and may edit its environment. A
  managed plugin (`openchamber-agent-shell-env`, listed in the managed config
  beside the permission hook) and the external bridge plugin register it with
   shared code: it posts the command's working directory, the location's
  directory to resolve a relative one against, and the environment OpenCode
  built to `POST /api/openchamber/agent-shell-environment` (agent tool
  address and token, same-machine only), and sets the variables the answer
  names. The server overlays `forAgentShell` with `overlayEnvironment`, so a
  PATH-like value keeps the inherited entries behind the project's, and
  answers only the names whose value changes. A command whose environment
  has no PATH runs on another machine (OpenCode starts those from an empty
  environment), and gets nothing. `~` resolves to the home folder; another
  relative directory resolves against the location, since the hook runs
  before OpenCode resolves it and carries no session, so a session working
  outside its location with a relative `workdir` can land in the wrong
  project. After a command run the flag and enterprise mode are read again,
  so turning agents off during a first run sends nothing. Any failure, a timeout (20 s,
  above the command's own 15) included, leaves the command's environment as
   OpenCode built it.
   On Windows Desktop, the managed plugin can also replace the system
   Windows PowerShell executable with the PowerShell 7 Store alias. It does
   so only for local commands with the bundled server, no `SHELL` override,
   and no `shell` in the active OpenCode location's configuration.
- `composition.ts`: `composeEnvironmentRuntime` creates the runtime and hands
  it to Git and the Claude usage credential reader, which keep module-level
  references.
- `opencode-service-env.ts`: reads `env` from `service.json` in OpenCode's
  global config directory (the stable channel's file only). Not a published
  OpenCode contract; anything unexpected reads as no variables.
- `routes.ts`: `/api/environment` (user) and `/api/environment/projects/:id`
  (+ `/reload`). On the JSON-body allowlist in `server-frame/core-routes.js`. A
  project save drops the command output the runtime kept only when it
  changes `variables` or `command`; removing a saved secret keeps it, since
  background spawns read that cache without running the command.
  A `secrets` patch that carries a value is refused with `403`
  `insecure_connection` unless the request is encrypted or stays on this
  computer (`isSecureOrLocalConnection`: TLS here, HTTPS through a trusted
  proxy by `X-Forwarded-Proto` or RFC 7239 `Forwarded`, the relay, or
  loopback), so a value typed in Settings never crosses
  the network in the clear. A value outside the card's rules is refused with
  `400` and the reason. Both checks read the update's `secrets` before the
  rest of the update is parsed and count every entry whatever its type, so a
  value over plain HTTP is always the `403`, also next to an entry of the wrong
  type, and a secret too long even for a variable, or a value that is no
  string, gets the card's reason, not a generic invalid update. `null` removes from anywhere, since it carries no value, and
  `variables` are unchanged. Every answer carries `canSaveSecrets`, the same
  check for the request it answers, `false` inside an isolated space, and Settings shows its note in place of
  the value fields when it is `false`, instead of guessing from its own URL,
  which a proxy in front of the server would get wrong. Settings writes the
  store of the server its window is connected to: a hub's project list holds
  only folders on the hub (registering a session's project validates the
  directory there, so a `/nodes/…` path never lands in it), and a machine's
  saved secrets are edited on that machine. `/api/environment` is in both
  `HOST_ONLY_ROUTES` lists (`../nodes/policy.ts`, `../spaces/dispatcher.ts`),
  so a request naming a machine or space directory is refused instead of
  forwarded. The machine end refuses too: `marksHubRoute` marks every
  `/api/environment` request carrying a hub's client token, and each route
  answers a hub 403 `host_only_route`, so a hub that calls the machine directly
  reads and writes nothing there either.
  Saving or removing the user-level `CLAUDE_CONFIG_DIR` announces
  `openchamber:quota-credentials-changed` without any environment values, only
  when the effective home `forClaudeQuota()` resolves differs after the save.
  `/api/environment/claude-sign-in` answers the command that signs in to the
  Claude home OpenCode uses (`claude-sign-in.ts`), or `null` when a terminal here
  cannot reach it. Enterprise mode uses the same `forClaudeQuota()` rule.

## Who receives what

| Process | Variables | Wired in |
|---|---|---|
| Managed OpenCode | service env, then user (none in enterprise mode) | `opencode/lifecycle.js` `getUserEnvironment` |
| Claude usage credential reader | `CLAUDE_CONFIG_DIR` only: inherited, service, then user; inherited only in enterprise mode | `environment/composition.ts` `composeEnvironmentRuntime` |
| Git commands in `git/service.js`, hooks included (push, pull and fetch run through `git/network-operations.js` with its own scrubbed environment and get none) | user, command output, project; minus the names simple-git refuses and the repository-location names | `git/service.js` `configureGitEnvironment` / `buildGitEnv(directory)` |
| Terminal, project actions | user, command output, project | `terminal/runtime.js` `environmentRuntime` |
| Worktree setup commands | same as Git | `git/service.js` `runWorktreeStartCommand` |
| `/api/fs/exec` | user, command output, project | `fs/routes.js` `environmentRuntime` |
| Shell commands in OpenCode (the agent's shell tool, the user's `!` commands) | command output, project, over what OpenCode has; only while the project's "Give to agents' shell commands" is on (the default) | `agent-shell.ts` |

One managed OpenCode serves every project, so project variables never reach
its process; each shell command gets them through the hook instead. An
external OpenCode is not started by OpenChamber and gets the user variables
nowhere; it gets the project layer per command only while the bridge plugin
is loaded in it. MCP servers, LSP servers and provider calls run in
OpenCode's own process and get no project variables.
OpenChamber's own keys for OpenCode (password, managed config, agent tool
token, PATH entries it needs) are applied after the user's variables and win.

## Invariants

- **Values never leave the server.** Routes answer names and the command,
  never a value. Nothing logs a value, the command's stdout or its stderr; a
  failed run logs the project id and the reason only.
- **A spawn always goes ahead.** `forDirectory` never throws: a broken store,
  a failing command or a failed lookup applies what could be resolved and
  warns once per distinct message.
- **Failure is reported, not hidden.** A run that exits non-zero, times out
  (15 s), prints too much (4 MB) or prints nothing readable applies nothing
  from the command and is recorded for `projectStatus`, which Settings shows.
- **Only user actions run the command.** Work the user started (`refresh`):
  Git routes wrapped in `runAsUserAction` (commit, checkout, branch create,
  merge, rebase, cherry-pick, revert, worktree create, integrate), the
  terminal and project actions, exec other than cacheable Git reads, shell
  commands in OpenCode, and Reload in Settings. Reads the UI repeats on its own (Git status polling) use
  the kept result and never start a run, so an idle project costs nothing.
  The first user action in a checkout waits for the run; a result older than
  five minutes is used by the next user action while a fresh run happens in
  the background. Editing the project's settings drops what was kept, and a
  run that started before the edit is not kept.
- `refresh-scope.ts`: the AsyncLocalStorage flag behind `runAsUserAction` /
  `isUserAction`, so the Git service needs no extra argument between route
  and spawn.
- **The command is personal.** It is read only from `environment.json`, never
  from the repository's shared `.openchamber/project.json`, so a cloned
  repository cannot make the server run anything. Who can set it: anyone
  signed in to the UI, the same people who can open a terminal.
- **Git keeps its protections.** Names simple-git refuses in an environment
  (EDITOR, PAGER, GIT_SSH_COMMAND, GIT_ASKPASS, GIT_CONFIG_*, ...) are left
  out of the Git overlay, or every Git command would fail. So are the
  repository-location variables (GIT_DIR, GIT_WORK_TREE, GIT_INDEX_FILE, ...):
  OpenChamber names the repository each command works on.
  `GIT_TERMINAL_PROMPT` stays `0`.
- **Enterprise mode** (`../enterprise-mode.js`): no environment variables
  from this module reach OpenCode or an agent's shell command, since a
  variable can carry a provider key. Git, the terminal and exec still get
  the variables; they stay on this machine. The Store fallback still applies:
  it only selects a local executable and respects a shell set by the
  administrator in OpenCode's system config.

## Runtimes

| Runtime | Behavior |
|---|---|
| Web, hosted mobile, Capacitor | The server route; Settings sections render. |
| Electron | Same server, in process. |
| VS Code | No OpenChamber server: both Settings sections are hidden and nothing is applied to the processes the extension host starts. |

## Decisions

### Sync imports by storage identity

`importVariable` checks the current entry and writes the replacement under the environment write queue. It updates one named variable and secret without changing commands, agent settings or other names. `readSyncEntries` reads the file again so a malformed file cannot look like empty data. `subscribeChanges` reports published writes and identifies Settings edits.

### Why the managed hook uses the Store alias

Electron's Node reports `EACCES` for `stat` on the alias, so OpenCode skips it
during shell selection. The documented shell hook can use the alias directly.
Read the link and verify its target is an installed PowerShell package, but
launch the alias so an update can move the package. Read `shell` through
OpenCode's location-scoped config API so the fallback respects every config
layer. The entire fallback has one second, including the trust check that
precedes the config request. A failed or slow check keeps the shell OpenCode
chose without discarding the project's environment.

### Why agents get project variables per command and not through OpenCode's environment

OpenCode is one process for every project, so its environment cannot hold
one project's values. The shell hook sees each command's working directory
and environment, so the same project lookup the terminal uses picks the
values. A project can turn it off (`agents: false` in `environment.json`,
stored only when off) because an agent can print a value into the chat, and
the chat goes to the model's provider. The default is on: people who type
variables for a project expect agents working in it to see them.

### Why runtime errors keep property-access semantics

Store failures read `message` from the thrown value, including inherited
properties and non-Error objects. The runtime's guard permits property access on
every non-nullish value without promising a message type. Null and undefined
still throw a TypeError. The broader project-lookup catch keeps its original
Error check.

### Why the routes use a local HTTP contract

This workspace has no Express declarations. The routes describe only the HTTP
operations they use, following the other converted route modules. Request bodies
remain `unknown` until the store's exported patch parsers validate them. Store
updates also validate their input because JavaScript callers use them directly.

### Why command output keeps its coercion and own-key checks

JSON parsing establishes only JSON value types. The string guard keeps the original
`String(value) === value` test, including failures during coercion. Object and
array checks select flat or exported Nix variables. Own-key checks keep inherited
object members out of project lookups and variable expansion, including names
such as `constructor`.
