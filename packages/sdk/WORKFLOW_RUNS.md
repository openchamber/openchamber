# Workflow runs in extensions

| Method | Arguments | Returns | Description |
| --- | --- | --- | --- |
| `listWorkflowRuns` | `sessionId: string`, `options?: GuestWorkflowRunsListOptions` | `Promise<GuestWorkflowRunsSnapshot>` | Read the runs proposed in a known session |
| `onWorkflowRuns` | `sessionId: string`, `listener` | `Promise<() => void>` | Subscribe to a session's workflow run summaries |
| `openWorkflowRun` | `sessionId: string`, `runId: string` | `Promise<void>` | Open a run in the current project's Workflows panel |

Declare `"workflows"` in `contributes.capabilities`. The grant covers known sessions on the connected server. It works in local extension frames, including blocks in chat. All three calls return `UNSUPPORTED` from a paired-machine extension frame or for a paired machine's session. From a local frame they return `NOT_GRANTED` without approval. Pass a session ID the host knows, such as `ready.session.id`. An unknown session returns `NOT_FOUND`. Each list covers runs in that exact session, including its agents' progress. Runs in child sessions are separate. Runs without a session do not appear.

`listWorkflowRuns(sessionId, { runsOffset? })` requests a fresh read and returns `{ kind: 'workflow-runs', sessionId, state, runs, runsTotal, complete }`. When another read supersedes it, the call waits for the current read. `loading` means the host has no settled snapshot yet. A watch with a ready snapshot keeps its ready state while the host refreshes it. On failure `error` retains any previous runs and their count. `unavailable` has no runs and means the workflow feature or agent workflow tool is off, or the host does not support workflows.

Each page has up to 100 runs in creation order. `runsOffset` is a non-negative safe integer and defaults to 0 for the latest 100 runs. With `{ runsOffset: 100 }`, the next page skips those 100 runs. `runsTotal` counts the runs currently retained by the host before paging. New runs and removals can shift pages even when the total stays the same. `complete` is `true` only for a `ready` snapshot containing every retained run and all its phase and agent entries, with no phase title shortened. An empty page confirms an empty session only if `complete` is `true`.

`onWorkflowRuns(sessionId, listener)` sends the first page and then changes, including availability changes. Await registration and use the returned unsubscribe function. It shares the 32-subscription limit per frame with workspace, shells and knowledge. Frame disposal, lost approval or a switch to a different server ends the subscription. The mobile app keeps the same frame and subscription across a direct/relay switch to the same server. If the session leaves the connected server's known sessions, the subscription sends one final empty `unavailable` snapshot and ends; register again if the session returns.

A run has `id`, `sessionId`, `name`, `description`, `state`, `attempt`, `createdAt`, `startedAt`, `endedAt`, `currentPhase`, `phases`, `agents`, and `agentsTotal`. The phase list contains up to 100 titles in workflow order. The agent writes the run name, description and phase titles. The host truncates the name to 64 characters, the description to 500, and phase titles to 120, including the current phase and each agent's phase.

Run states are `awaiting-approval`, `running`, `waiting`, `completed`, `failed`, `stopped`, and `declined`. Agent states are `queued`, `running`, `completed`, `failed`, and `stopped`.

Each run includes up to 100 agents in run order, with `index` (zero-based position in the run), `phase`, `state`, `sessionId`, `startedAt`, and `endedAt`. Compare `agentsTotal` to `agents.length` to see if any agents were omitted. Run paging does not page through a run's agents. Missing agent session IDs and start/end times are `null`. Summaries exclude agent keys and labels, machine IDs and names, directories, saved workflow names, steps, questions and their choices and answers, triggers, webhooks, errors, scripts, prompts, arguments, logs, results, agent answers, models, and usage. The grant does not start, approve, stop or change runs.

`openWorkflowRun(sessionId, runId)` opens the selected run without switching chats. On a phone it opens the Workflows tab. The run must be in the scope of both the frame and the visible Workflows panel. A run outside that scope returns `HOST_REJECTED`. A missing run in the requested session returns `NOT_FOUND`; a missing directory returns `NO_DIRECTORY`. Opening returns `UNSUPPORTED` when a full-screen page covers the Workflows panel, in Electron Mini Chat, or when workflows are unavailable. Reads and subscriptions still work in Mini Chat when the host has workflows enabled. VS Code does not load extensions.

If the side panel is detached, `openWorkflowRun` resolves once the host forwards the request to that window. The result does not confirm that the window opened the run.
