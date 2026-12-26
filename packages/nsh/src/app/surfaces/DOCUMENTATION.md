# Context panel surfaces

Three bodies for context panel tabs, each taking the panel's effective `directory` and an optional `testID`. Each reads the same stores and modules as its React counterpart and hands the results to the unit as its lifted props; React hooks run through `useHook`.

- `WorkflowsSurface` (`workflows.tsx`) is React's `WorkflowsPanel` body: the current session, the project scope (`useWorkflowProjectScope`), the project's runs (`useProjectWorkflowRuns`), the saved workflows (`useSavedWorkflows`, reloaded when the writer session goes idle), the owner titles, and the panel store's selection, screen, reveal counter and draft. Starting, running again, the run detail, run actions, delete and the saved page's labels and refresh call `lib/workflows/*` as React does; the new-workflow session starts natively (see *Not wired*).
  - `runViewProps` gives the run view `useWorkflowRunDetail`, the origin, time and duration labels, the run actions, highlighting (`useHighlightedLines`), and what the agents view and the live column read: agent detail, wait, model, trail and the child-session opener (see *Not wired*). The hook-shaped functions (`useWorkflowRunDetail`, `useWorkflowAgentWait`, `useWorkflowAgentModel`, `useWorkflowAgentTrail`, `useHighlightedLines`) are passed as they are; each unit runs them in its own `useHook` scope.
  - The saved page's periodic reload (`useSavedWorkflowsRefresh`) is the effect the page calls `refreshSavedWorkflows` from: it loads at once and every minute until the page's directory or triggered runs change.
- `SubagentsSurface` (`subagents.tsx`) is React's `SubagentsPanel`: rows from `useSubagentRows`, each row's task (`findSubagentTask`) from the directory's sync state, its forms and permissions from `subagent-requests.ts`, form replies and permission answers through `sync/session-actions`, the row look, elapsed time, read directory and tokens, and the child-session opener (see *Not wired*). The panel mounts it through `LeadSurface` (`app/lead`), which puts a lead's Overview in its place.
- `ReceivedPagesSurface` (`received.tsx`) mounts the received page for a `pages` tab with a `targetPath`, otherwise the list, as React's `ContextPanel` and `ContextSurfacePanes` choose.
  - The list starts the feeds (`useSharedPagesFeeds`) and reads the received and waiting feeds; Retry reloads the received feed; a waiting page opens its session through `openSession`.
  - The page reads `useReceivedPage`, refreshes once, renames its tab, adds the page to chat, and its PIN prompt opens the page through the API. It reads the document (`fetchReceivedPageDocument`) and sends answers (`answerReceivedPage`) through the same API. See *Received page document*. The phone shell mounts the same `ReceivedPageSurface` in its full-screen page.

`received-tabs.ts` holds React's `useOpenReceivedPage` and `useReceivedPageTabTitle` (`components/chat/sharePages/received/openReceivedPage`): the UI store's `openContextPanelTab` on the panel's directory, the rename without revealing the tab.

## Received page document

The page is untrusted. `received-page-shell.ts` runs React's own shell (`buildReceivedPageShell`) in the WebView, so its CSP, the page's `sandbox="allow-scripts allow-forms"` iframe, the message filter and the user-activation check come from `packages/ui` unchanged. The NSH part is limited to what the WebView needs:

- The shell is passed as HTML, decoded from React's `data:` URL.
- React's script gets a stand-in `window`. Its `parent` sends JSON strings through `window.nsh.postMessage`. Its `message` listener reads JSON only from the app: the window around the shell in a browser, and in a native WebView the untrusted event without a source that the engine dispatches. Everything else keeps its real source, so the script still tells the page's frame apart. The page itself has no access to the shell.
- The shell signs every message to the app with a token the page never sees, and the frame drops the rest. In a browser the page has no `window.nsh`, but a native WebView can offer its bridge to every frame, and an answer posted there would skip the user-activation check.
- The shell has a base address of its own (`received-page.invalid`). An inline document otherwise inherits the app's address as `document.baseURI`, which React's `data:` shell never exposed.
- The lockdown runs inside the shell. NSH's `DOMParser` (`src/host/dom-parser.ts`) runs `lockDownReceivedDocument` and would put the policy first too, but it has no adoption of misnested formatting (`<b>x<i>y</b>z</i>`), so rewriting a page with it changes how the page looks. The host therefore calls `lockDownReceivedDocument` on an empty document, and the shell moves that head's policy and saved answer to the front of the head of the page the browser parsed. It reads `head` through `Document.prototype`, because an element named `head` in the page hides `document.head`.

