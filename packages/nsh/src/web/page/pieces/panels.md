# Panels

Each of these surfaces has its page root around the panel's contents, on the desktop and on the phone, and the frame around it stays the engine's until `context` or `shell` is on:

| Surface | Root |
| --- | --- |
| `workflows` | `app/surfaces/workflows.tsx`, for both |
| `git` | `app/git/GitScreen.tsx`, `app/mobile-shell/workspace-git.tsx` |
| `files` | `app/files/index.tsx`, `ui/mobile-workspace-drawer.tsx` |
| `board` | inside the board's own box in `ui/source-board-view.tsx`, because that box lies over the window and is hidden with it |

With `context` on, Workflows and the desktop's Git are page DOM whatever their own switch says. They lost their roots in f20d5c7b1c because they opened slower with them, so time both with the whole window on.

A panel sends parts of itself elsewhere: its toolbar into the frame's header, its dialogs into the frame. Such a part has to be made by whoever draws the place it goes to. `drawnHere(place)` remembers that when the place is created, and `drawnFor(place, render)` renders for it. An element made by the other side is lost there, and `lacks()` names it.

JSX that a component makes before its page root and passes into it is the engine's and is lost as well. Pass a function.

The picture inside an `Image` is a block. As an inline element it stands on the text's baseline when the `Image` has the class `block`, as a file icon does, and is cut off at the bottom.

A `flex-1` part directly in a box that fills another (`inset-0`) may be smaller than its content, as in the engine. Otherwise a panel in a low zone grows past the window and its last rows cannot be reached.

The layer's stylesheets make the browser compute every style in the window again. `startPageLayer` in `App.tsx` therefore adds them before the app is mounted, if any surface is on. With all of them off nothing is added.
