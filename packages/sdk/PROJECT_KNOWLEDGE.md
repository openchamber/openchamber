# Project knowledge in extensions

| Method | Arguments | Returns | Description |
| --- | --- | --- | --- |
| `listKnowledge` | `projectId: string, options?: GuestKnowledgeListOptions` | `Promise<GuestKnowledgeSnapshot>` | Read a page of a registered project's plans and todos |
| `onKnowledge` | `projectId: string`, `listener` | `Promise<() => void>` | Subscribe to a registered project's knowledge snapshot |
| `readKnowledgePlan` | `projectId: string`, `planId: string` | `Promise<GuestKnowledgePlanContent>` | Read plan markdown |
| `openKnowledgePlan` | `projectId: string`, `planId: string` | `Promise<void>` | Show a plan in Notes for the current project |

Declare `"knowledge"` in `contributes.capabilities`. The approval dialog describes the grant: "See the plans and todos in Project knowledge for every project you've added, including personal plans, and open a plan. Notes and agent memory stay private. Nothing can be changed." Use project IDs from `listProjects()` or `onProjects()`. The Chats knowledge root and absolute file paths also stay private.

`listKnowledge(projectId, { plansOffset?, todosOffset? })` waits for a fresh read and returns `{ kind: 'knowledge', projectId, state, plans, todos, plansTotal, todosTotal, complete }`. Each page contains up to 200 plans and 200 todos. Both offsets default to 0 and must be non-negative safe integers. They index the current order of each list, starting at 0. For example, `{ plansOffset: 200 }` advances the plans and returns the first page of todos.

`plansTotal` and `todosTotal` count the available entries before paging. `complete` is `true` only when `state` is `ready`, the snapshot contains both lists in full, and there is no shared plans folder error. The final page of a longer list still has `complete: false`. A refresh keeps a loaded snapshot `ready`. `loading` means the first read is pending, and `error` may retain earlier data. An empty page only confirms the project has no entries if `complete` is `true`.

`onKnowledge(projectId, listener)` sends the first page with the same totals and `complete` flag, then sends it again when that snapshot changes. Changes between page requests can shift entries even if the totals stay the same. Watch `onKnowledge` and compare totals while paging. Await registration and keep the returned unsubscribe function. It shares the 32-subscription limit per frame with workspace and shell subscriptions. Disposing or unmounting the frame, losing approval, or switching runtimes releases it. If the project is unregistered, the subscription sends one `error` snapshot and ends. Call its unsubscribe function to release the slot, then resubscribe with the project's current ID from `listProjects()` or `onProjects()`.

Plans contain `{ id, title, source, createdAt, progress, sessionId }`. `source` is `personal` or `shared`; `progress` is `{ done, total }` or `null`; `sessionId` is the session the plan was last sent to, or `null`. Plans listed directly from the shared folder include their file name in the ID, for example `shared:roadmap.md`. Todos contain `{ id, text, completed, createdAt, planId, dependsOn }`, with a nullable `planId` and an array of todo IDs in `dependsOn`.

`readKnowledgePlan(projectId, planId)` returns `{ id, title, body }`. `body` is the markdown after the title heading. Missing plans or markdown are `NOT_FOUND`. A plan file over the server's 800,000-byte limit can still appear in the list. Reading or opening it returns `FILE_TOO_LARGE`.

`openKnowledgePlan(projectId, planId)` shows the requested plan on the Plans tab in Notes on web, desktop, and mobile. `openSurface('notes', { tab: 'plans' })` opens the tab without selecting a plan. The plan opener works only for the project Notes already shows for the frame's current directory. A different registered project is `HOST_REJECTED`; open a session in that project first. A frame without a directory gets `NO_DIRECTORY`. An unknown plan is `NOT_FOUND`. Electron Mini Chat returns `UNSUPPORTED` for opening a plan and still supports reads. VS Code does not load extensions.

All four calls return `NOT_GRANTED` without the grant and `NOT_FOUND` for an unregistered project. Plan step progress can lag when agents edit markdown with file tools. It refreshes on the next Project knowledge change, window focus, or reconnect.
