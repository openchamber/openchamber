# Events the old server sends to windows, against Blood

Every `openchamber:*` name in the old server at ee5b826bb2, where it goes and which scene hears it. Names that are
only used inside the server, as a key or in a file are left out.

Three channels reach a window:

| Short | Address | Old function |
|---|---|---|
| E | `GET /api/openchamber/events` | `writeToUiSseClients`, `announceChange`: E alone |
| S | `GET /api/global/event/ws`, the socket every window holds | `broadcastOpenChamberUiEvent`: E and S. `injectEvent`: S, and the streams `/api/event` and `/api/global/event` |
| N | `GET /api/notifications/stream` | `broadcastGlobalUiEvent`: N and S |

All windows and phones of this server hear the same. `chat/scenes/changes.ts` opens all three at once, and E once more as a
phone. An event on the wrong channel shows there as lost or added.

## What was wrong

| Event | Before | Now |
|---|---|---|
| `quota-providers-changed` | never sent, usage of extensions was not connected at all | same: `scenes/extusage.ts` |
| `routing.decision` | never sent | same, with category, confidence, reason, time and the error text: `changes-routing-*` |
| Chats on other computers and in spaces: every `session.*`, `permission.*` and `form.*` event, `node-stream`, `space-stream`, `space-setup`, `space-progress`, `space-task-title.updated`, and the `session-status` and `session-activity` that follow from them | only on `/api/event`, not on the socket | on both: `requests, chats and events of a space`, `events of another computer` |
| News another computer or a space tells its own windows: queue, reviews, waits, extensions, terminals, leads, `node.turn-end` | E only | E and S: the same two scenes |
| `account.changed`, `account-keys.changed`, `account-sync-changed` | E, and only for the owner's windows | E and S, phones too, as the old server: `account_tests.blood` |
| `account-consent.changed` | E only | E and S |
| A published message of a lead (`session.step.started`, `session.text.ended`, `session.step.ended`) | S only | E and S: `leads-publish` |
| `dispatch.outbox` of a hosted workflow agent | S only | E and S, the same call as any other result |
| `settings-changed` | no `origin` | `origin` is `save` or `external`: `changes-settings*` |
| `agent-memory-changed` | also after an edit in the panel | only after an agent, a dream or sync: `changes-memory-by-hand` |
| `settings-changed`, `themes-changed`, `guests-changed`, `guest-plugin-options-changed`, `source-control.activity`, `source-control-providers-changed`, `tracker-providers-changed`, `quota-credentials-changed` | E and S | E only: `changes-settings`, `changes-themes`, `changes-extension`, `changes-usage-login` |
| Lists that an extension joins or leaves: `quota-providers-changed`, `tracker-providers-changed`, `source-control-providers-changed` | after `guests-changed`, and for trackers also when the extension has no tracker | before `guests-changed` and only for the list it is on: `changes-extension`, `changes-extension-tracker`, `changes-extension-source-control` |
| `guests-changed` after a new organization policy | E only, with `properties` | E and S, without `properties`: by code |
| `guests-changed` at the first answer of OpenCode after a start | never sent | E and S, once: a test in `web_events_tests.blood` |
| `session-statuses-ready` after a lost connection to OpenCode | twice on E | once, by code |

## Every event

"By code" means that no scene produces it: sender, recipients and fields were read in both servers, not compared by playing.

