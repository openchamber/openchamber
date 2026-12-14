# Session goals

## Ownership

The server owns the goal loop, objective files and `openchamber.goal` session metadata. NSH owns the one-shot composer arm and the goal controls in the composer and Work Status.

## Invariants

- An armed send with text captures the budget and objective override before any asynchronous work. It saves the goal after the session exists and before native prompt admission, which adds the goal instructions as synthetic text. If the save never lands, it restores the arm only on the same runtime.
- Edits keep the existing goal ID and accounting. When the objective route confirms the ID, the metadata write uses the shared compare-and-set protocol. Missing objective file support keeps the objective inline.
- Goal writes preserve neighboring metadata and use the goal loop's metadata route. The response updates the session index; native metadata announcements keep it current. The composer refreshes the open session record on entry and when it becomes idle, and never replaces a metadata change that arrived while the read was in flight.

## Decisions

### Why the actions share the metadata protocol but use native Stop

The shared metadata helper handles conditional writes, sibling fields and directory routing. React's Stop reads sync action references that NSH does not install, so pausing or clearing an active goal calls `Data.abort`.

### Why the web build refreshes while the checker runs

The web build has no native control-stream reader. While the open session is idle with an active goal, the composer re-reads just that session until the goal settles or a turn starts.

### Why Work Status offers the goal dialog on a session with no goal

The composer's target still arms the next message with one press. The Session section provides a direct way to set an objective on an existing session without sending a prompt.
