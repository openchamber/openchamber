# useScrollToSection

`src/ported/components/views/git/useScrollToSection.ts` keeps `registerSectionRef`, `scrollTo`, and `cancel`, with a native view ref in place of the DOM node. It uses `ViewRef.reveal` to align the section to the top without animation. Native content layout and virtual-row measurements call `onLayoutChange`; native scroll intent, including wheel, pointer interaction, focus, and keyboard scroll, calls `onReaderInput`. Programmatic corrections are never reader input. Call `registerSectionRef(key, null)` on removal.

The hook preserves waiting for a row to mount, the newest requested section, one alignment per display frame, and the ten-second quiet and twenty-second maximum windows. It cleans up requests, frames, and timers on unmount. Native tests exercise the original section-scroll and lazy-row behavior using a real `Scroll` surface.

Consumers: `unified-review-scope-view` and the working changes focus hook used by `git-view`. No DOM observers or browser scroller listeners are needed.