| Event | Channels | Scene |
|---|---|---|
| `account.changed` | E S | account chain `signin`, recipients by code |
| `account-consent.changed` | E S | account chain `brought`, recipients by code |
| `account-keys.changed` | E S | account chains `signin`, `keys`, recipients by code |
| `account-sync-changed` | E S | account chain `sync`, recipients by code |
| `agent-memory-changed` | E | `changes-memory-by-hand` proves the silence after an edit in the panel. The event after an agent or a dream by code |
| `auto-review.updated` | E S | `sessions` |
| `browser-control-preferred` | E, the page that drives | `browser-window` in `files/scenes-other.ts` |
| `browser-control-request` | E, the page that drives | `browser-request` in `files/scenes-other.ts` |
| `browser-provider-reset` | E | the browser scenes of `extensions/browser.ts` |
| `dispatch.outbox` | E S | `sessions`; of a hosted workflow agent by code |
| `event-stream-ready` | E | `changes-*` |
| `extension-waits.updated` | E S | `leads`, `workflows` |
| `file-open-request` | E | `changes-file-open` |
| `guest-marks-changed` | E S | by code |
| `guest-plugin-options-changed` | E | by code |
| `guest-service-event` | E S | by code |
| `guests-changed` | E; E S after a policy and at the first answer of OpenCode | `changes-extension*` |
| `heartbeat` | E | by code: the players leave it out. To a paired computer Blood sends an SSE comment instead of this event; the old and the new server both take it as a sign of life |
| `lead-brief-changed` | E S | `leads-brief-told` |
| `lead-overview-changed`, `watch-changed` | E S | `leads` |
| `limit-failover` | E S | `workflows` |
| `message-queue.updated` | E S | `sessions`, `workflows`, `machines` |
| `node-extension-waits.updated`, `node-guest-service-event`, `node-guests-changed` | E S | by code |
| `node-queue-stream` | E S | by code: the computer is connected before the scene listens |
| `node-stream` | S | `events of another computer` |
| `node.status` | E S | **not to windows of this server**: Blood sends it to paired computers only. No window reads it, only a computer does |
| `node.turn-end` | E S | by code |
| `notification` | N S | `quota`, `scm`, `workflows`, `machines` |
| `notification-stream-ready` | N | `changes-*` |
| `page-settled` | E S | by code |
| `page-waiting` | E S | `workflows` |
| `permission-auto-accept.updated` | E S | `sessions` |
| `permission-auto-accept.left-for-user` | E S | by code |
| `plan-open-request` | E | `control-knowledge-show` |
| `pr-watch.updated` | E S | `workflows` |
| `project-context-changed` | E S | `knowledge`, `sessions` |
| `quota-credentials-changed` | E | `changes-usage-login` |
| `quota-providers-changed` | E | `extusage`, `changes-extension` |
| `received-page`, `share-page` | E S | `knowledge` |
| `render-later.updated` | E S | `sessions` |
| `routing.decision` | E S | `changes-routing-no-classifier`, `changes-routing-picks`, `changes-routing-classifier-fails` |
| `routing.safety-skipped` | E S | `classifier-permission-evaluate` |
| `routing.updated` | E S | `changes-routing-settings` |
| `scheduled-task-ran` | E | `workflows` |
| `session-activity`, `session-status` | N S | `changes-context-and-goal`, `sessions`; of a space `requests, chats and events of a space` |
| `session-archived` | E S | `sessions` |
| `session-assist` | E S | `sessions`, `leads` |
| `session-created` | E | `changes-chat-in-a-worktree` |
| `session-drafts-changed`, `session-folders-changed` | E S | `changes-folders-and-drafts` |
| `session-metadata` | E S | `changes-context-and-goal` |
| `session-statuses-ready` | E S | `sessions`; of another computer by code |
| `session-todos` | E S | `sessions`, `changes-todos-and-terminal` |
| `session-warming` | E S | by code |
| `settings-changed` | E | `changes-settings`, `changes-settings-by-hand` |
| `source-control.activity` | E | `scm` |
| `source-control-providers-changed` | E | `changes-extension-source-control` |
| `space-progress`, `space-setup`, `space-task-title.updated` | S | by code, over the same path as `space-stream` |
| `space-queue-stream` | E S | `requests, chats and events of a space` |
| `space-stream` | S | `requests, chats and events of a space` |
| `terminal-sessions-changed` | E S | `changes-todos-and-terminal`; of another computer and of a space in `machines` |
| `themes-changed` | E | `changes-themes` |
| `tracked-items.changed` | E, who reads the card | `knowledge` |
| `tracker-providers-changed` | E | `changes-extension-tracker` |
| `workflow-run`, `workflow-run-removed` | E S | `workflows` |
| `worktree-changed` | E | `changes-chat-in-a-worktree` |

## Found beside the events

When OpenCode cannot give its logins, every provider and the agent's `usage.read` repeat its failure
(`UnexpectedStatus: 500`), as in the old server. Blood answered 503 on the page and "Usage is not available on this
server" to the agent. Scenes: `changes-agent-reads-usage-without-logins`, `changes-agent-reads-extension-usage`.
