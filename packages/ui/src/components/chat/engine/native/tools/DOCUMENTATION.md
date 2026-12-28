# Native tool rows

## Ownership

Static tool rows and expandable headers own their DOM and row-level actions.
The React controllers continue to own live shell and subagent state. The
expanded body uses the same React component as the React transcript.

## Invariants

- Streaming updates retain the row, header, and text nodes. Labels, paths,
  diff counts and attributes are written only when their values change.
- Child reconciliation owns only the native children. React portals keep
  ownership of the children they mount.
- A live duration subscribes to the shared clock only while it displays time
  that changes, and a tick updates only its text node.
- A running tool's title uses the shared shimmer mask while the animated
  indicators setting is on. `busyTitle` owns the slot, so static and
  expandable rows share it, and the slot is released when the row stops
  running or errors, when the row is disposed, and while the transcript is
  suspended (`toolRows.clockPaused`). A call whose permission is pending keeps
  its title still (`toolRows.callsAwaitingPermission`); a row that groups calls
  shimmers while any of them runs without waiting.
- The message expansion cache lives outside either renderer. A row announces
  `openchamber:row-expand` before changing its expanded state.
- An expanded body restored from cache mounts immediately. A newly opened body
  joins the same deferred queue as the React rows; closing or disposing the
  row cancels the pending mount.

## Decisions

### Why grouped Read buttons are keyed by file path

A group can lose one of its reads while the other files remain visible.
Retaining the button for each surviving path matches the React row and keeps
focus on the same file. Reusing buttons by position can move focus to another
file or drop it entirely. Both renderers call `openStaticToolFile`: a directory
is revealed in Files or VS Code Explorer, while a file keeps its offset.

### Why some collapsed rows have an island

A background command or a subagent can change its label or stop action while
the row is collapsed. The same React controllers publish those values to the
native header, so both transcripts follow the same live state. The body and
its output remain unmounted until expansion.

### Why scripts keep their summary when a named tool has its own view

The first nested call is only a partial list while the script runs. Use its
action in the script summary throughout execution and after completion. Once
the script settles with one named call, its expanded body can give that call's
result its own view without changing the header.

### Why a shimmering tool title keeps its dimmed opacity

A running title is already dimmed with `opacity-70`, and that dimming does not
depend on the setting. The sweep rides on top of it, so it reads fainter than
the status label's, and a turn that runs several tools at once stays quieter
than its one status line. Removing the dimming would also change how a running
title looks with the setting off.

### Why tool buttons use the list tooltip

Image open, quick open, patch file, subtask and stop buttons supply their
labels through `data-row-tooltip`. They use the list tooltip's default top
side and mount no button or tooltip islands. The tool environment shares the
React subtask routing so a native button still opens in the correct column,
session or context panel.
The expanded diff body owns its controls and their actions. When it portals
file and diff buttons into the native header, those buttons use the list
tooltip as well.
