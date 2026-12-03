# Workflow runs in extensions

| Method | Arguments | Returns | Description |
| --- | --- | --- | --- |
| `listWorkflowRuns` | `sessionId: string`, `options?: GuestWorkflowRunsListOptions` | `Promise<GuestWorkflowRunsSnapshot>` | Read the runs proposed in a known session |
| `onWorkflowRuns` | `sessionId: string`, `listener` | `Promise<() => void>` | Subscribe to a session's workflow run summaries |
| `openWorkflowRun` | `sessionId: string`, `runId: string` | `Promise<void>` | Open a run in the current project's Workflows panel |

Declare `"workflows"` in `contributes.capabilities`. The grant covers known sessions in every project the user has added. All three calls return `NOT_GRANTED` without approval. Pass a session ID the host knows, such as `ready.session.id`. An unknown session returns `NOT_FOUND`. Each list covers runs proposed in that exact session, including its agents' progress. Runs proposed by child sessions are separate.

`listWorkflowRuns(sessionId, { runsOffset? })` waits for a fresh read and returns `{ kind: 'workflow-runs', sessionId, state, runs, runsTotal, complete }`. If a request for that session is already in flight, callers share one follow-up read. `loading` means a read is in progress before the first success. A loaded list is `ready` during a refresh or retry. On failure `error` retains any previous runs and their count. `unavailable` has no runs and means workflows are off or unsupported by the host, such as with external OpenCode or in VS Code.

Each page has up to 100 runs in creation order. `runsOffset` is a non-negative safe integer and defaults to 0 for the latest 100 runs. With `{ runsOffset: 100 }`, the next page skips those 100 runs. `runsTotal` counts the runs currently retained by the host before paging. New runs and removals can shift pages even when the total stays the same. `complete` is `true` only for a `ready` snapshot containing every retained run and all its phase and agent entries, with no phase title shortened. An empty page confirms an empty session only if `complete` is `true`.

`onWorkflowRuns(sessionId, listener)` sends the first page and then changes, including availability changes. Await registration and use the returned unsubscribe function. It shares the 32-subscription limit per frame with workspace, shells and knowledge. Frame disposal, lost approval or a runtime switch ends the subscription. If the session leaves the host's known sessions, the subscription sends one final empty `unavailable` snapshot and ends; register again if the session returns.

A run has `id`, `sessionId`, `name`, `description`, `state`, `attempt`, `createdAt`, `startedAt`, `endedAt`, `currentPhase`, `phases`, `agents`, and `agentsTotal`. The phase list contains up to 100 titles in workflow order. The agent writes the run name, description and phase titles. The host truncates the name to 64 characters, the description to 500, and phase titles to 120, including the current phase and each agent's phase.

Each run includes up to 100 agents in run order, with `index` (zero-based position in the run), `phase`, `state`, `sessionId`, `startedAt`, and `endedAt`. Compare `agentsTotal` to `agents.length` to see if any agents were omitted. Run paging does not page through a run's agents. Missing agent session IDs and start/end times are `null`. Agent keys and labels, directories, scripts, prompts, arguments, logs, errors, results, agent answers, models and usage are private. The grant does not start, approve, stop or change runs.

`openWorkflowRun(sessionId, runId)` selects the run without switching chats. It can open any run the visible Workflows panel would list for the current project: the visible directory, the project root, and its known worktrees. A run outside the frame's and visible chat's scope returns `HOST_REJECTED`. A missing run in the requested session returns `NOT_FOUND`; a missing directory returns `NO_DIRECTORY`. Opening returns `UNSUPPORTED` in Electron Mini Chat, on phones, or when workflows are unavailable. Reads and subscriptions still work in Mini Chat and on phones when the host has workflows enabled. VS Code does not load extensions.

If the side panel is detached, `openWorkflowRun` resolves once the host forwards the request to that window. The result does not confirm that the window opened the run.
