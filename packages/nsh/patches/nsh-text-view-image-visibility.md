# core, base: Tell a TextView's app images when they come near the screen

An app that draws a `TextView`'s images itself (`renderImage`) often has work to do before one shows: a chat reply's images come from the app's server, behind a grant or a fetch. A long reply or a long conversation holds many of them, and the app wants to start that work for the ones near the screen only, as a browser's lazy images and an `IntersectionObserver` let a web app do. `renderImage` runs for every image of the document at once, and nothing tells the app where an image is.

The core already knows: content culling makes a scroll view's content as it comes within a viewport of what it shows (`core/cull.rs`), and makes everything at once where nothing culls it or culling is off. What it lacks is a way for a view to hear that it was made.

This adds:

- `EventKind::Made` (core): raised by the core when a view's native view is made (`ensure_created`), to the view's Rust listener, the way `onFocusIn` is raised; again if it is made after a far scroll gave it up. A listener added after the view was made hears it at once. It has no JS handler name (an internal event, listed in `INTERNAL_EVENTS`), and platforms do nothing with it.
- `onImageNear` on `TextView` (`TextViewEvent::ImageNear`, `{ key, src }`): the view around an image the app draws listens for `Made`, so the app hears when that image comes near the screen.
- `context.key` in `renderImage`'s context: which image of the document it is, the `key` `onImageNear` reports.

Nothing changes for an app that does not listen. An app that does can tell a patched engine from an older one by `context.key`, which an older engine does not give.

Before submitting, verify:

- In a long `Scroll` with images far below, `onImageNear` reports only the images within about a viewport of what shows, and the rest as the scroll reaches them, on macOS, Windows, Linux, iOS, Android and the web.
- An image inside a line of text (an attachment of its text block) is reported when its block is made, not only an image alone in a paragraph.
- With culling off (`set_content_culling(false)`, as `nsh test` runs) and in a view with no scroll view around it, every image is reported once, right after it is made.
- A view whose `Made` listener comes with an `Op::Listen` after it was made hears it once.
- `EventKind::ALL` still matches the platforms' event tables: `Made` is appended last, and no platform should need a change.
