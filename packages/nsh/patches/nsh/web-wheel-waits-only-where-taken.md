# web-wheel-waits-only-where-taken

The browser waits for the page before it shows a wheel's scroll only over the views that may keep the wheel from it.

The root had one blocking `wheel` listener (`passive: false`), so over the whole app the browser sent each wheel to the page and scrolled only once it had answered, which it does with the next frame. In the OpenChamber transcript a scroll reached the screen 39 to 42 ms after the wheel, and with a passive listener after 23 ms (Chrome's `InputLatency::GestureScrollUpdate`, 1x, medians of 432 scrolls).

The root's listener is passive now. `guardWheel` gives a blocking one to the views for which `wheel` may prevent the browser's own scroll or zoom (`guardsWheel`): a view listening to `onWheel` that is no scroll view, one that pinches, a scroll view with snap points, a zoom or a content layer, and a horizontal scroll view with no vertical one around it that can take the wheel (a disabled one or one whose content fits cannot). It is read again after each batch in which one of these changed. The layer of a dialog over the window keeps its listener. A lifted overlay (`liftFloat`) needs none: the views inside it have their own.

- A blocking listener runs `wheel` itself, since a passive root cannot prevent anything. Nested ones answer an event once.
- What a guarded view held of a scroll or a pinch ends when a wheel comes from outside it. Otherwise nsh and the browser would both scroll.
- Past an inner view at its end nsh still scrolls the one around it, and stays on it, until the browser has something to scroll itself: the person turns back for longer than a stray event, or the pointer leaves.
- A vertical wheel moves a horizontal view only where there is no vertical one around it, other than a disabled one or one whose content fits. Before, once the chat was at its end, the wheel slid the code under the pointer sideways, which a browser never does.
- A scroll view whose content fits (`nsh-fits`) hands its overscroll on, so the browser itself scrolls the view around it.

A person can notice three changes. Turning back in the middle of a scroll that was handed on moves the inner view, not the outer one. Code no longer slides sideways at the end of a chat. Ctrl + wheel and a touchpad's pinch zoom the page where no view takes them. They did nothing before.
