# Workflow client state

## Ownership

This module owns workflow response parsing, event-fed run state, saved-workflow discovery and project scope, and the panel's pure models: the list's grouping and search (`navigation.ts`), the result's shapes (`resultModel.ts`), the declared-args form (`args.ts`) and the brief a new workflow session gets (`newWorkflow.ts`). The server owns execution and full scripts and answers; the panel owns presentation.

## Invariants

- Failed reads preserve known runs and saved workflows. Events arriving after a read starts supersede that read; monotonically increasing request identities reject responses from retired runtimes, and deleted run IDs never return through a late read.
- Session and project reads merge run by run so independent reads and events cannot erase each other. Turning workflows off marks reads stale without discarding known state, and re-enabling permits fresh admission.
- Projects include sessions in their root and worktrees, while saved scripts remain at the project root. An isolated space keeps its own scope so host scripts and runs cannot leak inside.
- Saved workflow files refresh when a showing surface mounts because agent-created files have no dedicated discovery event; the panel also reads them again each time the session its New workflow form opened ends a turn. Open workflow tabs retain their entry point; availability remains separate from the user's tool toggle.
- Run reports use a server-authored synthetic-message envelope and metadata identity. Agent spend excludes cache reads and replayed answers so the displayed work reflects this attempt; summaries omit scripts and full answers until requested.
- A summary from an older server has no `steps` or `questions`; both read as empty lists. A question's id in the session's pending pages is `workflow:<runId>:<key>`, built the same way as on the server, and a page with that prefix never holds the session's turn (`useIsPageWaiting` skips it).
- Search over runs reads only what the run summaries in the store hold (names, session titles, agent labels, questions and answers, log lines, the result's preview, the error). It never fetches a run file, so a word that appears only deep in a full result does not match.
- The declared-args form keeps every arg key it does not show (a triggered run's `trigger`), leaves an empty optional field out so the server fills its default, and reports the first field that is missing or does not parse; the server's check is the authority.
- A new workflow session's visible message is the user's own words; the brief rides as a synthetic part and is English, like every prompt OpenChamber writes for an agent.

## Decisions

### Why the routed opener takes the workflow scope

The caller resolves the scope from the shown project. The UI store imports only the workflow selection and draft store, since importing the whole panel pulls session and directory stores into its initialization. The routed action then reveals the same run screen in the window that owns the panel.

### Why workflow reads resolve the session store at request time

The sync provider subscribes to run activity during module initialization.
Loading the session UI store from the workflow API at import time reaches the
sync provider before the workflow store exists. Workflow reads resolve the
session store when they need the directory for the request.

### Measured cost of live agent activity

Live activity reads the run directory's store (see `components/chat/workflows/DOCUMENTATION.md`). Measured on the dev build in headless Chrome with twelve agents working (two runs of six, tool calls and streamed text), main-thread time per second over eight five-second windows each: the wide panel's Progress with the live rows and column, median 16 ms of script and 38 ms of tasks; the same view with them switched off, 13 ms and 20 ms. That is under 2% of a core for the feature, inside the renderer budget, so no server-side activity feed was added.
