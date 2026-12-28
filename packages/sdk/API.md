# @openchamber/sdk — developer API reference

What third-party guest authors import and call. Source of truth: `[packages/sdk/src](https://github.com/openchamber/openchamber/tree/main/packages/sdk/src)`. Longer guides live in the [product docs](https://github.com/openchamber/openchamber/tree/main/packages/docs/content/docs) (`sdk.mdx`, `sdk/host.mdx`, `sdk/ui.mdx`) and in `[GUEST_SERVICES.md](https://github.com/openchamber/openchamber/blob/main/packages/sdk/GUEST_SERVICES.md)` for local services.

**Package:** `@openchamber/sdk`  
**API version:** manifest `apiVersion: 1`, wire envelope `v: 1`  
**Runtimes that load guests:** web, desktop and the mobile app (hosted mobile web and the native app). VS Code marks the catalog `unsupported`. On the phone a panel, its live screen, attach and a full-screen page show only when the manifest opts in (`panel.mobile`, page `mobile`); Work Status sections, UI blocks, popovers, file editors, slash commands and background actions need no opt-in.

Two entrypoints. See [Project knowledge](./PROJECT_KNOWLEDGE.md) for `knowledge` and [Workflow runs](./WORKFLOW_RUNS.md) for `workflows`.

| Import                | Role                                                           |
| --------------------- | -------------------------------------------------------------- |
| `@openchamber/sdk`    | Manifest parse, iframe protocol, `connectHost`                 |
| `@openchamber/sdk/ui` | Optional DOM drawing kit (buttons, fields, lists, popups) |


---

## Ship checklist (install fails without these)

`inspectGuestPackage` (Settings → Extensions install) checks the folder or zip **on disk**. Parse alone is not enough. No OpenChamber runtime compiles TypeScript: packaged desktop, `openchamber serve`, and the dev server all serve the built `.js` files as they sit in the package.


| Must exist                                                                       | When                                            | Failure code       |
| -------------------------------------------------------------------------------- | ----------------------------------------------- | ------------------ |
| Semver `version` on `package.json` (`1.0.0`)                                     | Always on install                               | `invalid-manifest` |
| `panel.entry` or `background.entry` HTML file | Every declared entry | `invalid-manifest` |
| Every relative `<script src="…">` `.js` from that HTML | Every declared entry | `missing-build` |
| File named by `panel.icon`                                                       | Only when icon ends in `.svg` (e.g. `icon.svg`) | `invalid-manifest` |
| File named by `service.entry` (e.g. `service/main.js`)                               | When `contributes.service` is set                 | `missing-build`    |
| Folder named by `opencodePlugin`, with `index.js` or `server.js` at its root, or a `package.json` whose `name` and `exports` lead to a file in it | When `contributes.opencodePlugin` is set | `invalid-opencode-plugin` |


**Icon.** Remixicon kebab name (`window`) needs no file. A package SVG path (`icon.svg`) must sit inside the package. URLs and absolute paths fail parse as `invalid-panel-icon`. Missing SVG on disk fails install as `invalid-manifest`.

**Panel JS.** Classic IIFE. The iframe cannot load ESM. Point `panel/index.html` at `./main.js` and ship that file.

**Service JS.** Same rule as the panel: `service.entry` must be compiled JS already in the package. `.ts` alone fails as `missing-build`.

Bundle with the SDK helper from the guest folder (`--node` targets Node for the service):

```bash
bunx openchamber-guest-bundle panel/main.ts panel/main.js
bunx openchamber-guest-bundle --node service/main.ts service/main.js
bunx openchamber-guest-check   # says what the host would refuse
```

Zip or folder for install should include at least: `package.json`, `panel/index.html`, `panel/main.js`, and any declared `icon.svg` / `service/main.js`. Skip `node_modules` and TypeScript sources. Zip and git installs land in `{dataDir}/extensions/{id}`. See also `[GUEST_SERVICES.md](https://github.com/openchamber/openchamber/blob/main/packages/sdk/GUEST_SERVICES.md)`.

---

## 1. `connectHost` — iframe client

```ts
import { connectHost, HostRequestError } from '@openchamber/sdk';

const host = connectHost();
```

Throws `HOST_UNAVAILABLE` when there is no `window`. Outside an iframe (`parent === self`) it still returns a client, but every call rejects with `HOST_UNAVAILABLE`. Call `dispose()` on teardown; in-flight RPCs then reject as `HOST_UNAVAILABLE`. Silent host for 20s → `HOST_TIMEOUT`.

### 1.1 Subscriptions (host pushes)

Each returns an unsubscribe function. State subscriptions replay the last known value from `ready` or the last dedicated push. Control activations and popover-close events are delivered only to current listeners.


| Method                         | Payload                 | Notes                                                        |
| ------------------------------ | ----------------------- | ------------------------------------------------------------ |
| `onReady(listener)`            | `HostReadyContext`      | First snapshot and later full refreshes                      |
| `onLocale(listener)`           | `string`                | The app's language tag (`ready.locale`): replays it, then fires only when the user changes the language. Optional on the `HostClient` type, so call it as `host.onLocale?.(…)` |
| `onDirectory(listener)`        | `string                 | null`                                                        |
| `onSession(listener)`          | `SessionSnapshot        | null`                                                        |
| `onSessionLifecycle(listener)` | `SessionLifecycleEvent` | `{ sessionId, phase }` — `started` / `completed` / `failure` |
| `onConnection(listener)`       | `GuestConnection`       | `{ connected, account }`                                     |
| `onSettings(listener)`         | `GuestSettings`         | Public extension and integration fields (`Record<string, string>`) |
| `onOpenCodePluginOptions(listener)` | `GuestOpenCodePluginOptionsSnapshot` | Non-secret effective options and `secretsSet` for this extension's `contributes.opencodePlugin`. Pushed live when edited in Settings or by the service; replays the last push. Optional on `HostClient`, like the two calls below |
| `getOpenCodePluginOptions()` | `Promise<GuestOpenCodePluginOptionsSnapshot>` | Reads the non-secret effective options and `secretsSet` for this extension's `contributes.opencodePlugin`. Requires `features.opencodePluginOptions` and the `opencodePlugin` grant |
| `setOpenCodePluginOptions(options, update?)` | `Promise<GuestOpenCodePluginOptionsSnapshot>` | Updates this extension's OpenCode plugin options (`{ unset?, replace? }`) and triggers a hot-reload when OpenCode reads OpenChamber's managed config (`applied: true`). Accepts declared fields only. Secret fields are write-only: the answer names them in `secretsSet`, and `replace: true` keeps a stored secret unless `unset` lists it or the update sets it. Requires `features.opencodePluginOptions` and the `opencodePlugin` grant |
| `onItem(listener)`             | `GuestItem              | null`                                                        | The item this surface was opened for: the chip (`AttachIssueRequest`), a message (`GuestMessageItem`), or a session (`GuestSessionItem`); `null` from the rail icon or + menu |
| `onStatusControl(listener)` | `{ id, value? }` | Host Work Status control activation. Register synchronously; only status frames with advertised status controls receive events |
| `onPopoverClosed(listener)` | `{ id, reason }` | Dismissal of this frame's anchored popover. Events go to the owner, are not replayed, and identify the opening being closed |
| `onLateGenerateResult(listener)` | `LateGenerateResult` | A `generate` answer that came after the frame that asked was gone (the user closed the panel, switched project, or the frame reloaded). `{ request, ok: true, result: { text } }` or `{ request, ok: false, code, error }`; `request` is what that frame sent. Each one goes to one frame of the same extension, surface and project in the same window, once. Requires `features.lateGenerateResults`; see Late generate answers below |
| `onResolve(handler)`           | `{ command, args }` → `Promise<AttachIssueRequest \| null>` | Answers a `contributes.commands` slash command. Return the chip to attach, `null` for nothing (the user sees a short notice), or throw (the message reaches the user). One handler at a time |
| `onBlock(listener)` | `GuestBlockCall` | The call a `block` frame draws: `{ name, args, answered }`. Replays, and again once answered. The arguments are written by a model: treat them as untrusted |
| `onTool(listener)` | `GuestToolCall` | The terminal tool call a `tool` frame draws: `{ callId, tool, status, input, output, metadata, error }` where `status` is `'completed' \| 'error'`. Replays immediately with `ready.tool` |
| `onServiceEvent(listener)` | `{ topic, data }` | What the extension's service sent with `emit`. Nothing replays: read the current state from the service first |
| `onAction(handler)` | `GuestActionItem` → `void \| Promise<void>` | Runs a `mode: "background"` message or session action. Register synchronously after `connectHost`. Await every operation; the frame is removed when the handler settles. Throw to report an error. One handler at a time; returns an unsubscribe function |
| `onFileOpen(listener)` | `FileEditorDocument` | File editors only: `{ path, name, readOnly, encoding: 'text', content }` or `{ ..., encoding: 'binary', bytes }` (a `Uint8Array`) of the file this frame edits. Replays the last file; the same file pushed again is not repeated. Registering also sends Cmd/Ctrl+S inside the frame to the host's save |
| `onFileSnapshot(handler)` | `'save' \| 'handoff'` → `FileEditorSnapshot \| Promise<FileEditorSnapshot>` | File editors only: return the whole edited file (`{ content, version }` for a text editor, `{ bytes, version }` for a binary one) and a version of the state it came from. `save` writes it; `handoff` moves it into the host's source view. Throwing fails that save. One handler at a time |
| `onFileSaved(listener)` | `version: string` | File editors only: the snapshot with that version is on disk. Answer with `reportFileChange({ dirty, edited: false })` so edits made during the write stay unsaved |


`ready.session` and `onSession` return the current session with optional `context` and `tokens` fields. `context` is `{ tokens, limit }` for the latest measured context fill: `tokens` counts the most recent assistant step, while `limit` is the context window of the model that answered that step, or `null` if unknown. It is `null` before a measured reply or after a compaction until another reply. `tokens` contains `{ prompt, output, reasoning, cacheRead, cacheWrite, cacheHitPercent }`, the cumulative session totals shown in the app. `prompt` includes uncached input and cache reads/writes; `cacheHitPercent` is `null` without prompt tokens. `tokens` is `null` before the session reports usage. Both fields update with the session and are optional for older hosts.


`HostReadyContext`


| Field          | Type                     | Meaning                                                                                  |
| -------------- | ------------------------ | ---------------------------------------------------------------------------------------- |
| `theme.mode`   | `'light'                 | 'dark'`                                                                                  |
| `theme.tokens` | surfaces, text, interaction states, `primary`, status colors, `font`, `fontSize` (the app's body text in px, follows the interface font size; absent from older hosts), `mono`, `radius` | Pass to `applyHostReady` before mounting UI |
| `locale`       | `string`                 | Host language tag                                                                        |
| `directory`    | `string                  | null`                                                                                    |
| `session`      | snapshot or `null`       | Title falls back to `id`. `busy` is live status. `model` is `providerID/id` when present |
| `surface` | `'panel' \| 'dialog' \| 'page' \| 'background' \| 'status' \| 'file' \| 'popover' \| 'block' \| 'tool'` | Where the host mounted this frame |
| `tool` | optional `GuestToolCall` | Present in a `tool` frame (`contributes.tools` with `output: "frame"`). Read-only terminal call `{ callId, tool, status: 'completed' \| 'error', input, output, metadata, error }` |
| `popover` | optional `{ id, data }` | Present in a host-created popover frame. `data` is bounded JSON from the owning frame |
| `connection`   | `{ connected, account }` | Integration link state; a tracker extension without an integration gets its tracker account |
| `settings`     | `Record<string, string>` | Declared keys only, without `secret` fields                                                                       |
| `item`         | `GuestItem               | null`                                                                                    | Set when the user clicked this guest's chip on the composer, ran one of this guest's `contributes.actions`, clicked an identifier or link it claims with `contributes.links`, or clicked the open control of a tool card it drew (`card.open`). Narrow with `isGuestMessageItem` / `isGuestSessionItem` / `isGuestAttachItem` / `isGuestLinkItem` / `isGuestToolItem` |


`theme.tokens` includes `primaryText`, `successText`, `warningText`, `errorText`, and `infoText`. The host computes these for text on neutral surfaces and the UI kit's tinted controls. Keep using the base colors for fills and `primaryForeground` for text on a solid primary fill.

`features` is optional and only advertises implemented host operations: `deviceStorage?: true`, `statusControls?: true`, `statusSummary?: true`, `popovers?: true`, `microphone?: true`, `lateGenerateResults?: true`, `openSessionAnchor?: true`, `serviceBytes?: true`, `modelPicker?: true`, `notify?: true`, `urlSchemes?: true`, `opencodePluginOptions?: true`, and `pageDirtyGuard?: true`. Optional syntax tokens are `syntaxKeyword`, `syntaxString`, `syntaxNumber`, `syntaxFunction`, `syntaxType`, `syntaxComment`, `syntaxVariable`, and `syntaxOperator`. `applyHostReady` exposes each as `--oc-syntax-*` and the matching legacy `--syntax-*` name, and clears a missing token on a later snapshot. Use a semantic-token fallback in guest CSS when supporting older hosts.

`applyHostReady` exposes the computed colors as `--primary-text`, `--success-text`, `--warning-text`, `--error-text`, and `--info-text`, with matching `--oc-*-text` aliases. These are required theme fields. Apply each `onReady` snapshot to update them when the theme changes.

`GuestItem` is `AttachIssueRequest | GuestMessageItem | GuestSessionItem | GuestSelectionItem | GuestFileItem | GuestDiffItem | GuestLinkItem | GuestToolItem`:

```ts
type GuestMessageItem = {
  kind: 'message';
  action: string;          // the action id from the manifest
  sessionId: string;
  sessionTitle: string;
  directory: string | null;  // the session's project directory
  messageId: string;
  role: 'user' | 'assistant';
  text: string;            // what the Markdown export renders for that message, at most 200 000 chars
};

type GuestSessionItem = {
  kind: 'session';
  action: string;
  sessionId: string;
  sessionTitle: string;
  directory: string | null;  // the session's project directory
  messages?: Array<{ id: string; role: 'user' | 'assistant'; text: string; createdAt: number }>; // oldest first; only with payload ["messages"] and the conversation grant. Same messages the Markdown export writes: the conversation plus context the user attached (`user`); OpenCode's own plumbing messages are left out
  truncated?: boolean;     // the oldest messages were dropped so the item stays under 2 000 000 serialized chars
};

type GuestLinkItem = {
  kind: 'link';            // the user clicked an identifier or link `contributes.links` claims, with action "open"
  identifier: string;      // what the key or `{id}` matched, e.g. "DEMO-12"
  url?: string;            // the clicked link without its fragment and other query parameters; for an identifier in text, the link the first fillable template names; absent without one, when the identifier lacks `urls.identifier`'s shape, or when `urls.origin` is a wildcard
};

type GuestToolItem = {
  kind: 'tool';            // the user clicked the open control of a tool card this extension's `contributes.tools` drew
  tool: string;            // the name the card's rule matched: what OpenCode reported for a direct call ("tasks_get"), or for a Code Mode script that made one call, that call with dots as underscores (tasks.get → "tasks_get")
  value: string;           // what `card.open.item` resolved to for that card or list row, at most 2,048 chars
};
```


Access tokens never appear in `ready` or in request results.

**Session lifecycle phases:** live `busy` / `retry` → `started`; `idle` → `completed`; unknown status → `failure` (not abort/crash).

### 1.2 Actions (RPC)


| Method            | Arguments                         | Returns                        | Behavior                                                                              |
| ----------------- | --------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------- |
| `toast` | `{ kind: 'info' \| 'success' \| 'error', message, copy?, dismiss?, persistent? }` | `Promise<void>` | Show a toast, optionally with host-owned Copy and OK buttons; see Toast buttons below |
| `notify` | `{ title, body?, tag?, showWhenFocused? }` | `Promise<GuestNotifyResult>` | Send a notification through the host's enabled channels. Requires `features.notify` in `ready` and approval of `contributes.capabilities: ["notify"]`. A repeated `tag` replaces the extension's previous alert. Returns `{ delivered: true }` when accepted or `{ delivered: false, reason: "extension-disabled" }` while muted in Settings → Notifications |
| `openUrl`         | `url: string`                     | `Promise<void>`                | Open an http(s) URL the way a chat link opens. With "Open issues and pull requests in OpenChamber" on and a project open, an issue or pull request link from GitHub, GitLab or another forge, or an item of a connected tracker, opens in the Tracker beside the chat (on the phone on the Issues and PRs board). In the desktop app with a project open, a local address (`localhost`, `127.0.0.1`, `[::1]`) opens in the browser panel beside the chat, and other links follow the user's setting for chat links; elsewhere the system browser opens it. A link in a scheme from `contributes.urlSchemes`, like `slack://channel?team=T1`, opens in the app the system has for that scheme once the user approved the list; a listed scheme the user has not approved is `NOT_GRANTED`, and any other scheme is refused. Hosts that open these set `features.urlSchemes` |
| `openSurface`     | `surfaceId: string, options?: OpenSurfaceOptions` | `Promise<void>` | Open a built-in panel such as `notes`, or your extension panel at `plugin:<id>`. See [Panel destinations](#panel-destinations). |
| `writeClipboard`  | `text: string`                    | `Promise<void>`                | Copy in the host (1–32000 chars)                                                      |
| `compose`         | `{ text, mode?: 'append'          | 'replace' }`                   | `Promise<void>`                                                                       |
| `attach`          | `AttachIssueRequest`              | `Promise<void>`                | Composer chip, alongside other attached items                                         |
| `startSession`    | `StartSessionRequest`             | `Promise<{ sessionId, sent }>` | Create session (+ optional worktree), write snapshot. `text` can become first message |
| `prompt`          | `{ text, send?: boolean }`        | `Promise<{ sent }>`            | Current session: omit/`false` = replace-compose; `send: true` = send                  |
| `sessionLink`     | `SessionLinkRequest`              | `Promise<void>`                | Add a link to a session without opening it |
| `sessionUnlink`   | `{ url, sessionId? }`              | `Promise<void>`                | Remove a link that this extension added |
| `close`           | —                                 | `Promise<void>`                | Dismiss an attach dialog or the calling popover. No-op on the rail |
| `oauthStart`      | —                                 | `Promise<void>`                | Open provider authorize URL (or first-party Linear)                                   |
| `oauthDisconnect` | —                                 | `Promise<void>`                | Drop guest tokens / Linear connection                                                 |
| `request`         | `{ method, path, query?, body? }` | `Promise<{ status, body }>`    | HTTPS call on declared `apiOrigin`. Host attaches auth                                |
| `serviceRequest`    | `{ method, path, query?, body? }`, or `bytes` in place of `body`, plus `responseType?` | `Promise<{ status, body }>`, or `Promise<{ status, bytes }>` with `responseType: 'bytes'` | Proxy to this guest's local service on loopback. `bytes` is a `Uint8Array` of up to 64 MiB each way; requires `features.serviceBytes` |
| `serviceStatus`     | —                                 | `Promise<{ status }>`          | `stopped`                                                                             |
| `tracker.list`     | `options?: GuestTrackerListOptions` | `Promise<GuestTrackerListResult>` | Items of this extension's own tracker: `query`, `cursor`, `state`, `people`, `priority`, `containerId`. Only with `contributes.tracker`; `NOT_GRANTED` otherwise. The provider is the extension's, never a name the call sends |
| `tracker.get`      | `id: string`                      | `Promise<GuestTrackerItemResult>` | One item with its description, comments, children and parent, its `fields` rows and its container's `kind`/`parent`, or `null` when it is gone |
| `tracker.filters`  | —                                 | `Promise<GuestTrackerFilterOptions>` | `{ name, stateFilters, people, priority }` as the tracker declares them; every read-only |
| `readFile`        | `path: string`                    | `Promise<{ content }>`         | UTF-8 text. Relative = inside the open project (`files`); `/…` or `~/…` = declared `filesystem` pattern |
| `writeFile`       | `path: string, content: string`   | `Promise<{ written: true }>`   | Atomic (temp + rename), creates parent folders. Same path rules                        |
| `listDir`         | `path: string`                    | `Promise<{ entries }>`         | `{ name, kind: 'file' \| 'directory' \| 'other' }[]`, sorted, capped at 2 000. Same path rules |
| `stat`            | `path: string`                    | `Promise<{ kind, size, mtime }>` | `kind` adds `'missing'`; a missing path is not an error. Same path rules              |
| `setBadge`        | `count: number \| null`          | `Promise<void>`                | Number on this guest's rail icon, 0–999 (clamped); `null` clears. Opening the panel clears it too. In memory only |
| `openCommit`      | `sha: string`                     | `Promise<void>`                | Show that commit of the open project in the host's Diff view (commit scope). 7–64 hex characters; the host reads the commit itself. `NO_DIRECTORY` without a project, `NOT_FOUND` for an unknown commit, `UNSUPPORTED` where the host has no Diff view. On the phone it opens the Changes tab on that commit |
| `openWalkthrough` | `{ base: string }`                | `Promise<void>`                | Show Changes Walkthrough on "This branch" of the open project's checked-out branch, compared with `base`: a branch name, a remote-tracking branch of the repository's bound remote (`origin/main`), or a full `refs/heads/…` / `refs/remotes/…` ref. A bare name takes the bound remote's copy when it has one, as the view's base picker does; a base written as a remote ref (`origin/main`, `refs/remotes/…`) must be that remote-tracking branch and never falls back to a local branch of the same name. Without a bound remote only local branches qualify, so a remote ref rejects there. The base becomes the branch's chosen base; the user can still change it or the scope, and nothing is generated until they click Generate. A base the repository does not have, another remote's branch, or the local branch itself rejects `NOT_FOUND` and changes nothing; the branch's own remote-tracking copy is accepted as an explicit choice. `NO_DIRECTORY` without a project, `NOT_FOUND` outside a repository or on a detached HEAD, `HOST_UNAVAILABLE` when the repository could not be read or its worktree is still being created, `UNSUPPORTED` on the phone, in Mini Chat and in VS Code. It works in the repository the view shows for the frame's folder, a nested one when that is selected. After `openSession` the extension's frames load again for the new chat, so save what to open with `storage` first and call it from the new frame once `onDirectory` reports the session's directory |
| `pickModel`       | `{ current?: { providerID, modelID } }` | `Promise<{ providerID, modelID } \| null>` | Show OpenChamber's own model picker and resolve with the model the user chose, or `null` when they closed it. Requires `features.modelPicker`; see [Model picker](#model-picker) |
| `setHeight`       | `height: number`                  | `Promise<void>`                | Content height in CSS px. The Work Status section sizes its frame to it, clamped to 24–480; taller content scrolls inside. Inline `block` and `tool` frames clamp it to 24–960 (`GUEST_BLOCK_HEIGHT_MAX`). A page docked to a shared surface grows or shrinks its dock to it (a width for a `left`/`right` dock), from 24 px up to half the panel. Other surfaces ignore it |
| `setStatusControls` | `GuestStatusControl[]` | `Promise<void>` | Replace host-rendered controls for this mounted status frame. Requires `features.statusControls`; old hosts reject with `UNSUPPORTED` |
| `setStatusSummary` | `string \| null \| undefined` | `Promise<void>` | Set or clear the short plain-text summary shown in the Work Status header while this section is collapsed (1 to 60 characters after trimming; `null`, `undefined`, or blank text clears). Requires `features.statusSummary`; unsupported surfaces and older hosts reject with `UNSUPPORTED` |
| `openPopover` | `GuestPopoverRequest` | `Promise<void>` | Open a sandboxed frame outside this frame's bounds, anchored to a rectangle in its viewport. Requires `features.popovers` |
| `closePopover` | `id, reason?: 'closed' \| 'escape'` | `Promise<void>` | Close this frame's matching opening, or the popover frame itself. A stale id cannot close a replacement |
| `setPopoverAnchorActive` | `id, active: boolean` | `Promise<void>` | Report anchor pointer/focus activity so the host can allow travel between the anchor and popover |
| `generate`        | `{ prompt, system?, maxOutputTokens? }` | `Promise<{ text }>`      | One-off text from the user's Small Model (capability `model`). No session, no history; the host picks the model. Waits up to 960 s |
| `reportFileChange` | `{ dirty, edited }`              | `void`                         | File editors only. `dirty` against the last saved version; `edited` when the document itself changed, which holds autosave back until edits stop |
| `requestFileSave` | —                                 | `void`                         | File editors only. Save now, as Cmd/Ctrl+S does |
| `reportFileUnsupported` | —                           | `void`                         | File editors only. This file cannot be opened here; the host shows its source and a notice |
| `reportPageDirty` | `{ dirty, reason? }`              | `void`                         | Full-screen pages only (`surface: 'page'`). Tells OpenChamber whether leaving or closing the page would discard unsaved changes (`reason` optional, up to 200 characters). Requires `features.pageDirtyGuard`; degrades silently as a no-op on older hosts |
| `dispose`         | —                                 | `void`                         | Remove listener, reject pending RPCs                                                  |


`AttachIssueRequest`

```ts
{
  providerId: string;  // usually panel id
  id: string;          // guest identifier, not a GitHub number
  title: string;
  url: string;         // http(s), or an app link like obsidian://open?vault=V&file=P
  text?: string;       // optional model context
  kind?: 'issue' | 'pull';  // default issue
  author?: string;
  branches?: { head: string; base: string };  // for pull
  data?: JsonValue;    // opaque, comes back as ready.item.data; not sent to the model
}
```

`url` is an `http(s)` address or an app link in any scheme `isAppUrlScheme` accepts (the scheme rules of `contributes.urlSchemes`; `file:`, `javascript:` and the like are refused). It needs no `urlSchemes` entry: the link is stored with the chip or session, survives a restart, and opening it later asks the user first, the way an app link in chat does. The same holds for `startSession`, `sessionLink` and `sessionUnlink`.

`data` is plain JSON (`string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }`). It is stored with the chip and the session snapshot and returned unchanged when the user clicks the chip. `JSON.stringify(data).length` must stay within `GUEST_ATTACH_DATA_MAX` (16 000): `clampAttachRequest` silently drops a larger `data`, and the host schema refuses the whole message if it arrives over the limit.

`StartSessionRequest` adds `projectId?`, `navigation?: 'preserve' | 'open'`, and `worktree?` to the attach fields. Navigation defaults to `preserve`. Without `projectId`, the current directory is used. With one, creation targets that registered project without switching the app first.

`worktree` is `false` or omitted for the target directory, `true` for a generated new worktree, `{ kind: 'existing', directory }` for a known worktree belonging to the project, or `{ kind: 'new', name?, baseBranch? }`. `name` names both the branch and worktree. Omitted name/base use the host's normal defaults. First-message model/agent/variant selection is captured when the call starts.

A created session returns `{ sessionId, directory, sent, linked, worktree? }`. `linked: false` means the session exists but saving the attached item failed. If a worktree was created but bootstrap or session creation failed, the result is `{ sessionId: null, sent: 'skipped', directory, worktree, failure }`, where `failure` is `bootstrap-failed` or `session-create-failed`. The worktree is retained. Inspect the result before offering Retry, which would otherwise create another worktree. The call waits up to 180 seconds; a timeout does not prove the server rolled back.

### Panel destinations

```ts
await host.openSurface('notes', { tab: 'todos' });
await host.openSurface('plugin:tasks-demo', { item: { kind: 'link', identifier: 'DEMO-12' } });
```

`notes` opens Project Knowledge. `tab` accepts `notes`, `todos`, or `plans` and changes the current selection even if Project Knowledge is already open. The selection lasts until it changes again or the app reloads.

Use `plugin:<id>` with your extension's manifest ID. The panel receives a `GuestItem` through `onItem`, just as it does when opened from an item chip. An open panel receives the new item without a reload. Leave `options` out to open a panel without changing its selection or item.

For `item` delivery, build the receiving panel with the SDK from the supporting release or later. The promise resolves when the receiving SDK confirms the item. On the phone, opening a destination switches to its workspace tab. When that switch unmounts the calling frame, as it does for a Work Status section, the destination still opens but the caller can't receive the result.

From the main window, both options also work when the context panel is detached. On the phone, `openSurface` opens the matching workspace tab. An extension panel needs `panel.mobile` in its manifest. Invalid options or an item addressed to another extension reject with `HOST_REJECTED`. Destinations in Mini Chat and outside the current project view reject with `UNSUPPORTED`. An unreachable detached window or an item the panel could not receive rejects with `HOST_UNAVAILABLE`. On desktop layouts, an open without a chat or project directory rejects with `NO_DIRECTORY`.

Destinations ship in the first release after 2.8.2; 2.8.2 and older hosts ignore `options`. If your extension relies on `{ tab }` or `{ item }`, set its manifest's `engines.openchamber` minimum to `2.8.3`, so 2.8.2 refuses it.

### Workspace lists and subscriptions

These methods extend the existing `sessions` capability. They expose registered projects on the connected server, session metadata and live state, and known worktrees. They do not grant conversation content or file access.

| Method | Result |
| --- | --- |
| `listProjects()` | `Promise<GuestProjectsSnapshot>` |
| `getProjectIcon(projectId)` | `Promise<GuestProjectIcon>`, the icon the sidebar shows |
| `listWorktrees(projectId)` | `Promise<GuestWorktreesSnapshot>` |
| `listSessions(projectId)` | `Promise<GuestSessionsSnapshot>` including known archived sessions |
| `onProjects(listener)` | `Promise<() => void>` |
| `onWorktrees(projectId, listener)` | `Promise<() => void>` |
| `onSessions(projectId, listener)` | `Promise<() => void>` |
| `openSession(sessionId, options?: { messageId?: string })` | `Promise<void>`, opens the chat and closes the page |

Pass `{ messageId }` to scroll to a message in that session. The chat opens at the end when the ID is omitted or the message cannot be found. The host acknowledges the navigation while the timeline may still be loading. Older hosts ignore the anchor. Use `onReady` with `features.openSessionAnchor` to detect whether the host supports it.

`getProjectIcon(projectId)` returns the icon the sidebar draws: `{ kind: 'image', mime, dataUrl, background }` for a custom project icon (already a data URL, with the background colour the sidebar puts behind it), or `{ kind: 'symbol', symbol, color }` for a preset. `symbol` is the project's preset key (`code`, `rocket`, ...), or `folder` when none is set; `color` is the resolved CSS colour. A missing or unreadable image, or one over 256 KiB, falls back to the preset. The image follows the host's current theme; call it again after a theme change.

Await subscription registration to handle refusal, then retain its returned unsubscribe function. Each subscription sends an initial snapshot, then changes. At most 32 subscriptions per iframe. `dispose()` releases them all. Unmount, disable, uninstall and runtime switch also release host subscriptions.

Snapshots carry `state: 'loading' | 'ready' | 'error'`; session snapshots also carry per-directory `coverage`. Loading/error may retain data. Only `ready` establishes complete empty success. Reads use existing shared stores and hydration, never a git scan per extension request.

Projects contain `id`, `name`, `directory`. Worktrees contain `directory`, `name`, `branch`, and `status: 'ready' | 'pending' | 'invalid' | 'missing'`. Session records contain `id`, `title`, `projectId`, `directory`, optional `agent`, `parentId`, `createdAt`, `updatedAt`, `archivedAt`, `worktree`, `activity`, `outcome`, `items`, `links`, `inWork`, and `unread`. Item references contain only this extension's `id` and optional `data`. `links` is every thread linked to the session, whoever linked it (the user, the agent through `session.link`, this extension or another), each with `title`, `url`, `kind: 'issue' | 'change'` (`change` is a pull, merge or change request) and `linkedAt`; read-only, and a change to it sends a new snapshot. Hosts older than this field omit it. `inWork` is `true` when the session sits in the sidebar's In work block and always `false` while the user has In work turned off; turning the setting on or off sends a new snapshot. Hosts older than this field omit it. `unread` is `true` when the session's last turn ended and nobody has opened the session since, the mark the sidebar shows; OpenCode keeps it, so it survives restarts and clears on every device the user reads it on. Hosts older than this field omit it. `tool` is what the session works with while `activity` is `running`: the tool call running now, or the one that ended last while the agent thinks about its result. It has `name` as OpenCode calls it (`read`, `edit`, `bash`) and `target`, the file or folder the call names relative to the session's `directory` (the bare name for one outside it), or `null` when it names none; a shell command's text never appears. It is `null` whenever the session does not run. `context` is how full the context window was after the session's latest step: `tokens` it held and `limit`, the model's window, or `null` when the host does not know it. It is `null` before the host has seen a step and after a compaction until the next step measures the window. Hosts older than these fields omit them. `tokens` is the cumulative session usage described above, or `null` before any nonzero usage; older hosts omit it.

`agent` is the session's agent name, available for both top-level sessions and subsessions with the `sessions` capability. It is omitted when the host has no agent name or predates this field. Agent changes send a new snapshot.

`activity` is `unknown`, `idle`, `running`, `retrying`, `waiting-permission`, or `waiting-question` (the agent put a form, a page or a secret card to the user and is waiting on the answer). `outcome` is the last observed `completed` or `failed` turn, or `null` when unknown or working. Outcomes are in memory for the latest 2,000 observed sessions, reset on runtime switch, and are not reconstructed from persisted history. A later idle event preserves an observed failure until another run starts. `completed` never means the extension's task is Done. Blocking-request contents and approve/reply actions are not exposed.

### Running shells

These methods need the `shells` capability. They expose the running shell commands in a scope — one session and its subagents, a registered project, or every session — and let the extension read their output and stop them. OpenChamber answers from its local store; no network read happens per request.

| Method | Result |
| --- | --- |
| `onRunningShells(scope, listener)` | subscription: the running shell commands in scope — one session and its subagents (`{ kind: 'session', sessionId }`), a registered project (`{ kind: 'project', projectId }`), or every session (`{ kind: 'global' }`) — oldest first, with each command's `background` flag, plus the ones that ended since OpenChamber started watching |
| `readShellOutput(shellId, { cursor?, tailBytes? })` | one page of a running or ended command's output; `tailBytes` is capped at 65536 |
| `stopShell(shellId)` | sends the agent the stop note first, then removes the command |

Await subscription registration to handle refusal, then retain its returned unsubscribe function. Each subscription sends an initial snapshot, then changes, and counts against the same 32-subscription limit as the workspace subscriptions. The snapshot is `{ kind: 'shells', scope, shells, ended }`, where `scope` echoes the subscription's scope; each shell is `{ id, sessionID, command, startedAt, background }`, at most 200, oldest first. `background` is `true` for a job the turn does not wait for, and `false` while the turn that ran it is blocked on it.

`ended` holds the commands in scope that OpenChamber saw running and saw end, oldest end first, at most 200 with the newest kept. Each adds `status`, `endedAt`, and `exit` when the command exited with a code. `status` is `exited`, `timeout`, `killed` (a signal), `stopped` (by a user: Stop in the app, `stopShell`, or aborting the turn that waited on it), or `unknown` (the end fell into a reconnect and OpenChamber only saw the command gone). The list lives in memory: it starts empty when the app loads and resets on a runtime switch, so keep anything you show across reloads in extension storage.

`readShellOutput` returns `{ output, cursor, skipped }`; omit `cursor` to start `tailBytes` before the end, and `skipped` says earlier output was dropped. OpenCode keeps an ended command's output until it evicts the command (the latest 25 ended commands per directory); a stopped command's output is removed with it. A shell OpenChamber has not seen, a stopped one, and one whose output OpenCode no longer keeps are `NOT_FOUND`; `stopShell` on a shell that is not running is `NOT_FOUND` too. An unapproved `shells` capability is `NOT_GRANTED`.

### Microphone

`openMicrophone()` needs the `microphone` capability and resolves to `{ stream, close, onEnded }`. `stream` is a `MediaStream` with one mono audio track carrying the user's microphone; hand it to an `RTCPeerConnection`, a `MediaRecorder` or an `AudioContext` as you would one from `getUserMedia`. The frame cannot call `getUserMedia` itself: its origin is opaque and the browser refuses it, so OpenChamber captures and streams the audio in.

Call it from a click inside your frame, because the audio inside the frame starts only from the user's gesture. Check `features.microphone` on `onReady` first; older hosts and hidden background frames answer `UNSUPPORTED`. One microphone is open per frame at a time, and a second call while it is open is `HOST_REJECTED`. The user or the system refusing access is `DENIED`, no input device is `NOT_FOUND`, an unapproved capability is `NOT_GRANTED`. The open waits up to 120 s, since the system may be showing its permission prompt.

`close()` stops the capture and ends the track; calling it twice is safe. `onEnded(listener)` hears the host stop on its own, with `revoked` when the user withdrew the grant or paused the extension and `device-lost` when the input device went away; the handle is closed by then. Reloading or removing the frame stops the capture too. Echo cancellation, noise suppression and auto gain are on, except on Android phones whose microphone stays silent with them.

### Model picker

`pickModel()` opens the model picker the composer uses, with its search, Favorites, Recent and provider sections, and resolves with `{ providerID, modelID }` for the model the user chose. It resolves with `null` when the user closes the picker without choosing. On the phone the picker is a sheet.

```ts
const model = await host.pickModel({ current: saved });
if (model) save(model.providerID, model.modelID);
```

`current` marks a model as the selected one; a model the user no longer has is ignored. The extension learns the chosen model's two ids and nothing else: no model list, no provider settings, no keys. No capability is needed. The picker lists the models of the frame's project and leaves out Auto and the models the user hid.

Call it from a click inside your frame: without one the call is `HOST_REJECTED`, so a page cannot put the picker in front of the user by itself. Check `features.modelPicker` in `onReady` first: an older host answers `UNSUPPORTED`, and so do a popover frame and a hidden background frame. The call waits for the user for up to `GUEST_MODEL_PICK_TIMEOUT_MS` (24 hours), where other calls give up after 20 s. One picker is open at a time, so a call while another is open is `HOST_REJECTED`. The picker closes with `null` when the frame that asked reloads, or when its extension is paused or removed. Ids are at most `GUEST_MODEL_PROVIDER_ID_MAX` (128) and `GUEST_MODEL_ID_MAX` (256) characters.

### Extension storage

`host.storage.get(key, options?)` returns JSON or `undefined` for a missing key. JSON `null` is a stored value. `set(key, value, options?)` and `delete(key, options?)` return `Promise<void>`; `keys(options?)` returns `Promise<string[]>` in sorted order.

Storage belongs to the extension on the connected server and needs no extra capability. Keys contain 1 to 128 characters, each serialized value is at most 64 KiB UTF-8, and the complete namespace is at most 2 MiB and 2,000 keys. Use a project ID in your key when data belongs to one project. Concurrent operations serialize on the server, writes are atomic, and read/write failures preserve existing data. An update or a reinstall keeps the namespace; uninstall deletes it, including for folder installs.

Omit `options`, or pass `{ scope: 'instance' }`, for this existing server-owned storage. `{ scope: 'device' }` stores data in the current browser profile, scoped by the host runtime, guest ID, and server-issued installation identity. Use it only after `onReady` reports `features.deviceStorage: true`. Older hosts reject device requests with `UNSUPPORTED`; the SDK never changes them into instance requests. Different runtime identities keep separate preferences even when a server copies an installation identity. URL aliases are not guaranteed to share data; saved host and relay connections follow the host's existing runtime identity rules. Device namespaces have the same 2 MiB and 2,000-key limits, and serialized preference content across the browser database has a 16 MiB limit; browser metadata has separate overhead. A successful uninstall makes an installation namespace inaccessible, but an offline profile may retain those bytes until site data is removed. Device storage is for preferences, not secrets, credentials, or SSO state.

### Full-screen pages

`contributes.page: true` reuses `panel.entry`; `{ entry: 'panel/page.html', title?: 'Board' }` uses separate package HTML and needs no `panel.entry`, so a package can be only a full-screen page; like a status section it then only hosts itself, and `page: true`, `attach`, `actions`, and `commands` still need `panel.entry` or `background.entry`. A page needs the same installed/approved/enabled state as a panel. The sidebar's Extension pages menu is the only page opener; `openSurface` does not open it. `ctx.surface` is `page`, `close()` closes it on desktop and mobile, and reload or runtime switch returns to chat. Pages use the existing sandbox and capabilities on web/desktop. On the phone a page shows when it opts in (`page: { …, mobile: true }`, or `page: true` with `panel.mobile: true`): it is listed in the sessions list's More menu and opens full screen with a back arrow, so lay it out for about 360px and touch. VS Code remains unsupported.

To protect unsaved form or editor state on a full-screen page, check `ready.features?.pageDirtyGuard === true` and call `host.reportPageDirty({ dirty, reason? })`. While `dirty` is `true`, OpenChamber prompts before navigating away, closing the page, or unloading/closing the browser tab or desktop window, and rejects guest-initiated `openSession` or `startSession({ navigation: 'open' })` calls with `HOST_REJECTED` if the user chooses to stay. Clearing dirty (`reportPageDirty({ dirty: false })`) or calling `host.close()` removes the guard immediately. Older hosts do not advertise `features.pageDirtyGuard`, and `reportPageDirty` is a silent no-op there.

### Work Status sections

`contributes.statusSection: true` reuses `panel.entry`; `{ entry: 'status/index.html', title?: 'Recent commits', height?: 160, defaultExpanded?: false, requiresProject?: true }` uses separate package HTML (`.html`, inside the package, built scripts checked at install). The object form needs no `panel.entry`, so an extension can ship only a section and no rail icon. `title` is 1 to 60 characters and replaces `panel.name` on the section header; the icon is `panel.icon`. `height` (24 to 480, default 120) is the frame height before your page calls `setHeight`. Omitted `defaultExpanded` preserves the existing expanded default; a saved user expansion choice still wins. `requiresProject` uses the actual Work Status directory and hides the section when no project is open. The section appears in the chat's Work Status panel and in its section chooser, where the user can hide it or move it. `ctx.surface` is `status`. The frame runs only while the panel is shown and the section is expanded, so keep no state in it that you cannot rebuild. It gets the same sandbox, directory, session, theme, grants, and service as a panel. A status-only package may declare `capabilities`, `service`, `integration`, `filesystem`, and a page with its own `entry`; `page: true`, `attach`, `actions`, and `commands` still need `panel.entry` or `background.entry`. Web, desktop and the phone, which shows the section in its Status tab without any opt-in; the frame is then the phone's width and `ready.device` says so. `apiVersion` remains 1; VS Code remains unsupported.

`setStatusControls` accepts zero to four declarations. A button is `{ kind: 'button', id, label, disabled? }`; a select is `{ kind: 'select', id, label, value, options, disabled? }`, with one to 16 unique options and a selected value in that list. IDs are kebab-case and at most 40 characters; labels are 1 to 60 characters; option values are 1 to 80 characters. Register `onStatusControl` synchronously after `connectHost`, then feature-gate `setStatusControls` with `features.statusControls`. Buttons receive no `value`; select events carry a declared value. The host rejects stale, unknown, disabled, or invalid controls. It accepts at most 20 changed control publications per second per frame and avoids semantic no-op updates. Controls exist only for the expanded, mounted status frame that registered them. Folding or hiding the section removes controls and listeners. A project change clears header controls; publish them again from `onDirectory`. Workspace subscriptions remain active. Old hosts return `UNSUPPORTED`; keep a body control visible until `setStatusControls` succeeds.

`setStatusSummary` sets optional plain text, 1 to 60 characters (`GUEST_STATUS_SUMMARY_MAX`) after trimming, shown in the section header while the section is collapsed. Pass `null`, `undefined`, or an empty or whitespace-only string to clear it; longer strings and non-string values reject with `HOST_REJECTED`. Check `features.statusSummary` in `onReady` first: non-status frames, popovers, hidden frames, VS Code, and older hosts reject with `UNSUPPORTED`. Folding still unmounts the iframe and keeps the last summary for the same installation, project, and session; switching sessions or projects, or updating the extension, clears it so a collapsed header never carries a stale value across work. While expanded, the header hides the summary and shows any status controls instead. The host accepts at most 20 changed summary publications per second per frame and coalesces identical values in the same scope. `ready.statusScope` numbers the project and session a status frame shows, and the SDK sends the latest number it received with each summary. A summary that reaches the host after a switch rejects with `HOST_REJECTED`, and the header stays empty until you publish for the new session. The SDK cannot tell which session your own asynchronous work was for: when a read started before `onSession` or `onDirectory` reported a switch, drop its result and publish a fresh one.

#### Sections the app draws

With `source`, the app draws the section itself and loads no frame: `{ source: { path: '/status', interval?: 2000 }, title?: 'Resources' }`. It needs `contributes.service`; a section with a source and no `entry` needs no `panel.entry` either. While the section is shown and expanded, the app sends `GET /status` to your service, then again `interval` ms (1000 to 60000, default 2000) after each answer. Switching sessions starts a new read even when the directory stays the same.

Both `GET` and `POST` carry `locale` (the app's language, such as `uk` or `pt-BR`), `directory` when Work Status has a directory, and `sessionId` when it shows an open session. The host owns `sessionId` and drops any value in the source path for a draft without a session. Older hosts may omit `sessionId` for open sessions too. Answer `GET` with JSON:

```json
{
  "rows": [
    { "kind": "line", "id": "cpu", "label": "CPU", "content": { "kind": "bar", "value": 25, "tone": "info" }, "value": "25%" },
    { "kind": "line", "id": "app", "label": "OpenChamber", "value": "1.6 GB",
      "content": { "kind": "chart", "values": [1.5e9, 1.6e9], "unit": "bytes", "step": 2, "tone": "accent" } },
    { "kind": "line", "id": "web", "label": "web", "dot": "success",
      "content": { "kind": "chips", "chips": [{ "id": "port-5173", "label": ":5173", "url": "http://localhost:5173" }] },
      "actions": [{ "kind": "button", "id": "stop-web", "label": "Stop", "variant": "destructive", "confirm": "Stop web?" }] },
    { "kind": "note", "id": "hint", "text": "Docker isn't running.", "tone": "warning" }
  ],
  "controls": [{ "kind": "button", "id": "refresh", "label": "Refresh" }],
  "summary": "CPU 25%"
}
```

A `line` has a `label` and optionally an `icon` (a Remixicon name; an unknown one is left out), a status `dot`, one `content`, a `value` with `valueTone`, a `badge` `{ label, tone? }`, a `tooltip`, and up to two `actions`. `content` is a `bar` (`value` 0 to 100), a `chart` (`values` oldest first, at most 120; `max`; `unit` `bytes`, `percent` or `count` for the hover label; `step` seconds between points), `chips` (one to six, each with an optional `http(s)` `url` the chip opens), `text`, or a `segmented` choice of two to four options. Actions are a `button` (`variant` `default`, `outline` or `destructive`; `confirm` asks on the first click and acts on the second), a `switch` (`checked`), or a `select`. A `note` is a line of text, `muted` by default or tinted `info`, `warning` or `error`. `controls` are header controls in the `setStatusControls` shape. Tones are `default`, `muted`, `accent`, `success`, `warning`, `error` and `info`; the app takes their colours from its theme. At most 16 rows. Row ids are unique, and so are control ids across the whole answer. Types: `GuestStatusView` and friends in `@openchamber/sdk`; the app checks answers with `guestStatusViewSchema` from `@openchamber/sdk/schemas` and shows an error instead of an answer that does not parse.

`summary` is optional plain text, 1 to 60 characters after trimming. The collapsed header shows the last successful reading for that project and session. The app learns the value while the section is open and stops reading when it folds. A successful response that omits `summary` clears it. Omit `summary` to support older clients that already understand `source`; they reject responses containing the field even when connected to a newer server.

When the user activates a control, the app posts `{ "id": "stop-web" }` to the same path, with `value` for a choice (`on` or `off` for a switch). While the original section remains open, the app reads it again after your reply. Answer 2xx when it worked. A non-2xx reply can provide `{ "message": "..." }` for the app's error toast. The choice shows at once and stays until a reading taken after your answer.

Keep `entry` beside `source` to support OpenChamber versions that predate it: they ignore `source` and load the frame. Web, desktop and the phone, like every status section; VS Code remains unsupported.

### File editors

`contributes.fileEditors` lists up to 8 editors: `{ id: 'canvas', title: 'Excalidraw', match: ['*.excalidraw', '*.excalidraw.md'], entry: 'editor/index.html' }`. `match` holds 1 to 16 file-name patterns, compared case-insensitively with the name only (no `/`); `*` is any run of characters, `?` one, and a pattern must have at least one character that is not a wildcard. `entry` is package `.html` with built scripts, checked at install. `content` is `"text"` (the default) or `"binary"`: a text editor claims only text files and gets the text with `\n` line endings (the host restores the file's own on write); a binary editor claims any matching file, gets its bytes as a `Uint8Array`, returns bytes, and has no source view, and the host saves its unsaved changes before it moves to or from fullscreen. When the user opens a matching file in Files, the viewer loads your page instead of its own preview; the first enabled, approved extension in the list wins, ahead of the built-in viewers. `ctx.surface` is `file`. The phone's Files tab opens your editor too, without an opt-in, at the phone's width.

The host keeps the file. It hands you the text (`onFileOpen`), asks for the edited text when it saves or when the user switches to the source view or fullscreen (`onFileSnapshot`), and tells you which snapshot reached the disk (`onFileSaved`). Saving, autosave, the unsaved-changes prompt, line endings, and external changes are the host's. Your page never reads or writes the file and needs no `files` capability for it. Report every change with `reportFileChange`; `createFileSaveTracker(version)` does the dirty bookkeeping. A file you cannot open goes back with `reportFileUnsupported`. Files over 20 000 000 characters (text) or bytes (binary) stay with the host's own view, and a snapshot over that is refused. An editor that hands back the wrong kind (text from a binary editor or bytes from a text one) fails the save. The page is reloaded, with the file handed over again, when the file changes on disk, the user discards changes, or the editor moves to or from fullscreen. A file-editor-only package may declare `capabilities`, `service`, `integration`, `filesystem`, and a page with its own `entry`; `page: true`, `attach`, `actions`, and `commands` still need `panel.entry` or `background.entry`. Web, desktop and the phone's Files tab; `examples/checklist-editor` is a complete editor.

`sent` **values** (`startSession` / `prompt`): `sent` | `no-model` | `skipped` | `failed`. After `no-model` / `failed` on `startSession`, the session still exists.

**Session links.** `SessionLinkRequest` takes the attach fields and an optional `sessionId`. Both calls use the frame's current session when `sessionId` is omitted. An explicit target must be in the frame's project. This includes archived sessions and sessions in that project's worktrees. `sessionUnlink` takes the URL as passed to `sessionLink` or `startSession`. Linking an existing URL does not claim it. Links from the user, another extension, or an older host that did not record an owner stay in place; a `sessionLink` of the same item your extension linked on an older host refreshes its fields without making it removable. A session moved out of the project during the call gets `NOT_FOUND`, with nothing changed. `ready.features.sessionLinks` describes the frame host (the app drawing your frame); without it, `sessionUnlink` and a `sessionLink` with `sessionId` reject with `UNSUPPORTED`, because an older host would drop the `sessionId` and link the open session. A frame host newer than its OpenChamber server sets the flag, but the server predates these calls: a plain `sessionLink` still works, and `sessionUnlink` or a `sessionLink` with `sessionId` reject with `HOST_REJECTED` and change nothing.

**File path rules** (`readFile` / `writeFile` / `listDir` / `stat`): a relative path (`README.md`, `src/x.ts`, `.`) is joined to the project that is open when the call runs and needs the `files` capability; no open project is `NO_DIRECTORY`. A path starting with `/` or `~/` is outside the project, must match one of the package's `contributes.filesystem` globs, and needs the `filesystem` capability. Any `..` segment, a backslash, or a symlink that leads out of the allowed tree is `BAD_PATH`. The host compares canonical (realpath) paths, so `/tmp/x` on macOS is checked as `/private/tmp/x` and a pattern's literal prefix is canonicalized the same way. Content over 2 000 000 characters is `FILE_TOO_LARGE` in both directions; an OS permission refusal is `DENIED`.

`request` **/** `serviceRequest` **rules:** `method` is `GET` | `POST` | `PUT` | `PATCH` | `DELETE`. `path` must start with `/`, no scheme, stay on the declared origin (cloud API or service loopback). Guest parses `body` as JSON when needed.

**Bytes to and from a service.** `serviceRequest` moves a whole file in one call. Pass `bytes` (a `Uint8Array`) in place of `body` and the service receives exactly those bytes as the request body, with `Content-Type: application/octet-stream`. Pass `responseType: 'bytes'` and the result is `{ status, bytes }` with the service's answer untouched, whatever its content type; without it the answer is decoded as UTF-8 text into `body`, as before. The two are independent: send bytes and read text, send text and read bytes, or both. Each direction carries at most `GUEST_SERVICE_BYTES_MAX` (67 108 864 bytes, 64 MiB): more `bytes` is `FILE_TOO_LARGE` before anything is sent, and a larger answer is `RESPONSE_TOO_LARGE`, dropped whole. `bytes` cannot go with `body` or with `GET` (`HOST_REJECTED`). A call that carries bytes either way waits up to `GUEST_SERVICE_BYTES_TIMEOUT_MS` (300 s) for the host and for the service, where a text call waits 20 s. Check `features.serviceBytes` in `onReady` first: an older host would drop the bytes and send the request without them, so the client refuses with `UNSUPPORTED`. A frame host newer than its OpenChamber server answers `HOST_REJECTED`. `request` stays text only.

### Toast buttons

`ToastRequest.copy` is an optional boolean or `{ text: string }`. `true` copies the displayed message; an object supplies the clipboard value. `false` or omission adds no Copy button. The custom text must contain 1 to `GUEST_CLIPBOARD_TEXT_MAX` characters, with whitespace preserved. The displayed message is trimmed and must contain 1 to `GUEST_TOAST_MAX` characters. The client rejects invalid text lengths as `HOST_REJECTED` before sending; the host independently validates the wire payload.

`dismiss: true` adds OK. `persistent: true` disables automatic expiry and always adds OK regardless of `dismiss`, so every persistent toast can be closed. Omitted or false `persistent` retains the host's usual duration.

Copy leaves the toast open, reports success on the button, and shows a retryable error when the clipboard fails. OK dismisses only its own toast. Buttons use the host's locale and clipboard helper. They retain only the supplied text and toast identity, work after guest disposal or a runtime switch, and never call back into the extension. The `toast` promise resolves after display acknowledgement, without waiting for a click. Web and desktop use the same behavior; extension support on other runtimes is unchanged.

### Blocks in the chat

`contributes.blocks` adds components agents write in a UI block, drawn by your page with the grants of your panel. `host.onBlock` gives the call. `host.setHeight` sizes the frame, up to `GUEST_BLOCK_HEIGHT_MAX`. Set `answers: true` on a component that answers: agents are told to ask with it, a waiting page adds no Send button, and the block offers a note the agent reads with the answer; a note alone also answers, with `answered` holding its text. `host.answerBlock(text)`, called from a click, hands the agent `text` as a block's button does and starts its next turn; one answer per block, up to `GUEST_BLOCK_ANSWER_MAX` characters, and `answered` shows it after a reload. Without a click, or on a block that cannot take an answer, it rejects with `HOST_REJECTED`. The phone draws blocks too, without any opt-in, at the reply's width (about 360px).

Arguments default to strings. List the names your frame reads with `JSON.parse` in `jsonArgs`, for example `"args": ["title", "spec"], "jsonArgs": ["spec"]`. The names must be unique and already in `args`, which still sets the positional order. Only those arguments accept unquoted JSON values. The host serializes those values to JSON text and passes any string as written, so `onBlock` still receives `Record<string, string>`. A CSV argument stays string-only. Hosts without `jsonArgs` support reject the new manifest field; set `engines.openchamber` to the first release you support that accepts it.

### Inline widgets

`contributes.inlineWidgets` draws small host-made widgets inside assistant text: a link your `triggers.urls` match becomes the widget once the reply settles. Each part is `{ "icon" }` (an app icon name or your icon pack's `id:pack:icon`), `{ "text", "tone"?, "mono"? }`, `{ "badge", "tone" }`, `{ "button": { "icon"?, "label"?, "title", "action" } }` or `{ "progress": { "value", "max" } }`; `tone` is one of `neutral`, `info`, `success`, `warning`, `error`. The widget shows your service's answer when you declare `content`, else your template with `{arg}` placeholders filled, else your icon and the identifier. A spec that fails the schema is dropped: the app draws the template or the plain link instead.

Your service answers `POST <content.path>` with body `{ "name", "args" }` and a JSON widget, within 5 s and 64 KB. An action `{ "service": { "path", "body"? } }` is posted as JSON to your service when the user clicks; answer 2xx for success. After a successful service action the app asks `content.path` again. `{ "block": { "name", "args"? } }` opens that block in a popover (below), and `{ "url" }` opens a link as a click would. A plain click on the widget runs its top-level `action`; without one it follows its link. Args come from what an agent wrote: treat them as untrusted, as with links.

### Blocks in a host popover

An inline widget's action can open one of your blocks in a popover the host anchors to the widget (*Inline widgets*). The block's call has the action's args and `placement: "popover"`; `answered` is `null` and `answerBlock` rejects with `HOST_REJECTED`. The popover is about 520px wide, `host.setHeight` sizes it up to 480px, and the block scrolls past that. When the widget stands for a link, the host draws the link under the block with a button that opens it the usual way. Escape, an outside click, scrolling the chat, and a host dialog close it, as for anchored popovers; Escape inside the block needs this SDK version. On the phone it opens in the bottom sheet.

### Lead icon packs

Set `"iconPacks": ["pixel/icon-pack.json", "mono/icon-pack.json"]` under `openchamber.contributes` in `package.json`. List 1 to 8 distinct JSON files relative to the extension root. Keep the extension identity and omit both runtime entries for a resource-only extension. Icon packs request no capabilities.

Each JSON file holds one pack. This example reads `mono/icons/cat.png` and `mono/details/cat.png` when saved as `mono/icon-pack.json`.

```json
{
  "id": "mono",
  "name": "Monochrome",
  "tint": true,
  "icons": { "cat": "icons/cat.png" },
  "details": { "cat": "details/cat.png" }
}
```

With `tint: true` each icon is a mask painted in the color the user picks for the lead, and an optional `details` image with the same key is drawn over it in its own colors. Without `tint` the PNGs keep their own colors, the color controls are hidden and `details` is not drawn. Every `details` key must exist in `icons`. The picker shows the icons in the order of the file and uses the icon ID as the label.

Each pack has a unique ID within its extension and 1 to 256 icons. Pack and icon IDs start with an ASCII letter or digit and allow letters, digits, dots, underscores and hyphens up to 128 characters. Keep IDs stable across updates. A saved pick uses `extensionId:packId:iconId`. Each JSON file fits in 128 KiB and each PNG in 1 MiB and 512x512 pixels. Symbols are drawn at 14 to 26 CSS pixels, so 64x64 to 128x128 is enough. Unknown keys in the JSON file are ignored.

Keep each JSON and PNG path within 500 characters and 16 directories, counting from the extension root. Use relative paths with `/` separators. Start paths with an ASCII letter or digit. Names may contain ASCII letters, digits, underscores, hyphens and dots, with no leading dot on any file or directory.

### Background actions

`contributes.actions[].mode` accepts `"open"` or `"background"`. Omitted mode keeps the existing panel/dialog routing and `onItem` delivery. Background actions load `background.entry` when declared, otherwise `panel.entry`. They never use separate attach-dialog HTML. They run on web, desktop and the phone, including connections through the private relay; VS Code does not load extensions. On the phone an open-mode action needs `panel.mobile: true`, a background action does not.

`contributes.background` is `{ entry: "<package-local .html>" }`. It starts on demand for an action or command and adds no visible UI. With a background entry, `panel.entry` may be omitted: there is no rail icon, attach picker, or full-screen page, but background actions, slash commands, storage and granted APIs work. Identity remains in `panel.id/name/icon`. Open-mode actions, `page: true`, and enabled `attach` require `panel.entry`; a page with its own `entry` does not; invalid combinations fail as `invalid-panel`. `tools`, `toolAccents`, `providerLogos` and `iconPacks` work without either entry. Invalid background paths or a missing entry field fail as `invalid-background`.

When both entries exist, the visible panel cannot register the slash-command resolver: the hidden background entry handles `onResolve` and receives `surface: "background"`. Existing panel-only commands retain their current behavior. Clicking an attached chip from a background-only extension shows a no-panel notice; its browser action remains available.

Every background click mounts a fresh sandboxed iframe and sends one `action` request with an invocation `id` and a `GuestActionItem` payload. `host.onAction` receives that message or session item and sends `action-result` with `{ ok: true }` when the handler finishes, or `{ ok: false, error }` when it throws. The error is limited to `GUEST_RESOLVE_ERROR_MAX` characters. The host validates the reply and accepts only the matching invocation from that frame. It sends no acknowledgement for `action-result`.

`ready.surface` is `"background"` and `ready.item` is `null`. Context updates never replay the action. The session and directory context remain scoped to the clicked target; the item itself is the snapshot captured at click time. Calls that explicitly write the composer still write the currently visible composer. `close()` is a no-op in a background frame; returning from the handler completes the action.

The 20-second deadline covers loading and execution. At most eight background invocations may run concurrently. Completion, failure, timeout, disabling, lost approval, extension update/removal, runtime switch, and host unmount release the frame and its listeners. Late messages are ignored. Already completed or server-accepted effects are not undone, and the host does not automatically retry actions. A background action has the same declared capabilities as its extension. It does not hide the extension's rail icon.

See [Actions without opening a panel](./README.md#actions-without-opening-a-panel) for a toast example.

### Late generate answers

A model can take minutes, and the user may close the panel, switch to another project, or reload the frame before `generate` answers. The request still runs to the server's deadline; there is no cancellation. When the answer arrives and the frame that asked is gone, the host keeps it. The next frame of the same extension on the same surface, in the same project and the same window, receives it through `onLateGenerateResult` as soon as it registers a listener; an answer that lands while such a frame already listens arrives at once. Each answer is handed over once. One that reaches the frame after its last listener was removed waits in the SDK for the next listener in that frame. A failed generation is kept as `{ ok: false, code, error }`, so the extension can say what happened. Hidden frames (background actions, and a panel entry the host loads only to answer a slash command) do not advertise the feature: they neither receive kept answers nor leave their own behind.

`request` is the trimmed `{ prompt, system?, maxOutputTokens? }` the frame sent; use it to tell which of your requests this answers. The extension decides what to show; the host shows nothing of its own.

The host keeps answers in memory for one hour, at most 8 per extension, the oldest dropped first. A page reload, an app restart or another window starts empty: the request belongs to the window that sent it. Disabling, removing or reinstalling the extension, or withdrawing its `model` approval, drops its kept answers. Older hosts do not advertise `features.lateGenerateResults` and never deliver them; the SDK then sends nothing. Extension frames load on web, desktop and the phone, directly or through the private relay; VS Code does not load extensions.

```ts
host.onLateGenerateResult((late) => {
  if (late.request.system !== SUMMARY_SYSTEM) return;
  if (late.ok) showSummary(late.result.text);
  else showError(late.error);
});
```

### Anchored popovers

`openPopover` accepts `{ id, anchor: { x, y, width, height }, width, height, side?, focus?, data }`. The anchor uses CSS pixels relative to the calling iframe's viewport. Width is 160..640 pixels, height is 48..480 pixels, and `data` is JSON limited to 16,000 serialized characters. IDs contain 1..80 ASCII letters, digits, underscores or hyphens. Use a new id for each opening. `side` is `left`, `right`, `top` or `bottom`, defaulting to `left`; the host flips or shifts the card to fit the viewport. `focus` defaults to false, so pointer previews do not take keyboard focus.

The host loads the caller's existing package entry in a fresh `sandbox="allow-scripts"` iframe with `surface: 'popover'`. Render the card from `ready.popover.data` instead of mounting your ordinary page. Apply subsequent theme snapshots without repeating data loads. The child inherits the extension's approved capabilities and existing host APIs. It cannot open another popover or choose an entry, URL or HTML document.

Visible web and desktop panel, page and status frames can advertise this feature, and so can the phone's. Dialogs, background frames, file editors, popovers and VS Code do not. On the phone the popover opens in the app's bottom sheet instead of beside its anchor: the sheet's width, the requested height within the sheet's limit, `setHeight` as usual. The sheet stays until the user closes it, so anchor activity does not close it; closing reports `outside`. `mountPopoverAnchor` opens on mouse hover, on keyboard focus, and on a touch or pen tap. The tap opens the preview in place of the element's own click (your click handler does not run for it; a mouse or keyboard click is unchanged), so put what the click did into the preview when a touch user needs it. Dialogs retain their own modal focus boundary. Older hosts reject opening with `UNSUPPORTED`; retain an inline or click-based detail view for them. Each opening loads a new frame, so cold loading and relay transport can delay the preview.

Only one extension popover is active per host document. Opening another retires the previous one. Escape, outside interaction, owner scrolling, resizing, owner removal and changes to project, runtime, installation or authorization dismiss it. A host modal dialog takes precedence and closes previews. Close events name the opening and one of `escape`, `outside`, `anchor`, `owner`, `closed`, or `replaced`. A closing child uses `host.close()` or `closePopover(ready.popover.id)`. The SDK forwards Escape and pointer/focus activity from the child, whose events cannot bubble across the sandbox.

A `focus: true` request requires the source frame to have focus. Non-focusing previews are constrained to a visible anchor in the source frame; the host cannot verify pointer activity inside an opaque-origin guest document. The child can use `host.setHeight` to fit its content within the popover height limit; this resizes only that child and includes the host border. Scrolling an unrelated host panel does not dismiss the preview.

Use `mountPopoverAnchor` from `@openchamber/sdk/ui` for DOM anchors. It measures the element, handles hover and keyboard opening, reports activity while the pointer crosses between frames, and retires the preview when the anchor scrolls away or is removed. Retain and call its `dispose()` when replacing rows. Low-level callers must perform those lifecycle steps themselves. The host can validate the source iframe and rectangle but cannot inspect an element inside its sandbox.

### 1.3 Error codes (`HostRequestError.code`)


| Code               | When                                          |
| ------------------ | --------------------------------------------- |
| `HOST_UNAVAILABLE` | No window, not in iframe, or disposed         |
| `HOST_TIMEOUT`     | No answer for 20s                             |
| `HOST_REJECTED`    | Host refusal, or unknown wire code            |
| `DISCONNECTED`     | No token / Linear connection                  |
| `DISABLED`         | Extension paused in Settings                  |
| `BAD_PATH`         | Path left origin or malformed                 |
| `NO_INTEGRATION`   | Manifest has no `integration`                 |
| `NO_SESSION`       | `prompt` with no open session, or a link call with neither a target nor an open session |
| `SESSION_BUSY`     | `prompt({ send: true })` while busy           |
| `NO_SERVICE`         | No service, not approved, or not running        |
| `NOT_GRANTED`      | The user has not approved this capability     |
| `NO_DIRECTORY`     | Relative file path with no open project       |
| `NOT_FOUND`        | A file, knowledge project, plan, workflow session, or run is missing, a session link target is missing or outside the frame's project, or no matching link belongs to the extension |
| `FILE_TOO_LARGE`   | File or content over 2 000 000 characters, a knowledge plan file over 800 000 bytes, or `serviceRequest` `bytes` over 64 MiB |
| `DENIED`           | The operating system refused the file access  |
| `NO_MODEL`         | `generate` with no usable Small Model         |
| `MODEL_FAILED`     | The Small Model returned an error             |
| `UNSUPPORTED`      | This host surface cannot do that (for example `openCommit` without a Diff view, or `openWalkthrough` on the phone or in Mini Chat) |
| `SERVICE_FAILED`     | Service crashed or never became ready           |
| `REQUEST_FAILED`     | `serviceRequest` was sent but got no usable answer; the service may have acted on it |
| `RESPONSE_TOO_LARGE` | `request` / `serviceRequest` answer over 8 000 000 bytes, or over 64 MiB with `responseType: 'bytes'`; the call ran, ask for a smaller page |


### 1.4 Field limits (client clamps before send)


| Field                            | Max       |
| -------------------------------- | --------- |
| Clipboard text                   | 32 000    |
| Compose / prompt / attach `text` | 16 000    |
| Attach `data` (serialized)       | 16 000    |
| Attach `id`                      | 128       |
| Attach `title`                   | 200       |
| Attach `url`                     | 2 000     |
| Attach `author`                  | 80        |
| Branch name                      | 200       |
| Request path                     | 2 000     |
| Request body                     | 64 000    |
| Request response (bytes)         | 8 000 000 |
| Request timeout                  | 20 000 ms |
| `resolve` answer (host waits)    | 20 000 ms |
| Background action loading and execution | 20 000 ms |
| Badge count                      | 999       |
| Message item `text`              | 200 000   |
| Session item (serialized)        | 2 000 000 |
| File path                        | 1 024     |
| File content (read and write)    | 2 000 000 |
| Tool frame payload (`GUEST_TOOL_PAYLOAD_MAX`, UTF-8 serialized JSON bytes) | 4 194 304 (4 MiB) |
| `listDir` entries                | 2 000     |
| `generate` prompt / system       | 64 000 / 8 000 |
| `generate` `maxOutputTokens`     | 4 000     |
| `generate` answer                | 256 000   |
| `generate` timeout               | 960 000 ms |
| Late `generate` answers kept per extension | 8 (the oldest goes first) |
| Late `generate` answer kept for  | 3 600 000 ms |


---

## 2. `@openchamber/sdk/ui` — drawing kit

DOM building blocks that use host tokens. They do **not** call the provider or `connectHost`. You compose the screen and wire callbacks yourself.

Always call theme first:

```ts
import { applyHostReady, mountList } from '@openchamber/sdk/ui';

let mounted = false;
host.onReady((ctx) => {
  applyHostReady(ctx, document.documentElement);
  if (mounted) return;
  mounted = true;
  // then mount…
});
```

Every mount returns `{ update(partial), dispose() }`. `update` merges the fields you pass and repaints; `dispose` removes the node and its listeners.

Selection controls report a proposed value; the caller commits it with `update`. Use `activeId` for tabs, `value` for selects, and `checked` for checkboxes and switches. Text and search inputs display typing immediately, but call `update({ value })` too so later updates do not restore stale props. Button clicks do not change `variant`; use tabs for mode selection. Preserve input state across tab changes instead of remounting empty fields.

```ts
import { mountTabs } from '@openchamber/sdk/ui';

let activeId = 'convert';
const tabs = mountTabs(root, {
  items: [{ id: 'convert', label: 'Convert' }, { id: 'format', label: 'Format' }],
  activeId,
  onChange: (next) => {
    activeId = next;
    tabs.update({ activeId });
    // Show the matching panel while preserving its draft values.
  },
});
```

### 2.1 Theme


| Function                      | Role                                                      |
| ----------------------------- | --------------------------------------------------------- |
| `applyHostReady(ctx, root)`   | Writes theme tokens + `data-oc-surface` / `data-oc-theme` |
| `applyHostTheme(theme, root)` | Tokens only                                               |


### 2.2 Mount functions


| Function                          | Use for                    | Main props                                                                                                  |
| --------------------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `mountButton(root, props)`        | Button                     | `label`, `onClick`, `variant?` (`default` / `secondary` / `outline` / `ghost` / `destructive` / `destructive-confirm`), `size?` (`default` / `sm` / `xs`), `disabled?`, `loading?`, `success?` |
| `mountTextField(root, props)`     | Input or textarea          | `value`, `onChange`, `label?`, `placeholder?`, `password?`, `multiline?`, `rows?`, `disabled?`, `error?`, `helper?`, `mono?` |
| `mountSearchField(root, props)`   | Search box                 | `value`, `onChange`, `placeholder?`, `label?`, `autofocus?`                                                  |
| `mountSelect(root, props)`        | Dropdown                   | `value`, `options: { id, label, hint? }[]`, `onChange`, `label?`, `placeholder?`, `searchable?`, `searchPlaceholder?`, `disabled?` |
| `mountCheckbox` / `mountSwitch`   | Checkbox / toggle          | `label`, `checked`, `onChange`, `disabled?`, `description?`                                                  |
| `mountTabs(root, props)`          | Pill tabs                  | `items: { id, label, count? }[]`, `activeId`, `onChange`, `trackBackground?`                                 |
| `mountBadge(root, props)`         | Pill                       | `label`, `tone?` (`neutral` / `primary` / `success` / `warning` / `error` / `info`)                          |
| `mountList(root, props)`          | Keyboard list              | `items: { id, title, subtitle?, leading?, meta?, badge?, disabled? }[]`, `onSelect`, `selectedId?`, `emptyText?`, `ariaLabel?` |
| `mountEmpty(root, props)`         | Empty / disconnected state | `title`, `body?`, `action?: { label, onClick }`                                                              |
| `mountSpinner(root, props?)`      | Loading ring               | `size?` (`sm` / `default`), `label?`                                                                         |
| `mountBanner(root, props)`        | Notice                     | `tone` (`info` / `success` / `warning` / `error`), `title`, `body?`, `action?`                               |
| `mountSeparator(root, props?)`    | Divider                    | `label?`                                                                                                     |
| `mountProgress(root, props)`      | Progress bar               | `value` (0..100), `tone?`, `label?`                                                                          |
| `mountMenu(root, props)`          | Action dropdown            | `label`, `items: ({ id, label, destructive?, disabled? } \| { separator: true })[]`, `onSelect`, `variant?`, `size?` |
| `mountText(root, props)`          | Provider text              | `text`, `onOpenUrl?`                                                                                         |


`default` is a solid button for the page's one main action; use `outline`, `secondary` or `ghost` for the rest. `destructive` is red text for an action that opens a confirmation, and `destructive-confirm` is the solid red button that finishes it.

`success` is the outcome in words, such as `'Copied'`. The button shows a check mark in place of its label, screen readers hear the text, and the button keeps its size. Clear it when the confirmation has been seen:

```ts
await host.writeClipboard(text);
copy.update({ success: 'Copied' });
setTimeout(() => copy.update({ success: null }), 1500);
```

### 2.3 Helpers


| Function                                   | Role                                                                        |
| ------------------------------------------ | --------------------------------------------------------------------------- |
| `filterSelectOptions(options, query)`      | Same case-insensitive label / id match `mountSelect` uses                    |
| `moveListSelection(items, currentId, key)` | Keyboard step (`next` / `previous` / `first` / `last`) that skips disabled items |
| `navigationKey(event, axis?)`              | Maps arrows, Home, End, Ctrl+N / Ctrl+P to a step                            |
| `splitTextMedia(text)`                     | Splits text into runs, `![alt](https://…)` images, and `[label](https://…)` links |


`mountText` keeps everything as text except `http(s)` markdown images and links. A sandboxed iframe cannot open a link itself, so pass `onOpenUrl` and forward the URL to `host.openUrl`.

---

## 3. Manifest and host-side parse (`@openchamber/sdk`)

Used by the OpenChamber host and by tools that validate packages. Guests rarely call these from the iframe.

### 3.1 Manifest block (inside `package.json`)

```json
{
  "name": "@acme/hello-panel",
  "version": "1.0.0",
  "openchamber": {
    "apiVersion": 1,
    "engines": { "openchamber": ">=1.22.0" },
    "id": "acme-hello",
    "name": "Hello",
    "icon": "window",
    "contributes": {
      "panel": { "entry": "panel/index.html" },
      "attach": "dialog",
      "capabilities": ["prompt", "sessions", "files", "shells"],
      "filesystem": ["~/.config/opencode/opencode.json", "/tmp/acme/**"],
      "actions": [
        { "id": "create-task", "label": "Create task from message", "icon": "add-circle", "where": "message", "roles": ["assistant"] },
        { "id": "summarize", "label": "Summarize session", "where": "session", "payload": ["messages"] }
      ],
      "commands": [{ "name": "task", "description": "Attach a task by id" }],
      "tools": [{ "match": "tasks_*", "name": "Tasks", "icon": "checkbox-circle", "title": "{input.id}", "output": "table", "columns": ["id", "title", "status"] }],
      "integration": { /* oauth | token | host */ },
      "service": { /* optional local process */ }
    }
  }
}
```


| Key                   | Rules                                                                                                                                                                                |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `version`             | Semver required on install (`1.0.0`)                                                                                                                                                 |
| `apiVersion`          | Must be `1`                                                                                                                                                                          |
| `engines.openchamber` | Optional minimum host version. `X.Y.Z` and `>=X.Y.Z` both mean at least `X.Y.Z`. |
| `id`, `name`, `icon`  | Beside `contributes`. Older packages keep them in `panel`, and that still works. `id` is kebab-case                                                                                                                                                                           |
| `icon`                | Remixicon kebab name (`window`) **or** package `.svg` path. Remixicon needs no file. An `.svg` path must exist on disk or install fails (`invalid-manifest`). No URLs/absolute paths |
| `panel.entry` | Optional visible-panel HTML path inside the package. No `..`, absolute path, or URL. Its scripts must be built. Omitting it removes the rail icon and visible views. `background.entry` can still run code. `hasGuestPage` means a visible panel. |
| `iconPacks` | Optional list of 1 to 8 distinct package JSON paths for [Lead icon packs](#lead-icon-packs). Invalid lists fail as `invalid-icon-packs`. |
| `panel.mobile` | Optional `true`. Shows the panel on the phone, as a tab of the workspace drawer, with its live-screen dock and attach. Lay the page out for about 360px wide and touch (`ready.device` says the form factor). Absent: the phone shows no panel, attach or open-mode action, and a link or chip that would open it keeps its usual meaning or says the extension does not open on the phone. `page: true` follows it; the page object takes its own `mobile: true` |
| `background.entry` | Optional package-local `.html` path. Loaded on demand for background actions and slash commands, preferred over `panel.entry` for these calls. Adds no rail icon. The file and its built scripts must exist. Malformed declarations are `invalid-background` |
| `attach`              | `true` / `"panel"` → + menu opens rail (on the phone, the extension's workspace tab); `"dialog"` → host window (full screen on the phone); omit/`false` → off menus. The phone lists it only with `panel.mobile: true`. Object form `{ "mode": "panel" \| "dialog", "entry"?: "panel/attach.html" }`: `entry` (dialog only, same path rules as `panel.entry`, must exist with built scripts) is the page the dialog loads instead of `panel.entry` |
| `capabilities`        | Optional list of `prompt`, `sessions`, `files`, `model`, `shells`, `knowledge`, `workflows`, `microphone`, `notify`. `files` is read **and** write inside the open project; `model` is `generate`; `shells` is the running-shell methods; `knowledge` reads plans and todos and opens a plan; `workflows` reads run summaries and opens a run; `microphone` is `openMicrophone`; `notify` sends notifications through the host. Approved once at install |
| `actions` | Optional, 1–8 entries, unique kebab-case `id`, `label` 1–40 chars, optional `icon` with the `panel.icon` rules, `where: "message" \| "session" \| "selection" \| "file" \| "diff"`, optional `display: "label" \| "icon" \| "both"` on a selection, optional `mode: "open" \| "background"`. Message actions may narrow `roles` to `["user"]` / `["assistant"]`, default both. Session actions may request `payload: ["messages"]`, adding the `conversation` capability. Invalid shape is `invalid-actions`. Default `open` mode opens the guest with `ready.item`, using the attach dialog for `attach: "dialog"` and the rail otherwise. `background` calls `onAction` in a temporary hidden frame; see Background actions above |
| `commands`            | Optional, 1–8 entries, unique `name` matching `/^[a-z][a-z0-9-]{0,23}$/`, optional `description` 1–80 chars (`invalid-commands`). `/name args` in the chat box calls `onResolve` instead of the model and attaches what it returns. A name the composer already has (built-in, OpenCode command, skill) is ignored with a console warning |
| `toolAccents`         | Optional, 1–16 rules. Color a tool label using the agent named in its input or map input values to theme tones. See [Tool label accents](#tool-label-accents). |
| `tools`               | Optional, 1–16 entries that say how the extension's tool calls look in the chat. `match` is the full tool name OpenCode reports (`jira_search`), 1–128 chars of `[A-Za-z0-9_.:-]`, with `*` allowed once at the end as a suffix wildcard (`jira_*`). Optional `name` (1–40, the header title when `title` is absent or renders empty), `icon` (Remixicon name or package `.svg` path, same rules as `panel.icon`; the SVG is drawn in the text colour at the glyph size), `title` / `subtitle` templates (1–200, `{input.path}` / `{output.path}` / `{metadata.path}` placeholders, a missing path renders empty, values are cut at 200), `output` `"auto"` (default) \| `"text"` \| `"json"` \| `"markdown"` \| `"code"` \| `"table"` \| `"card"` \| `"frame"`, `language` (code only), `columns` (table only, 1–16 dotted paths; rows are the output array or `output.items`), `card` (required for `card`, optional fallback for `frame`, see Tool cards below), `frame` (frame only: `{ entry: "<package .html>", height?: 24–960 }`, see Tool frames below). Declaring any `frame` adds the `toolFrames` capability. Bad shape is `invalid-tools`. An exact `match` beats a wildcard from any extension; among equals the first extension wins. Only an enabled, fully approved extension's rules apply. With Code Mode, a finished script that made one call is matched under the tool's direct name (`example.findings` in the script is `example_findings`) and shows as that tool's row, with `output` being what the script returned; a running script, a script with several calls, and a failed call or a failed script keep the script row |
| `providerLogos`       | Optional map of 1–256 OpenCode provider IDs (`/^[a-z0-9][a-z0-9._-]{0,63}$/`, the ID OpenCode reports; IDs the app draws with the same bundled logo follow it, like `claude` for `anthropic`) to a package `.svg` or `.png`, up to 1 MiB each. An alias is another key with the same file. Bad shape is `invalid-provider-logos`; a missing, empty or larger file fails install as `invalid-manifest`. Order for one provider: uploaded logo, chosen icon, extension logo, bundled logo, models.dev logo, generic mark. The first enabled, fully approved extension wins a provider. The image keeps its colours; `currentColor` in an SVG follows the theme. No capability and no page needed. Web, desktop and the phone: VS Code loads no extensions |
| `fileEditors`         | Optional, 1–8 editors: unique kebab-case `id`, `title` 1–60 chars, `match` 1–16 file-name patterns (no `/`, not only wildcards), `entry` package `.html` with built scripts, optional `content` `"text"` (default) or `"binary"` (`invalid-file-editors`). See File editors above |
| `filesystem`          | Optional, 1–16 globs, each 1–256 chars, starting with `/` or `~/`; `**` spans folders, `*` / `?` stay in one segment; no `..`, empty segment, or backslash (`invalid-filesystem`). Declaring it adds the `filesystem` capability and the dialog lists the globs |
| `urlSchemes`          | Optional, 1–8 unique lowercase URL schemes without `:`, like `"slack"` or `"zoommtg"`: a letter, then 1–31 letters, digits, `+`, `.` or `-` (`invalid-url-schemes`). Schemes a browser or OpenChamber handles itself or that run code (`http`, `https`, `mailto`, `tel`, `file`, `javascript`, `data`, `blob`, `ws`, `intent`, `openchamber` and the like) are refused. Declaring it adds the `urlSchemes` capability, the dialog lists the schemes, and an update that adds one asks again. `host.openUrl` then opens links in those schemes in the app the system has for them |
| `integration`         | Optional. Exactly one of `oauth`, `token`, or `host` (`provider: "linear"` only)                                                                                                     |
| `service`               | Optional. `entry` must be a built `.js` file on disk. `provides: ["browser"]` makes it the agent's browser when the user selects it; `provides: ["source-control"]` makes it a Git host and needs `sourceControl`; `provides: ["notifications"]` makes it a notification channel and needs `notifications`; `provides: ["tracker"]` makes it a work item tracker next to Linear and needs `tracker` (a service is a Git host or a tracker, never both); `provides: ["quota"]` makes it a usage provider next to the built-in ones and needs `quota`; `surface: true` gives it a host-drawn live panel the user can take over (no `panel.entry` then). None of these needs a panel or background entry. See [GUEST_SERVICES.md](https://github.com/openchamber/openchamber/blob/main/packages/sdk/GUEST_SERVICES.md) |
| `sessionEvents`         | Optional, needs `service`. `{ "events": [1 to 4 distinct of "turn-finished", "turn-failed", "permission-asked", "question-asked"], "content"?: true }`. OpenChamber posts each listed event, from every project, to the service at `POST /session-events`, with no window open; the service needs no panel or background entry for it. `content: true` adds the `transcript` capability (the reply, the question, the permission's detail). Bad shape or no `service` is `invalid-session-events`. Older hosts drop the key and send nothing, so set an `engines.openchamber` floor. See [GUEST_SERVICES.md](https://github.com/openchamber/openchamber/blob/main/packages/sdk/GUEST_SERVICES.md#session-events-contributessessionevents) |
| `marks`                 | Optional `true`, needs `service` (`invalid-marks`). The service puts icons on sidebar rows with `setMark(target, mark)`: `target` is `{ sessionId }`, `{ directory, branch }` (a branch of the repository the folder belongs to) or `{ directory }`; `mark` is `{ icon, tone, text, url? }` or `null`. Adds the `marks` capability, a line of its own in the approval dialog. A mark lasts as long as the service process, so declare `service.keepRunning`. Ships in the first OpenChamber release after 2.7.0; an older host ignores the key |
| `providerAccounts`      | Optional `true`, needs `service` (`invalid-provider-accounts`). Adds one `providerAccounts` capability for listing and switching stored model-provider accounts without receiving credentials. See [Switch provider accounts](./GUEST_SERVICES.md#switch-provider-accounts) |
| `notifications`         | Required with `provides: ["notifications"]`, refused without it. The notification channel the service delivers to: `label` (1 to 64), `instances` (`{ kind: "fixed", origin }` or `{ kind: "user", label, placeholder? }`), `token` (the Git host's token block: `header`, `scheme`, `username?`, `scopes?`, `createPath?`). Strict. `panel.id` is at most 28 characters (the channel id is `ext-<panel.id>`). Errors are `invalid-service`. See [GUEST_SERVICES.md](https://github.com/openchamber/openchamber/blob/main/packages/sdk/GUEST_SERVICES.md#notification-channel-provides-notifications) |
| `tracker`               | Required with `provides: ["tracker"]`, refused without it, and refused beside `sourceControl`. The work item tracker the service is: `wire: 1`, `label` (1 to 64), `instances` (`{ kind: "fixed", origin }` or `{ kind: "user", label, placeholder? }`), `auth` (`token` block and/or `oauth` `{ authorizeUrl, tokenUrl, scopes? }`, at least one), `capabilities` (flags, each off by default), `stateFilters` (`open`, `all`, then up to 14 of yours), `identifier` (`key-number`, `number` or `short-code`), `urls.item` (1 to 8 link templates with `{id}`, `{segment}`, `{segments+}` and `?name={id}`). Strict. `panel.id` is at most 28 characters (the tracker id is `ext-<panel.id>`). Errors are `invalid-service`. See [GUEST_SERVICES.md](https://github.com/openchamber/openchamber/blob/main/packages/sdk/GUEST_SERVICES.md#tracker-provides-tracker) |
| `opencodePlugin`        | Optional. A folder inside the package holding an OpenCode plugin, or `{ entry, options? }` where `entry` is that folder and `options` declares up to 32 typed fields (`string`, `number`, `boolean`, `select`, with optional `description`, `placeholder`, `default`, `secret: true` on `string`, `min`/`max`/`step` on `number`, and `choices` on `select`) rendered in Settings → Extensions for live editing. The entry file default-exports `{ id, setup }` with no imports, found the way OpenCode finds it: `index` or `server` at the folder's root, or `name` and `exports` in its `package.json` (OpenCode does not read `main`). OpenCode receives effective options on `ctx.options` and reloads the plugin in place when they change while managed config delivery is `file`. A `secret` value is stored in the host's protected storage, either the system store or [encrypted service storage](https://github.com/openchamber/openchamber/blob/main/packages/web/README.md#plugin-secrets-on-a-server), and reaches `ctx.options` only in memory inside the bundled managed OpenCode; it is never written to a config or options file, and its exact value is preserved. A string `default`, a `select` choice or a non-secret string value may not hold `{file:…}` or `{env:…}`, which OpenCode would replace when it loads the config. Adds the `opencodePlugin` capability (the dialog row says plugin code runs inside OpenCode with the user's full access). Listed in OpenChamber's managed OpenCode config while the extension is on; never written into the user's `opencode.json` except through the screen's **Add to global config** button where the managed config does not reach OpenCode. No `..`, absolute path or URL (`invalid-opencode-plugin`); a missing folder or an entry that is not there fails the install the same way. Reference: `examples/opencode-plugin` |
| `links`                 | Optional. Identifiers and links in chat messages a click hands to the extension: `{ "action": "open" \| "attach", "identifier"?: { "keys": [1 to 8 unique upper-case keys like "PROJ"] }, "urls"?: { "origin": "https://…", "identifier": "key-number" \| "number" \| "short-code", "item": [1 to 8 link templates] } }`, at least one of `identifier` and `urls`. Keys match as whole words `PROJ-123`, never in code or inside a word or path. `origin` is one public https origin, matched exactly, or `https://*.example.com` for every subdomain of `example.com` at any depth, never `example.com` itself (`*` only as the whole leftmost label, no port), and another extension's exact origin for the same host wins; with a wildcard an identifier in text has no link, so it comes without `url`, and `attach` with `identifier.keys` needs an exact origin; templates use the tracker's grammar (`{id}` once, in the path or as `?name={id}`, `{segment}`, at most one `{segments+}`), never a regular expression. `open` needs `panel.entry` and opens the extension (its rail panel, or its dialog with `attach: "dialog"`) with a `GuestLinkItem`; `attach` puts a chip on the composer and needs a template without `{segment}` or `{segments+}` so the chip names its link, and with `identifier.keys` an `identifier` other than `number`, since `PROJ-12` never fills a number. Links the app reads itself (tracker items, repository issues and change requests, commits) keep their route. Adds the `links` capability; a version that changes the action, keys, origin or templates asks again (`invalid-links`). Reference: `examples/tasks-demo` |
| `inlineWidgets`         | Optional, 1 to 8 entries. Widgets the app draws inside a line of assistant text: `[{ "name", "description", "args", "triggers", "widget"?, "content"? }]`. `name` is PascalCase like a block's, `args` up to 4 names. `triggers.urls` is the `links` `urls` object: a link in a reply that it matches draws as the widget, which takes only args named `url` (the link) and `id` (its identifier). `widget` is a template the app draws with no service: `{ "tone"?, "parts": [1 to 16 of { "icon" } \| { "text", "tone"?, "mono"? } \| { "badge", "tone" } \| { "button": { "icon"?, "label"?, "title", "action" } } \| { "progress": { "value", "max" } }], "action"? }`, with `{id}` and `{url}` placeholders in texts, labels, URLs, block args and service bodies. An action is `{ "service": { "path", "body"? } }`, `{ "block": { "name", "args"? } }` (one of `blocks`, opened in a popover) or `{ "url" }`. `content.path` is a path on the extension's `service` that answers a widget for `{ name, args }`. At least one of `widget` and `content`. A service action or `content` needs `service`. Adds the `inlineWidgets` capability; a version that changes a name, args, link templates or whether a service draws it asks again (`invalid-inline-widgets`). See *Inline widgets* |
| `quota`                 | Required with `provides: ["quota"]`, refused without it. The usage provider the service is: `providers`, up to 16 unique OpenCode provider ids by shape (`openrouter`, `zai-coding-plan`), the ones whose stored credentials the service receives on every read; may be empty. Strict. `panel.id` is at most 28 characters (the provider id is `ext-<panel.id>`). Errors are `invalid-service`. See [GUEST_SERVICES.md](https://github.com/openchamber/openchamber/blob/main/packages/sdk/GUEST_SERVICES.md#usage-provider-provides-quota) |
| `sourceControl`         | Required with `provides: ["source-control"]`, refused without it. The Git host the service implements: `wire: 1`, `label`, `terminology`, `referencePrefix`, `repositoryPath`, `instances`, `capabilities`, `token`, `transport`, `limits`, `trackedItems`, `presentation`. Strict; URL templates use only `{owner}`, `{namespace+}`, `{repo}`, `{number}`. `panel.id` is at most 28 characters (the host id is `ext-<panel.id>`). Change-based hosts may add the `change` term, `capabilities.reviewModel` and `capabilities.revisions`, the `submit` merge method (alone), `presentation.features.submitRequirements`, and `token.scheme: "basic"` with `token.username: true`; older hosts refuse these, so set an `engines.openchamber` floor. Errors are `invalid-service`. See [GUEST_SERVICES.md](https://github.com/openchamber/openchamber/blob/main/packages/sdk/GUEST_SERVICES.md#source-control-provider-provides-source-control) |


Extra keys are dropped, not forwarded.

In `package.json`, declare the floor inside `openchamber`. In a bare manifest, declare it at the root. OpenChamber checks a valid floor before validating the manifest during install and when applying an update. Update discovery still validates the full manifest first, so an update whose manifest this host refuses is not offered. A host below the floor returns `host-too-old`. Hosts that validate the manifest first can report `invalid-manifest` if they encounter fields they do not support.

#### Extension settings

`contributes.settings` adds sections to the enabled, approved extension's page in Settings → Extensions. It needs no integration or new capability. OpenChamber draws the controls and saves choices immediately and text on blur.

```json
{
  "settings": [{
    "title": "Board",
    "fields": [
      { "id": "title", "type": "text", "label": "Board title", "default": "Tasks" },
      { "id": "view", "type": "select", "label": "View", "options": [
        { "value": "cards", "label": "Cards" }, { "value": "list", "label": "List" }
      ], "default": "cards" },
      { "id": "key", "type": "text", "label": "API key", "secret": true },
      { "id": "compact", "type": "boolean", "label": "Compact cards", "default": false }
    ]
  }]
}
```

Declare 1 to 8 sections, 1 to 32 fields each, 64 fields total. A field id matches `^[a-z][a-z0-9-]*$`, up to 64 characters, excluding `constructor` and `prototype`. Ids are unique across sections and `integration.settings`. Titles, labels and option values take 1 to 120 characters. A field can have a `description` of 1 to 500 characters. A select has 1 to 50 distinct values. Its default must match one of them.

`onSettings` and the service's `readSettings()` return strings, including `"true"` and `"false"`. An unset field uses its typed `default` or is absent. Text takes up to 2,000 characters. A secret text field has no default. Leaving it blank keeps the stored value. Only the service can read it. The host stores it in `guest-auth.json` alongside integration credentials.

#### Tool label accents

`contributes.toolAccents` colors the label of a single tool call. It needs no page, script or permission. One extension can supply the title with `tools` and another can supply its color. A package can also declare both:

```json
{
  "tools": [
    { "match": "subagent", "title": "{input.agent}" },
    { "match": "task", "title": "{input.subagent_type}" }
  ],
  "toolAccents": [
    { "match": "subagent", "agent": "input.agent" },
    { "match": "task", "agent": "input.subagent_type" },
    { "match": "deploy_*", "value": "input.environment", "tones": { "production": "warning", "staging": "info" } }
  ]
}
```

Declare 1 to 16 rules. `match` follows `tools` independently: an exact name beats a trailing wildcard, then the first active extension in catalog order wins. Within one extension the first equal match wins. In Code Mode, a successful script with one eligible direct call matches that tool's name and input, even without a `tools` rule. An accent alone never changes the script's title or output.

- `agent` names the input field holding the agent name. OpenChamber uses that agent's configured color or its theme color.
- `value` names the input field to look up in `tones`. Map 1 to 16 exact strings of 1 to 64 characters to `info`, `success`, `warning`, `error` or `neutral`. `neutral` keeps the default color.

OpenChamber adjusts both kinds of color for text contrast against the chat background, including a background set by the theme or its active state. Over a picture, a pattern or a see-through window the label keeps its default color, unless the theme puts an opaque chat background on top.

Use one form per rule. Paths start with `input.`, use dots between fields or array indexes and take up to 200 characters. Each segment takes letters A to Z or a to z, digits, `_` and `-`. Blank, missing, non-string, unmapped or over 200 character values keep the default color. Errors keep their error styling. A group of calls keeps its usual heading. The icon, detail and output stay unchanged. Invalid declarations return `invalid-tools`. Older hosts ignore `toolAccents`.

#### Tool input previews

```json
{
  "match": "recipe_run",
  "inputCode": { "field": "script", "language": "javascript" },
  "hideInputPreview": true
}
```

`inputCode.field` is the exact name of one top-level input field, 1 to 128 characters, and must contain a non-whitespace character. The name `__proto__` is reserved. `inputCode.language` is the highlighter language, trimmed to 1 to 32 characters. The code block preserves the selected string's whitespace. Missing, blank and non-string values produce no code block. Unsupported languages and `ansi` display plain code.

`hideInputPreview: true` hides the default input preview even when no code block is shown. Omit it or use `false` to keep the usual preview. The two options affect display only and can be used with any `output` mode. Older hosts ignore both keys.

#### Tool cards

`output: "card"` draws a tool's JSON output as a card, from the output alone: no extension code runs.

```json
{
  "match": "jira_get_issue",
  "name": "Jira issue",
  "title": "{input.key}",
  "output": "card",
  "card": {
    "label": "{output.key} · {output.fields.issuetype.name}",
    "title": "{output.fields.summary}",
    "status": { "value": "{output.fields.status.name}", "tones": { "In Progress": "info", "Blocked": "error", "Done": "success" } },
    "fields": [
      { "label": "Assignee", "value": "{output.fields.assignee.displayName}" },
      { "label": "Priority", "value": "{output.fields.priority.name}" }
    ],
    "link": { "label": "Open in Jira", "url": "{output.url}" },
    "open": { "label": "Open in panel", "item": "{output.key}" }
  }
}
```

| Part | Rules |
| ---- | ----- |
| `label`, `title` | Optional templates, 1–200 chars, at least one `{output.path}` placeholder; `{input.…}` and `{metadata.…}` are refused |
| `status` | Optional `{ value, tones? }`. `value` is a template like the above. `tones` maps up to 16 status texts (1–64 chars, matched exactly) to `"neutral"` \| `"info"` \| `"success"` \| `"warning"` \| `"error"`; a status without an entry is neutral |
| `fields` | Optional, 1–8 of `{ label, value }`: `label` plain text 1–40, `value` a template |
| `link` | Optional `{ label, url }`: `label` plain text 1–40. `url` is `{output.path}` alone (the output holds the address), or an `https://` address written around `{output.path}` placeholders, which may also read `{settings.<id>}`: a `contributes.integration.settings` field declared without `secret` |
| `open` | Optional `{ label, item }`: `label` plain text 1–40, `item` a template like `title`. Needs `panel.entry`. The control opens the extension (its rail panel, or its dialog with `attach: "dialog"`) with a `GuestToolItem` whose `value` is the resolved `item`. Adds no capability |

At least one of `label`, `title`, `status`, `fields`. Unknown keys are refused. `card` requires `output: "card"` or `output: "frame"`, and `output: "card"` requires `card`; anything else is `invalid-tools`, and the message names the place (`contributes.tools[0].card.link.url: …`).

- An object output is one card. An array, or an object with an `items` array, is a list: one row per item with its label, title, first field, status and open control, the first 200 items, no link. In a row `{output.path}` reads the item, so each row opens its own item.
- A path that is absent, or holds `null`, a blank string, an object or an array, is missing. A part with nothing resolved is hidden. When no label, title, status or field resolves, or the output is not JSON, the chat shows the output as it would without the rule.
- The link shows only for an `https` address without a user name or password, at most 2,048 characters. In a written address every placeholder has to resolve and each value is percent-encoded, so a value cannot change the host or path the manifest wrote; a value that would be a `.` or `..` path step gives no link. In the host a placeholder stands between dots or at either end: `https://tracker.example{output.path}` is refused, and a placeholder that ends the host lets its value choose the host. `https://{settings.site}/browse/{output.key}` works when `site` is a bare host name; a full address, a port or a path in the setting gives no link.
- The open control shows only where the panel can open: not on a phone when the extension has no `panel.mobile`, and for a rail panel not in the mini chat, not without a chat or project in view, and not in a folder outside the extension's folders. Apart from the phone, a dialog extension's control shows wherever the card does. It is absent when `item` resolves to nothing or to more than 2,048 characters; a value is never cut.
- A rail panel gets the item through `onItem`, also when it is already open or detached in a window of its own. Build it with the SDK from the release that ships `card.open`: the host waits for that SDK to confirm the item and reports a failed open when no confirmation comes.
- `card` requires a release newer than 2.7.0. OpenChamber 2.7.0 and earlier can reject the tool rule before checking the floor. `card.open` requires a release newer than 2.9.1, and 2.9.1 and earlier reject it the same way.

#### Tool frames

`output: "frame"` renders a matched terminal tool call inside a sandboxed inline iframe from the extension package.

```json
{
  "match": "metrics_query",
  "name": "Metrics",
  "output": "frame",
  "frame": { "entry": "tool/index.html", "height": 220 },
  "card": { "title": "{output.summary}" }
}
```

- `frame` is strict (`{ entry, height? }`) and pairs iff `output` is `"frame"`. `entry` is a package-local `.html` path (built scripts checked at install). `height` is an optional integer from 24 to 960 (`GUEST_BLOCK_HEIGHT_MAX`), defaulting to 120 (`GUEST_BLOCK_HEIGHT_DEFAULT`).
- Declaring any tool `frame` adds the `toolFrames` capability, scoped to the sorted list of matched tool patterns; adding or changing a framed tool match prompts for re-approval. A tool-frame-only package needs no `panel.entry` or `background.entry`.
- The frame mounts with `ready.surface === "tool"` and receives the read-only terminal call (`status: "completed" | "error"`) via `ready.tool` and `host.onTool(listener)`. Calls whose UTF-8 serialized JSON payload exceeds `GUEST_TOOL_PAYLOAD_MAX` (4 MiB) do not mount the frame and fall back cleanly.
- You may declare an optional `card` alongside `output: "frame"` as a host-rendered fallback for non-terminal calls, oversized payloads, or frame load failures.
- **Avoid scroll trapping:** Size your tool-frame page to its content with `host.setHeight(height)` (clamped to 24–960 px) or keep the document's own overflow hidden (`overflow: hidden`). The host does not forward wheel or touch scroll events out of the iframe, so an internal scrollable container will trap timeline scrolling.

### 3.2 Parse / version helpers


| Export                                             | Role                                                      |
| -------------------------------------------------- | --------------------------------------------------------- |
| `parseManifest(document)` (`@openchamber/sdk/schemas`) | Typed document → success/failure (does not throw on junk) |
| `parseManifestJson(json)` (`@openchamber/sdk/schemas`) | String → same result                                      |
| `parseManifestJson(json, { hostVersion })` (`@openchamber/sdk/schemas`) | Also checks the host floor before manifest validation. Returns `{ ok: false, code: 'host-too-old', required }` when the host does not meet it. |
| `guestToolCardSchema` (`@openchamber/sdk/schemas`) | The zod schema of a tool rule's `card`, for a host that re-reads a catalog row |
| `resolveAttachMode(attach)`                        | Normalize to `'panel'                                     |
| `resolveAttachEntry(contributes)`                  | Dialog page from the object form, or `null` when the dialog reuses `panel.entry` |
| `hasGuestPage(contributes)` | `true` when `panel.entry` is set; background-only and tools-only packages return `false` |
| `resolveIntegrationAuth` / `resolveIntegrationApi` | Auth kind and API origin                                  |
| `toPublicIntegration` / `toPublicService` / `toPublicSourceControl` | Catalog-safe public slices                                |
| `sourceControlProviderIdOf(guestId)` | The provider id a Git host extension gets (`ext-<guestId>`) |
| `isGuestPackageSvgIcon`                            | Whether icon is a package SVG path                        |
| `compareOpenChamberVersions`                       | Semver compare                                            |
| `hostMeetsOpenChamberEngine`                       | Host vs `engines.openchamber` floor                       |
| `openChamberEngineMinimum`                         | Normalize `>=1.22.0` → floor string                       |
| `parseOpenChamberVersion`                          | Parse `x.y.z`                                             |


### 3.3 Protocol helpers (host + guest tooling)


| Export                                                                                                            | Role                               |
| ----------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| `readHostMessage` (`@openchamber/sdk`)                                                                            | Guest-side read of a host push; no schema library |
| `parseHostMessage` / `parseGuestMessage` (`@openchamber/sdk/schemas`)                                             | Host-side typed parse              |
| `hostMessageSchema` / `guestMessageSchema` (`@openchamber/sdk/schemas`)                                           | Zod schemas for `postMessage` data |
| `clampAttachRequest` / `clampStartSessionRequest` / `clampPromptRequest`                                          | Enforce field max lengths          |
| `isGuestRequestPath` / `isGuestRequestResult` / `isGuestServiceBytesResult` / `isStartSessionResult` / `isPromptResult` / `isServiceStatusResult` | Narrow result payloads             |
| `isGuestAttachItem` / `isGuestMessageItem` / `isGuestSessionItem` / `isGuestLinkItem` / `isGuestToolItem`         | Narrow `ready.item`                |
| `clampBadgeCount` / `guestActionsNeedConversation`                                                                | Badge range; whether declared actions need `conversation` |
| `isHostRequestErrorCode` / `resolveHostRequestErrorCode`                                                          | Error code validation              |


Constants: `OPENCHAMBER_SDK_CHANNEL`, `OPENCHAMBER_SDK_API_VERSION`, `HOST_LINEAR_API_ORIGIN`, `GUEST_*_MAX`, `GUEST_REQUEST_TIMEOUT_MS`, `GUEST_SERVICE_BYTES_TIMEOUT_MS`, `GUEST_ACTIONS_MAX`, `GUEST_COMMANDS_MAX`, `GUEST_COMMAND_NAME`, `GUEST_TOOLS_MAX`, `GUEST_TOOL_MATCH`, `GUEST_TOOL_OUTPUTS`, `GUEST_TOOL_CALL_STATUSES`, `GUEST_TOOL_PAYLOAD_MAX`, `HOST_REQUEST_ERROR_CODES`, `SERVICE_STATUS_VALUES`, `SESSION_LIFECYCLE_PHASES`, `START_SESSION_SENT`.

Wire messages added for these: host → guest `resolve` (`{ id, payload: { command, args } }`), guest → host `resolve-result` (`{ id, payload: { item } | { error } }`, no `result` comes back) and `badge` (`{ count }`).

The tracker calls share the guest → host `tracker` message (`{ op: 'list' | 'get' | 'filters', … }`) and answer with `{ op, result }`; `createGuestTrackerReadClient` (or `host.tracker` in a panel) sends them. Parse either side with `guestTrackerRequestSchema` / `guestTrackerResultSchema` from `@openchamber/sdk/schemas`.

---

## 4. Local services (`contributes.service`)

For Docker sockets, CLI binaries, kubectl, and similar. The sandboxed iframe cannot dial Unix sockets; the host spawns a package entry and proxies HTTP.

Panel → `serviceRequest` → host → `127.0.0.1:port` → service process → socket/CLI.


| Panel call                                      | Role                             |
| ----------------------------------------------- | -------------------------------- |
| `serviceRequest({ method, path, query?, body? })` | Proxy to this guest's service only |
| `serviceRequest({ method, path, query?, bytes?, responseType: 'bytes' })` | The same call with a file in the request, the answer, or both |
| `serviceStatus()`                                 | Lifecycle state                  |


Manifest sketch: `service.entry` (path to **built** JS, e.g. `service/main.js`), `runtime: "host"`, `permissions.sockets` and/or `permissions.exec`. Install refuses with `missing-build` when that file is absent. Declaring a service adds `service` to the capabilities the user approves at install; until then `serviceRequest` is `NO_SERVICE`.

A service with `provides: ["browser"]` answers the agent's `browser.*` actions at `POST /browser-control` instead of the desktop app's browser panel, once the user selects it in Settings → OpenChamber Tools. The host starts it on the first action and stops it when idle. Parse the body with `readBrowserProviderRequest`; request and answer types (`BrowserProviderRequest`, `BrowserProviderResult`, per-action `Browser*Parameters` / `Browser*Data`) and the limits (`BROWSER_PROVIDER_*`) are exported from `@openchamber/sdk`. Full contract in [GUEST_SERVICES.md](https://github.com/openchamber/openchamber/blob/main/packages/sdk/GUEST_SERVICES.md#browser-provider-provides-browser).

A service with `provides: ["source-control"]` is a Git host next to GitHub, GitLab, Gitea and Gerrit, described by `contributes.sourceControl`. OpenChamber keeps the accounts and tokens and forwards reads and mutation steps to `POST /source-control` (`SOURCE_CONTROL_PROVIDER_PATH`); parse the body with `readSourceControlProviderRequest` and answer `{ ok, data }` or `{ ok: false, error }` (`SourceControlProviderResult`). The service reaches the forge only through `createSourceControlForge({ env: process.env }).request(handle, request)`, which goes through OpenChamber's outbound proxy (`OPENCHAMBER_HOST_CALLBACK_URL`); OpenChamber adds the token and keeps the request on the instance. Methods (`SOURCE_CONTROL_PROVIDER_METHODS`), inputs (`SourceControlProviderInputs`), deadlines (`sourceControlProviderTimeoutMs`) and caps (`SOURCE_CONTROL_*`) are exported from `@openchamber/sdk`; the host's answer schemas are `sourceControlProviderSchemasV1` in `@openchamber/sdk/schemas`. Full contract in [GUEST_SERVICES.md](https://github.com/openchamber/openchamber/blob/main/packages/sdk/GUEST_SERVICES.md#source-control-provider-provides-source-control); reference: `examples/source-control-provider`.

A service with `provides: ["notifications"]` delivers the user's notifications next to the desktop and the phone, described by `contributes.notifications`. OpenChamber keeps the account the user connects in Settings → Integrations and forwards three calls to `POST /notifications` (`NOTIFICATIONS_PROVIDER_PATH`): `auth.probe`, `auth.verify` and `notify` (`NOTIFICATIONS_PROVIDER_METHODS`, deadlines in `notificationsProviderTimeoutMs`); parse the body with `readNotificationsProviderRequest` and answer `{ ok, data }` or `{ ok: false, error }` (`NotificationsProviderResult`). The service reaches the channel's server only through `createNotificationsOutbound({ env: process.env }).request(handle, request)`, which goes through OpenChamber's outbound proxy; OpenChamber adds the token and keeps the request on the account's origin. The notification shape is `GuestNotification`, its kinds `GUEST_NOTIFICATION_KINDS`; the host's answer schemas are `notificationsProviderSchemasV1` in `@openchamber/sdk/schemas`. Full contract in [GUEST_SERVICES.md](https://github.com/openchamber/openchamber/blob/main/packages/sdk/GUEST_SERVICES.md#notification-channel-provides-notifications); reference: `examples/notification-webhook`.

A service with `provides: ["tracker"]` is a work item tracker next to Linear, described by `contributes.tracker`. OpenChamber keeps the accounts the user connects on the tracker's card under Extension accounts in Settings → Integrations (a pasted token, or a browser sign-in it runs itself with the client the user enters; with `auth.login` the service may hold its own sign-in instead and answer `auth.status`) and forwards up to eleven calls to `POST /tracker` (`TRACKER_PROVIDER_PATH`): `auth.probe`, `auth.verify`, `auth.status`, `items.list`, `items.get`, `items.updateState`, `items.liveSummaries`, `states.list`, `containers.list`, `filters.list` and `comments.create` (`TRACKER_PROVIDER_METHODS`, deadlines in `trackerProviderTimeoutMs`); parse the body with `readTrackerProviderRequest` and answer `{ ok, data }` in the neutral item shapes (`TrackerProviderItemSummary`, `TrackerProviderItem`) or `{ ok: false, error }` (`TrackerProviderResult`); an answer may carry `health` beside `data` (`{ state: 'ok' }` or `{ state: 'needs-attention', reason }`) to set what the account's card says, never its `status`. A query that is a link your templates claim, or an identifier of your declared shape, is read through `items.get` first; a bare word `items.get` answers null for reaches `items.list` as a search after all. The service reaches the tracker's server only through `createTrackerOutbound({ env: process.env }).request(handle, request)`, which goes through OpenChamber's outbound proxy; OpenChamber adds the credential and keeps the request on the account's origin, and a read's handle sends `GET` only (`isTrackerProviderWriteMethod`). The host's answer schemas are `trackerProviderSchemasV1` in `@openchamber/sdk/schemas`. Full contract in [GUEST_SERVICES.md](https://github.com/openchamber/openchamber/blob/main/packages/sdk/GUEST_SERVICES.md#tracker-provides-tracker); reference: `examples/tracker-provider`.

A service with `provides: ["quota"]` is a usage provider next to the built-in ones, described by `contributes.quota`. OpenChamber lists it from the manifest, asks it for usage the way it asks a built-in, one `usage.read` per refresh at `POST /quota` (`QUOTA_PROVIDER_PATH`, deadline `QUOTA_PROVIDER_TIMEOUT_MS`), with `input.credentials` holding the credential OpenCode stores for each listed provider (`QuotaProviderCredential`) and nothing else; parse the body with `readQuotaProviderRequest` and answer `{ ok, data }` with the result a built-in computes (`QuotaProviderUsageData`: `ok`, `configured`, `error`, `planLabel`, `usage.windows` and `usage.models` of `QuotaProviderWindow`) or `{ ok: false, error }` (`QuotaProviderResult`). OpenChamber derives the remaining share and the formatted strings itself. The host's answer schema is `quotaProviderSchemasV1` in `@openchamber/sdk/schemas`. Full contract in [GUEST_SERVICES.md](https://github.com/openchamber/openchamber/blob/main/packages/sdk/GUEST_SERVICES.md#usage-provider-provides-quota); reference: `examples/quota-provider`.

A service calls OpenChamber on its own through `createServiceHost({ env: process.env })`: `sessions.start`, `sessions.send`, `sessions.retry`, `sessions.status`, `sessions.lastReply`, `sessions.stop`, and with `sessionControl: { answers: true }` `sessions.answerPermission` and `sessions.answerForm`, which answer the agent's requests for the user; `setInstructions`, `emit`, `readSettings`, `readLocale`, `opencodePlugin.getOptions`, `opencodePlugin.setOptions`, `needsConfiguration`, and with `contributes.marks` `setMark`, which puts an icon with a tooltip on the sidebar rows of a session, a branch or a folder (`ServiceMark`, `ServiceMarkTarget`, limits in the `SERVICE_MARK*` constants). `service.keepRunning` keeps it up with nobody asking, and `service.schedule` wakes it on a clock at `POST /schedule`; parse the body with `readServiceScheduleRequest`. `contributes.mentions` adds its rows to the composer's `@` menu through `MENTIONS_SEARCH_PATH` and `MENTIONS_RESOLVE_PATH`. Full contract in [GUEST_SERVICES.md](https://github.com/openchamber/openchamber/blob/main/packages/sdk/GUEST_SERVICES.md#calling-openchamber).

A service whose manifest declares `contributes.sessionEvents` is told what happens in the user's sessions: OpenChamber posts one request per subscribed event (`turn-finished`, `turn-failed`, `permission-asked`, `question-asked`) to `POST /session-events` (`SESSION_EVENTS_PATH`), from every project, whether or not a window is open. Parse the body with `readSessionEventRequest` (`GuestSessionEventRequest`: `event` with identifiers, and `content` only when the user approved the `transcript` capability that `content: true` asks for) and answer `{ ok: true }` or `{ ok: false, error }` (`GuestSessionEventResult`). Filter on `event.project.directory` yourself. Limits are the `SESSION_EVENT*` constants; the host's answer schema is `sessionEventResultSchema` in `@openchamber/sdk/schemas`. Full contract in [GUEST_SERVICES.md](https://github.com/openchamber/openchamber/blob/main/packages/sdk/GUEST_SERVICES.md#session-events-contributessessionevents); reference: `examples/session-events-log`.

A service with `surface: true` shows a live picture in the extension's rail panel: the host pulls frames from `GET /surface/frame`, draws them, sends the user's input to `POST /surface/input`, and owns who is in control (nobody, the agent, the user). Paths, event types, and the `readSurface*` parsers are exported from `@openchamber/sdk`; contract in [GUEST_SERVICES.md](https://github.com/openchamber/openchamber/blob/main/packages/sdk/GUEST_SERVICES.md#shared-surface-surface-true).

Bundle the service with the Node target:

```bash
bunx openchamber-guest-bundle --node service/main.ts service/main.js
```

Full contract (env vars, `/health`, grants, socket overrides): `[GUEST_SERVICES.md](https://github.com/openchamber/openchamber/blob/main/packages/sdk/GUEST_SERVICES.md)`.

---

## 5. What this package does not provide

Frozen on `apiVersion` 1 — named in docs, no host hole yet:

- Host-side `issues.search` / `issues.get` (guest draws the list; chip is `attach`)
- Public OAuth broker
- Keyboard shortcuts for commands, raw git remotes, magic prompts
- Second `host.provider` beyond Linear
- Arbitrary filesystem access from the page (only the open project with `files`, or declared `contributes.filesystem` globs), terminal, pairing, or host React components. A declared `service` is outside these limits: it is a process with the user's rights and no sandbox
- Network access from the page. Pages run under a Content Security Policy: scripts, styles, images, fonts, media and workers come from the package itself or `data:`/`blob:`, and `fetch` reaches only the package's own files. Ship fonts and images inside the package. To talk to an outside service, use `request` (the integration's `apiOrigin`) or declare up to 8 https origins in `contributes.origins`, for example `"origins": ["https://fonts.example.com"]`. The user approves that list at install, and again when an update adds to it. Approved origins are open to `fetch`, images, fonts, styles and media, never to scripts or workers. A `fetch` whose response you read also needs that server to allow CORS for the `null` origin, since the page's origin is opaque

A navigation of the page itself to another address is refused in the desktop app; don't rely on it anywhere.

Do not go around the guest contract through `RuntimeAPIs`.

---

## 6. Minimal panel sketch

Mount once and keep the handles. `onReady` can repeat when the session or theme changes. Field listeners replay their current values too; compare relevant fields before fetching data again. For a complete request example with stale-response handling, see [the extension example](https://docs.openchamber.dev/sdk/example/).

```ts
import { connectHost } from '@openchamber/sdk';
import { applyHostReady, mountList, mountEmpty } from '@openchamber/sdk/ui';

const host = connectHost();
const root = document.querySelector('#root')!;

let mounted = false;
host.onReady((ctx) => {
  applyHostReady(ctx, document.documentElement);
  if (mounted) return;
  mounted = true;

  const signInRoot = root.appendChild(document.createElement('div'));
  const listRoot = root.appendChild(document.createElement('div'));
  mountEmpty(signInRoot, {
      title: 'Connect Acme',
      action: { label: 'Sign in', onClick: () => { void host.oauthStart(); } },
  });

  mountList(listRoot, {
    items: [], // fill from host.request
    onSelect: (id) => {
      void host.attach({
        providerId: 'acme-hello',
        id,
        title: id,
        url: '',
      });
    },
  });
  host.onConnection((connection) => {
    signInRoot.hidden = connection.connected;
    listRoot.hidden = !connection.connected;
  });
});
```

---

## Related files


| File                                                                                                                                                                                                                                                                                                                      | Audience                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| [README.md](https://github.com/openchamber/openchamber/blob/main/packages/sdk/README.md)                                                                                                                                                                                                                                   | Package overview and first hole   |
| [DOCUMENTATION.md](https://github.com/openchamber/openchamber/blob/main/packages/sdk/DOCUMENTATION.md)                                                                                                                                                                                                                     | Agent / maintainer invariants     |
| [GUEST_SERVICES.md](https://github.com/openchamber/openchamber/blob/main/packages/sdk/GUEST_SERVICES.md)                                                                                                                                                                                                                       | Local service contract              |
| [src/ui/DOCUMENTATION.md](https://github.com/openchamber/openchamber/blob/main/packages/sdk/src/ui/DOCUMENTATION.md)                                                                                                                                                                                                       | UI kit invariants                 |
| [sdk.mdx](https://github.com/openchamber/openchamber/blob/main/packages/docs/content/docs/sdk.mdx) / [sdk/host.mdx](https://github.com/openchamber/openchamber/blob/main/packages/docs/content/docs/sdk/host.mdx) / [sdk/ui.mdx](https://github.com/openchamber/openchamber/blob/main/packages/docs/content/docs/sdk/ui.mdx) | Author-facing website pages       |
