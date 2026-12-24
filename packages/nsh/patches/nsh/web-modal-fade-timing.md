# Web: a fading modal takes 150 ms

A modal with `animation="fade"` faded over 250 ms, and `onShow` and `onDismiss` came after 350 ms, the time of a slide. The dialogs of the React app fade over 150 ms.

The fade now takes 150 ms (ease-out), and `onShow` follows it. The modal is removed, and `onDismiss` comes, 100 ms after the fade should have ended: the fade starts with the next frame, and a busy page would otherwise lose the end of it. A slide keeps its 350 ms. A slide that fades because the user asked for less motion takes the time of a fade.

Tested by eye and with `loop pair --held`: the crate's browser tests do not cover a modal's motion.
