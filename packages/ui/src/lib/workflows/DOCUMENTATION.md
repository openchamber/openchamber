# Workflow client state

## Ownership

This module owns workflow response parsing, event-fed run state, saved-workflow discovery and project scope. The server owns execution and full scripts and answers; the panel owns presentation.

## Invariants

- Failed reads preserve known runs and saved workflows. Only one request per session runs at a time. Reads requested during that request share one follow-up; the superseded reply cannot replace a project read. A loaded session is ready during a refresh or retry; before the first success it is loading. Events arriving after a read starts supersede that read, and a project read already in flight cannot replace a fresh session list. Runtime resets retire pending reads, and deleted run IDs never return through a late read.
- Session and project reads merge run by run so independent reads and events cannot erase each other. Turning workflows off marks reads stale without discarding known state, and re-enabling permits fresh admission.
- Projects include sessions in their root and worktrees, while saved scripts remain at the project root. An isolated space keeps its own scope so host scripts and runs cannot leak inside.
- Saved workflow files refresh when a showing surface mounts because agent-created files have no dedicated discovery event. Open workflow tabs retain their entry point; availability remains separate from the user's tool toggle.
- Run reports use a server-authored synthetic-message envelope and metadata identity. Agent spend excludes cache reads and replayed answers so the displayed work reflects this attempt; summaries omit scripts and full answers until requested.
