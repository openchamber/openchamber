# Permission modes

## Purpose

This module owns the per-session permission mode (Ask, Safety, Auto) for web, desktop and mobile runtimes and the OpenCode plugin that applies it. A session's mode is `metadata.permissions = { mode }` on its OpenCode record; OpenCode applies it inside its own `permission.evaluate` hook, so nothing answers permission requests from outside and a request that reaches a client waits for the user.

VS Code keeps its own on/off policy in the extension host (see *UI ownership*); nothing here runs there.

## Modes

These modes apply before approved `PermissionRequest` commands. A command can change the result within the administrator's limits.

- `ask`: every request OpenCode's rules ask about waits for the user unless a command decides it.
- `safety`: what OpenCode's rules ask about goes to the safety net; its "do not ask" runs the action, anything else shows the request with the reason. What the rules allow, a saved "Always allow" included, runs without the safety net.
- `auto`: nothing asks except a configured deny, which stays a deny in every mode.

A session without a mode follows its nearest ancestor that has one; with none in the chain, OpenCode's rules decide alone (the same as `ask`).

## Who writes the mode (`runtime.ts`)

- The composer's shield, a draft's choice, `/btw`, review and fork flows write through the UI's `patchSessionMetadata`.
- `setSessionMode` writes it for server callers: scheduled tasks (`execution.permissionAutoAccept` is Auto).
- New top-level sessions get `permissionDefaultMode` (Settings → Sessions, as the administrator's policy leaves it, see *Administrator's limits*) on `session.created` when they carry no mode yet; a mode the creating flow wrote wins, `ask` writes nothing. Inside an isolated space the default comes from the file the host keeps current (`readDefaultMode`, "Default permission mode" in `../spaces/DOCUMENTATION.md`).
- OpenCode copies a parent's metadata into a subagent. On `session.created` of a child, a copied mode equal to the parent's is removed, so the subagent follows the parent's later changes; a child created with a different mode keeps it.
- A fork keeps the mode OpenCode copied. A fork without one (forked from a subagent that inherited) gets the effective mode of its source on `session.forked`.

### Modes stored in settings before they lived in metadata

`permissionAutoAccept.sessions` in settings held the modes before 2.9 (booleans before the modes; `true` becomes `safety` when the old global safety-net switch was on, `auto` otherwise, resolved once and written back as modes). Nothing writes these to their sessions on start. Until a session's entry moves, it counts as that session's mode wherever this server reads the session and the session has no mode of its own: `sessionMetadataStore` reads (`withStoredFields`), the session list and single-session responses the proxy serves (`withStoredSessionMode`, through `../opencode/stored-session-state.ts`), `effectiveMode`, and the modes an older app reads (`legacy-clients.ts`). An entry moves into `metadata.permissions` and leaves settings:

- when its session starts a turn (a user `message.updated` or a `busy`/`retry` status on the event stream), before the agent's first action; a session OpenCode no longer has is dropped then. A turn in a session without a mode of its own moves the entry of the nearest parent that has one, since that is the mode the session follows;
- with any other metadata write this server makes to the session, because the stored mode is part of the record the write merges into. The entry itself leaves settings at the session's next turn.

A mode OpenCode could not take stays for the session's next turn. The permission hook reads only OpenCode's record, so a turn started while this server is down, or an action evaluated before the move lands, runs without the stored mode (as `ask`, or as the parent's mode for a subagent).

### Why a stored mode moves with its session's next turn and not all at once on start

OpenCode stamps `time.updated` on every metadata write and offers no write that keeps it. Moving every entry on start gave hundreds of months-old sessions the update time: they sorted above recent ones, read "now" in the sidebar, and restarted their retention clock. A turn stamps the session anyway, so a move at that moment changes nothing a person sees. Moving on open was rejected: a session a scheduled task or another client prompts would run without its mode, and opening a session is not activity either.

### Why the mode lives in session metadata and not in OpenChamber's settings

The plugin reads the mode where OpenCode already is, on every evaluation, without the server; Auto then works with OpenChamber unreachable, a change applies from the next action even mid-turn, and the mode follows the session across clients. The server-side responder it replaced answered requests after they appeared, so a card flashed in Safety and Auto.

### Why a subagent loses the copied mode and a fork keeps it

A subagent is part of its parent's work, so it follows the parent's mode live. A fork is a new line of work from that point, so it keeps the mode it was made in.

## Apps older than the server (`legacy-clients.ts`)

A desktop or phone app renders the UI it was built with, so it can be older than the server it talks to. Until the modes moved into session metadata, the UI saved a mode with `PUT /api/permission-auto-accept/sessions/:id`, read all of them with `GET /api/permission-auto-accept`, and held back the card of a request in a Safety or Auto session until the server reported it as left for the user. That UI keeps working against this server:

- `PUT` writes the mode through `setSessionMode` and `GET` answers the modes of every session, both in the old shape (`sessions` on/off, `modes`, `revision`). The modes come from the session index, which reads each session's `metadata.permissions.mode`, and for a session without one from the modes still stored in settings; `GET` waits for an index that is still being built and answers 503 when the session list could not be read, so the app keeps what it has. A `PUT` in that state still writes the mode and answers that one session without a revision, which an app that already holds modes ignores; the modes are announced once the index can be read again (retried every 5 seconds).
- A mode the administrator's policy does not allow is answered and announced as Ask, the way the session runs (*Administrator's limits*); the stored mode stays.
- Every `permission.asked` is announced as `openchamber:permission-auto-accept.left-for-user`. With the hook, a request that exists always waits for the user.
- A mode written by anyone (a current app, the default on a new session, a fork) is announced as `openchamber:permission-auto-accept.updated` with all modes, once per change.

