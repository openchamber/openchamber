# terminal-hold-size

`Terminal` gets the prop `holdSize`. While it is set, the terminal keeps the size it has: its lines do not wrap again and `onResize` stays silent, whatever its box does. Once it is unset, the newest size applies at once and is reported once. The first size waits too.

Without the prop nothing changes: a size applies once it has held for 80 ms. That suits a drag, but not a box that glides to another width. When a frame of the glide took longer than 80 ms, a width that the box only passed counted as held. A shell redraws its prompt at each width it is told, so a terminal moved from the right panel to the bottom had a prompt of 44 characters drawn at 43 columns and then at 110, over the line of output above. Waiting for some frames more only moves the limit, since an animation can draw its start twice and frames can be late.

The page layer sets it (`src/web/page/pieces/hosts.md`). The engine's own views do not need it: a layout animation lays the terminal out at its last size at once and moves only what is drawn.

## Tests

`loop engine-test nsh-base --test base term::`: `a_held_size_waits_however_long_and_applies_once_at_the_release`. In the app: `tools/nsh-lab/loop/scenarios/terminal-width.mjs`.
