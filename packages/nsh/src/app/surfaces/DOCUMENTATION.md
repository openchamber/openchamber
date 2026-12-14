# Context panel surfaces

Three bodies for context panel tabs, each taking the panel's effective `directory` and an optional `testID`. Each reads the same stores and modules as its React counterpart and hands the results to the unit as its lifted props; React hooks run through `useHook`.

- `WorkflowsSurface` (`workflows.tsx`) is React's `WorkflowsPanel` body: the current session, the project scope (`useWorkflowProjectScope`), the project's runs (`useProjectWorkflowRuns`), the saved workflows (`useSavedWorkflows`, reloaded when the writer session goes idle), the owner titles, and the panel store's selection, screen, reveal counter and draft. Starting, running again, the run detail, run actions, delete and the saved page's labels and refresh call `lib/workflows/*` as React does; the new-workflow session starts natively (see *Not wired*).
  - `runViewProps` gives the run view `useWorkflowRunDetail`, the origin, time and duration labels, the run actions, highlighting (`useHighlightedLines`), and what the agents view and the live column read: agent detail, wait, model, trail and the child-session opener (see *Not wired*). The hook-shaped functions (`useWorkflowRunDetail`, `useWorkflowAgentWait`, `useWorkflowAgentModel`, `useWorkflowAgentTrail`, `useHighlightedLines`) are passed as they are; each unit runs them in its own `useHook` scope.
  - The saved page's periodic reload (`useSavedWorkflowsRefresh`) is the effect the page calls `refreshSavedWorkflows` from: it loads at once and every minute until the page's directory or triggered runs change.
- `SubagentsSurface` (`subagents.tsx`) is React's `SubagentsPanel`: rows from `useSubagentRows`, each row's forms, permissions and task (`findSubagentTask`) from the directory's sync state, form replies and permission answers through `sync/session-actions`, the row look, elapsed time, read directory and tokens, and the child-session opener (see *Not wired*).
- `ReceivedPagesSurface` (`received.tsx`) mounts the received page for a `pages` tab with a `targetPath`, otherwise the list, as React's `ContextPanel` and `ContextSurfacePanes` choose.
  - The list starts the feeds (`useSharedPagesFeeds`) and reads the received and waiting feeds; Retry reloads the received feed; a waiting page opens its session through `openSession`.
  - The page reads `useReceivedPage`, refreshes once, renames its tab, adds the page to chat, and its PIN prompt opens the page through the API. The document is not loaded: the body shows React's load-failure line (`chat.sharedPage.panel.loadFailed`), and the frame never gets a shell, so nothing is answered from it. See *Not wired*.

`received-tabs.ts` holds React's `useOpenReceivedPage` and `useReceivedPageTabTitle` (`components/chat/sharePages/received/openReceivedPage`): the UI store's `openContextPanelTab` on the panel's directory, the rename without revealing the tab.

## Not wired

- Open session on a workflow agent or a subagent: React's `useOpenChildSession` opens a read-only chat tab in the context panel on desktop, but NSH's context panel has no renderer for chat tabs, so that tab would be empty. `open-child.ts` opens the child in the main chat (`setCurrentSession` with the child's directory), React's phone and VS Code path. Ask: a chat-tab renderer in the context panel, then switch back to `useOpenChildSession`.

- New workflow: the writer session starts through `Data.start` with the visible text, the picked agent, model and variant, and becomes the current session. React's `startNewWorkflowSession` cannot run here (the store's `sendMessage` goes through `optimisticSend`, which throws without the chat column's optimistic and action refs), and it sends two things `Data.start` cannot: the writer brief as a synthetic part after the visible text (`newWorkflowBrief`, private to `lib/workflows/newWorkflow.ts`) and the session title (`workflows.panel.new.sessionTitle` / `sessionEditTitle`). The writer session therefore gets the task without React's instructions to use `openchamber_workflow`, check and save. Native ask: `Data.start` taking synthetic parts and a title, and `lib/workflows/newWorkflow.ts` exporting the brief.
- Workflow agents' history: React's live column loads a focused agent's messages (`useAgentSessionHistory` → `fetchMessagesForSession`), which throws in NSH for the same missing refs, so the container passes no `loadHistory`. The focus shows React's state for an agent with no loaded history: no "Doing" and no "Wrote" sections. Native ask: loading another session's messages into its directory's child store (the native transcript holds only the open session).

- Received page document. React's `receivedPageDocument.ts` cannot run in NSH: `lockDownReceivedDocument` parses with `DOMParser`, which the NSH JS runtime lacks (it throws); `buildReceivedPageShell` returns a `data:` URL that React sets as an iframe `src`, while `received-page-frame` passes `shell.html` to the WebView as HTML; and the shell script exchanges object messages with `window.parent`, while the NSH WebView bridge carries JSON strings through `window.nsh.postMessage`. The adapter ask: an NSH shell for the WebView that (1) takes the shell as HTML, not a data URL; (2) applies the lockdown inside the WebView (prepend the CSP meta and the answer `<script type="application/json" id="oc-share-answer">` there, where `DOMParser` exists) instead of in the host; (3) speaks to the host through `window.nsh.postMessage` with JSON strings for `page`, `init`, `submit` and `submit-result`, keeping the sandboxed iframe, the shell CSP and the user-activation check of React's script. Until then the container passes neither `fetchReceivedPageDocument`, `frameShell` nor `answerReceivedPage`.

- Live run updates: React applies `openchamber.workflow-run` events through `sync/sync-control-events`; NSH does not run that stream. The container reloads the project's runs (`loadDirectory` on the scope's directories, which the store's own effect skips once a directory is ready) after starting a saved workflow, running one again, a run action (approve, decline, stop, resume) and an answered question, so the started run appears and an answered question clears. Progress between those moments shows only on the next reload. Native ask: the control event stream, or a runs subscription.
- The run header's toolbar fit (`useToolbarFit`) needs a measured overflow; the header stays at its full arrangement.
- Subagent rows' live activity line and context reading (`activity`, `context`, `activityStartedAt` of `subagent-status-row`) are not passed by `subagents-panel`. NSH's child stores hold session metadata, not transcripts, so the agent trail, reply model and activity read empty.
- Permission cards in the subagents panel get the answer action only; summary, patterns, file previews, save patterns and shortcut hints stay at their defaults.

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
