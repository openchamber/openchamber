# Panels

A page root stands around the panel's contents, and the frame around it stays the engine's until `context` is on:

| Surface | Root |
| --- | --- |
| `workflows` | none yet: with a root the panel opened 68 ms later and its longest gap between frames grew from 139 to 211 ms (f99644510a, 20 plays) |
| `git` | on the phone only, `app/mobile-shell/workspace-git.tsx`: on the desktop the longest gap grew from 126 to 191 ms in the same run |
| `files` | `app/files/index.tsx`, `ui/mobile-workspace-drawer.tsx` |
| `board` | inside the board's own box in `ui/source-board-view.tsx`, because that box lies over the window and is hidden with it |

A panel sends parts of itself elsewhere: its toolbar into the frame's header, its dialogs into the frame. Such a part has to be made by whoever draws the place it goes to. `drawnHere(place)` remembers that when the place is created, and `drawnFor(place, render)` renders for it. An element made by the other side is lost there, and `lacks()` names it.

JSX that a component makes before its page root and passes into it is the engine's and is lost as well. Pass a function.

The picture inside an `Image` is a block. As an inline element it stands on the text's baseline when the `Image` has the class `block`, as a file icon does, and is cut off at the bottom.

The layer's stylesheets make the browser compute every style in the window again. `startPageLayer` in `App.tsx` therefore adds them before the app is mounted, if any surface is on. With all of them off nothing is added.
