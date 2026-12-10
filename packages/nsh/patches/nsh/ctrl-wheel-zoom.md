# web: leave Ctrl + wheel to the browser where no view zooms or pinches

Patch: `ctrl-wheel-zoom.patch` (applies to nsh `main` at 368061d77 and to the 0.9.0 release; the bench applies the same change to the minified 0.9.0 runtime with `bench/web/patch-runtime.mjs`).

## PR text

**web: Ctrl + wheel zooms the page where no view takes it**

On the web, `Player.wheel` calls `preventDefault()` on every Ctrl + wheel event, then zooms a zoomable scroll view or pinches a view with `pinch` under the pointer. When neither is under the pointer, the event is swallowed: Ctrl + mouse wheel and a touchpad pinch no longer zoom the page anywhere over an app. Keyboard zoom (Cmd/Ctrl + `+`) still works, so it is only the pointer gesture that is lost, and it is the one people with low vision often use.

This keeps the event for the app only when it uses it: `wheelPinch` now returns whether a view took the pinch (as `wheelZoom` already does), and `wheel` prevents the default only then. Safari's gesture events already work this way (`gesturestart` handlers return whether they took it).

Tested in Chrome 150 and WebKit 26.5: over a `List` of text rows with no pinch handler, a dispatched Ctrl + wheel is no longer `defaultPrevented` (it was before). The zoom and pinch paths are unchanged: `wheelZoom` already returned whether it took the event, and `wheelPinch` now does the same.
