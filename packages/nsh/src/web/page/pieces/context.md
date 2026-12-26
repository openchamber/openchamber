# The panels' frame and the phone's workspace drawer

`context` draws three places, each with its own page root:

| Place | Root |
| --- | --- |
| A zone's card: header, tabs, toolbar and what lives inside it | `ui/context-panel.tsx` |
| The panels that stay alive while another is shown | `app/context-panel/kept-panes.tsx`, one root over the window |
| The phone's workspace drawer | `app/mobile-shell/MobileShellView.tsx`, over the window |

The zone's own box stays with whoever lays out the chat beside it, because its width and the chat's move together. So the glide of the width is still the engine's until the chat's surface is on. The card inside, its fade and everything on it are the page's.

A kept panel moves between zones without being made again: a page inside the Browser would reload and a terminal would lose its place. All of them therefore live in one root, whatever the switches of `git` and `files` say.

`PageRoot over` lies over the window and lets the pointer through where it draws nothing.

`drawnOn(surface, render)` is for parts that are made before their root, such as a tab's icon. `drawnFor` cannot serve them, because it needs the place to exist.

A side chat's messages are still the engine's, in an `EngineArea`. A data file's table is too, placed by `pieces/hosts.ts`. A terminal fills the box that its menu makes around it, so that `ContextMenu` takes `class="h-full w-full"`.

A swipe that counts when the finger lifts needs `onFingerLift` (`finger-lift.ts`) on the page. The browser sends `pointercancel` once it may scroll, so `onTouchEnd` never comes.

The scenario `page-context.mjs` plays all of it against React, with the switch on, with every panel's switch on and with all of them off. `page-board.mjs` does the same for Issues and PRs.
