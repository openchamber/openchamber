# Workstreams

Workstreams group sessions from any project around one piece of work.

- A workstream definition is `{ id, name }` stored in the profile `workstreams` setting, shared by every surface of the instance. Definitions live in the session display store's `workstreams` slice, hydrated from settings like sidebar pin lists.
- Membership is one workstream id per session, stored in session metadata at `openchamber.workstream.id` (`lib/workstreams.ts`). A session belongs to at most one workstream and may have none. Moving a session replaces the id; removing it clears the key.
- Workstreams is a built-in sidebar section (`workstreams`), ordered and hidden through the sidebar sections settings like Pages. It is always shown before Projects by default, even with no workstreams: its header has the create action and its empty row opens the create dialog.
- Inside the section, each workstream has a nested collapsible caption listing its member roots; it does not claim sessions from their projects. Workstream captions carry a menu to rename (dialog), archive or restore, and delete the workstream.
- Archiving keeps the definition and memberships (extensions still resolve the workstream id) and moves the caption under an Archived group that is always the last block in the sidebar, after Projects and any machine sections, while Workstreams is visible. The dialog also lists archived workstreams with a restore action. Deleting removes its definition only. Session metadata that still names the deleted id is ignored, so those sessions show as unassigned; no multi-session metadata writes are needed.
- `workstreamSessions.ts` collects the member roots. Subagent sessions, archived sessions, sessions in deleted workstreams and gone archived sessions stay out of the sidebar grouping.
- `workstreamActions.ts` owns the dialog requests and the settings writes. `SessionActionsMenuItems` offers the Workstream submenu for top-level sessions only, and each workstream caption in the sidebar offers rename and delete through `WorkstreamRowMenu`.
- `lib/workstreams.ts` is the single parser for definitions and metadata. Extension snapshots use it to resolve a session's live workstream id, so deleted definitions are not exposed to extensions.

## Decisions

### Why membership lives on the session and not in a workstream record

Session metadata already travels with the session through moves, renames, archive and sync, the same way pins do. A list of session ids on each workstream would need fan-out writes on move and cleanup when sessions disappear, and could disagree with the session's own record after a failed write.

### Why a session has one workstream

Extensions scope their own data to a workstream id (for example Questions). One id per session gives the session's items one unambiguous scope without a separate active-workstream choice on every surface. Grouping rules that need a session in more than one place use sidebar sections instead.

### Why workstreams are a built-in sidebar section

The sections settings already own section order and per-surface visibility. As a built-in with its own block, Workstreams takes its place in the sections manager without becoming a filter over works. Each member list reuses the work-entry renderer, while the section and per-workstream headers add their own create, rename and delete actions.