`received-page-panel` builds the web view once for a page and passes later states of the page into it. Building it again on a new state would reload the page and drop what the reader has entered.

As in React, a link to a place in the same page (`href="#part"`) leaves the page: it resolves against the shell's address, which the CSP blocks.

`subagent-requests.ts` reads the subagents' requests from the server, because NSH's child stores hold none and the global store keeps only their ids and names, without the command or the questions. The global store says when to read and which requests still wait. A failed read runs again after 3 seconds, and a failed answer reads the list once more, so a request that was answered elsewhere leaves.

At startup React's seed of the global store skips a session that the session list does not hold, as a subagent's usually is, and React's directory bootstrap makes up for it. NSH has no such bootstrap, so `state/session-request-seed.ts` adds what those sessions waited for before the page opened. Without it such a subagent looks finished.

The permission shortcuts belong to one card at a time (`ui/permission-keys.ts`), as in React's `usePermissionResponse`: the one that appeared last, or the one with a focused button when both show the same request. React mounts the dock over the message field before the panel's card when a request arrives, while in NSH each reads the request by itself, so a dock that shows a new request goes behind a card that already has it. No card answers the keys while a reason field has the focus.

## Not wired

- A chat tab in the context panel (`app/context-panel/chat-surface.tsx`), where a subagent or a workflow agent opens on desktop as in React's `useOpenChildSession`, shows the session's newest page of messages, live, with its permission and form cards. It has no older-history paging, message actions or composer; the panel header's button opens the session in the main chat, which has them. The data layer follows one session beside the open one, so it shares that slot with the /btw panel: the newest view holds it and the other waits (`app/btw/side-session.ts`).

- New workflow: the writer session starts through React's `startNewWorkflowSession`, so it carries the session title and the hidden brief (what file to edit, the triggers and time zone to keep, check and save without running). Sending only the visible text through `Data.start` lost all of that.
- Workflow agents' history: React's live column loads a focused agent's messages (`useAgentSessionHistory` → `fetchMessagesForSession`), which throws in NSH for the same missing refs, so the container passes no `loadHistory`. The focus shows React's state for an agent with no loaded history: no "Doing" and no "Wrote" sections. Native ask: loading another session's messages into its directory's child store (the native transcript holds only the open session).

- Live run updates: React applies `openchamber.workflow-run` events through `sync/sync-control-events`; NSH does not run that stream. The container reloads the project's runs (`loadDirectory` on the scope's directories, which the store's own effect skips once a directory is ready) after starting a saved workflow, running one again, a run action (approve, decline, stop, resume) and an answered question, so the started run appears and an answered question clears. Progress between those moments shows only on the next reload. Native ask: the control event stream, or a runs subscription.
- The run header's toolbar fit (`useToolbarFit`) needs a measured overflow; the header stays at its full arrangement.
- Subagent rows' live activity line and context reading (`activity`, `context`, `activityStartedAt` of `subagent-status-row`) are not passed by `subagents-panel`. NSH's child stores hold session metadata, not transcripts, so the agent trail, reply model and activity read empty.

## Unadmitted modules used

- `components/chat/sharePages/received/addReceivedPageToChat.ts`
- `components/chat/sharePages/received/receivedPagesStore.ts`
- `components/chat/sharePages/received/useReceivedPage.ts`
- `components/chat/sharePages/waitingAnswersStore.ts`
- `components/chat/subagents/subagentTask.ts`
- `components/chat/work-status/telemetry.ts`
- `components/chat/work-status/useSubagentRows.ts`
- `components/chat/workflows/workflowAgentTrail.ts`
- `components/chat/workflows/workflowRunLabels.ts`
- `components/chat/workflows/workflowRunPresentation.ts`
- `components/code/useHighlightedLines.ts`
- `hooks/useSharedPagesFeeds.ts`
- `lib/received-pages/api.ts`
- `lib/router/openSessionFromRoute.ts`
- `lib/share-pages/api.ts`
- `lib/workflows/api.ts`
- `lib/workflows/newWorkflow.ts`
- `lib/workflows/panel.ts`
- `lib/workflows/project.ts`
- `lib/workflows/runDetail.ts`
- `lib/workflows/saved.ts`
- `lib/workflows/store.ts`
- `sync/session-actions.ts`
- `sync/session-read-directory.ts`
- `sync/sync-context.tsx`
