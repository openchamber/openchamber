# `useSidebarPeek`

Call the hook under `useHook` from `main-layout`. Feed the return value to `sidebar` and pass a stable host adapter. The adapter observes the window without taking hits from the chat. Report start-relative pointer distance using the current layout direction, whether the pointer is below the header, and the pointer kind and button state. Send `outside-press` only outside the sidebar and any popup. Send Escape with its handled and composition flags, and report when the pointer leaves the window.

`isHeldOpen` reads whether an editable descendant of the sidebar has focus or a visible popup is open. Native `reduceMotion()` controls the exit animation; call `onAnimationEnd` for the sidebar's own animation. The 50 ms dwell and 300 ms leave delay are unchanged.