Nothing is announced until an app has called one of the two routes: a current UI never does, and an old one reads the modes on every connect. A server inside an isolated space does not register any of this; the host no longer forwards a space's announcements, so an old app there would hide a card for good. VS Code answers the same paths in its webview and never reaches these routes.

### Why the old app also gets the announcements and not only the route

With the route alone the shield changes, and the first risky command in a Safety session hangs: the old UI hides the card and waits for a report that never comes. Without the modes announced, it shows Ask on a session another window or the default mode set to Auto.

### Why the revision is the clock

An old app ignores a snapshot whose revision is lower than the last one it applied, and a window that stayed open across the server update holds the previous server's counter. The time in milliseconds is above any such counter and keeps growing across restarts while the clock does not step back.

## Permission hook

`hook.ts` is the OpenCode plugin that applies a session's mode inside OpenCode, in its `permission.evaluate` hook, before a request exists. It reads the mode from the session's `metadata.permissions.mode`, else from the nearest ancestor by `parentID` (or, for a session OpenChamber linked to a parent without one, `metadata.openchamber.parentID`), on every evaluation, so a change applies from the next action. Without a mode anywhere in the chain it changes nothing. OpenCode settles `deny` before the hook runs, so a configured deny stays a deny in every mode. The hook acts only on an event whose `effect` is `ask`, OpenCode's own answer from the config and the saved "Always allow" rules; an `allow` returns before the session is read.

- `ask`: nothing changes.
- `auto`: `ask` becomes `allow`, without the server.
- `safety`: `ask` goes to the server. The server's `allow` allows, anything else asks with the server's `message` on the request. A server that cannot be reached, a failure, an answer that is not JSON or the 6-second timeout ask.

When a session in the chain cannot be read, the mode is unknown and the request asks, as the rules say. The route answers `allow` without judging an event that arrives with `effect: allow`: an OpenCode the user started keeps running the copy of the `openchamber` plugin it loaded until it restarts, and copies from before this rule send allowed actions too.

### Why Safety judges only what the rules ask about

