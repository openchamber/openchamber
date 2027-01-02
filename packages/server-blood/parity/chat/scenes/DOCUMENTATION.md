# Chat parity scenes

## changes.ts

- `changes.ts` covers what windows are told when something changes, on every channel they listen to.
- In `changes.ts` the socket is always open.
- These scenes open the two event streams beside the socket, because an event on the wrong channel is either lost for some windows or heard twice by others.
- `reports/events.md` lists the events.
- In `settings-by-hand` the old server puts what is missing back on its own after such an edit.
- The settings group compares that edit.