Safety removes noise: it answers the cards the rules would raise, and what the rules allow runs as it would in Ask. Judging every shell command, file change, web fetch and MCP call as well was tried and held too many harmless commands (a read-only chain of `git log`, `rg`, `ls` and `gh api` scored 0.64 against the 0.6 threshold while the classifier's own kind was `read_only`), so users on the default config, which allows almost everything, got a card on every other action and switched to Accept everything. Protection beyond the rules comes back as separate work, once it holds far fewer harmless actions.

The plugin forwards the event as OpenCode gave it, `source` included, to `POST /api/openchamber/permission-evaluate`, which checks the agent tool's callback token like the limit-failover route and hands it to the routing runtime's `evaluateHookPermission` (`../routing/DOCUMENTATION.md`). The managed OpenCode config always lists the plugin. The `openchamber` plugin for an OpenCode the user started (`../opencode/external-plugin-bridge.ts`) carries the same hook and reaches the route through the bridge file's address and token. Unlike that plugin's tools, the hook stays on while no OpenChamber server owns the bridge file: the mode belongs to the session, so Auto still allows and Safety, with no safety net to ask, asks the user. It stays out of an OpenCode OpenChamber started (`OPENCHAMBER_AGENT_TOOL_URL` set), where the managed plugin applies the mode.

### Administrator's limits

The policy file (`../enterprise-mode.ts`) can set `permissionModes`, the modes a session may use (Ask always among them), and `permissionDefaultMode`. A session whose mode is outside the set runs as Ask: the stored mode stays, and acts again once the policy allows it. Every reader applies the limits where it reads (`withAgentPolicy`): the default on `session.created`, the settings clients get, the default written into each isolated space. The plugin reads `permissionModes` itself, from the policy file paths baked into its source, on every evaluation: a missing file limits nothing, a file it cannot read or parse, or a `permissionModes` that is no list of modes, allows Ask only. Several files (inside a space the host's `permission-default.json` as well) allow what all of them allow. The plugin checks only `permissionModes` itself. For a file broken elsewhere, the server writes `broken-policy.json` with Ask only beside each plugin. It refreshes this file when it writes the managed plugin or syncs the active external bridge. Both plugins count it as one more limits file. The agent can delete that file, which only matters while the administrator's file is broken. Inside an isolated space the host's `permission-default.json` is writable by the agent like everything there (`../spaces/DOCUMENTATION.md`, *Default permission mode*), so the limit in a space holds against the user's clicks, not against the agent. The UI offers only the allowed modes and shows a stored other mode as Ask.

When a rule asks and the administrator allows only Ask or excludes the stored mode, a command can still deny the action. It cannot approve it. An explicit rule allow stays eligible for normal hook evaluation.

OpenCode passes the same event to both evaluators. The mode evaluator records the original Ask in a shared `WeakMap` keyed by that event, along with a check that reads the current limits. The command evaluator sends `rule_effect: "ask"` to the callback if the mode already changed the result to allow. It checks limits again after the last asynchronous operation, so a new restriction also applies to a pending decision.

### Why the plugin reads the policy file and not a copy the server keeps

The agent can write the data directory, so a limits file kept there, like `settings.json`, could be loosened from inside a session. The policy file sits where only an administrator writes, and reading it per action holds the limit while OpenChamber is down and applies a policy change at the next action.

### Why the plugin catches every failure and has its own timeout

OpenCode gives the hook no timeout, and an error thrown in it fails the tool call. A Safety session that cannot reach its safety net asks the user instead. The timeout is 6 seconds and not the classifier's 4: the server reads the tool call (at most 1 second) before the classifier gets its own 4 seconds, and a plugin that gave up first would ask about an action the classifier allowed.

### Why the server reads the tool call and not the plugin

The hook's event carries the parts of a shell command OpenCode parsed (`git status`, `head -3`) without the connectors, and an edit's diff without the replaced text. The classifiers were measured on the full command. The plugin's session API cannot read a message; the server reads it through OpenCode's HTTP API within a few milliseconds while the call is still `running`.

## UI ownership

`packages/ui/src/stores/permissionStore.ts` reads a session's mode from its record in the sync stores (its own, else the nearest parent's) and writes it into the record's metadata; a click shows the new mode at once and the old one again if the write fails. The composer's shield cycles ask → safety → auto, skipping `safety` while no classification provider can run it. The shield stays on Ask, dims, and shows its lock reason in a tooltip and an info toast on click in two cases, told apart by the delivery `/api/config/external-opencode-plugin` reports (`permissionModesLockOf` in `usePermissionHookStore`, read again when the window regains focus and when the locked shield is clicked, cycling right away if the click's refresh unlocked it): an OpenCode the user started on this computer without the OpenChamber plugin loaded (`none`), where the message says where to add the plugin, and an OpenCode at an address that is not this computer (`remote`), which cannot load the plugin's hook from here, where the message says the modes need OpenCode on this computer. When `loadedInDirectory` is unknown (`null`), a local external OpenCode with the plugin in its global config stays unlocked even if `bridgeActive` is `false` (for example, a second OpenChamber instance on the same data directory), because the permission hook does not require this server to own the bridge file. A chat in an isolated space is never locked this way: the route describes the host's OpenCode, and the OpenCode inside a space is always managed by the server there, with the hook.

VS Code does not run this server. Its extension host persists an on/off policy and answers in the foreground (`bridge-permission-auto-accept-runtime.ts`, `sync/vscode-permission-auto-accept.ts`), so VS Code has only `ask` and `auto`; the store keeps that path behind `isVSCodeRuntime()`.

## Tests

`runtime.test.js`: the default on new sessions, a creating flow's mode winning, a subagent's copied mode dropped and its own kept, a fork's mode, `setSessionMode`, and the modes stored in settings (no write on start, the move on a turn, booleans, sessions gone, retry on the next turn, forks and subagents, the record a client reads). `hook.test.js` loads the generated plugin against a fake plugin context. `modes.test.js` covers the vocabulary. `legacy-clients.test.js`: the old route and announcements over a real session index.
