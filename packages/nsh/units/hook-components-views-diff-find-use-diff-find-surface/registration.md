# useDiffFindSurface

Use this hook under `useHook` in the native consumers of `useDiffViewFind` (`diff-view`) and `useWalkthroughFind` (`walkthrough-view`). The surface supplies the find result, visibility, reveal operations, and a comparison scope key. Its viewers register their native `scrollToLine` and `setFindHighlights` methods with the existing argument types.

The native key router supplies focus ownership instead of a DOM root and its descendants. Route the configured Find shortcut to `claimFind` and Escape to `claimEscape`; only consume the key when the hook claims it. Supply the current focus classification and whether the event has already been handled or is composing. `focusNonce` increments when the bar should focus or select its query.

Find results and direct file jumps keep their request until the target viewer registers. There are no animation frames while the viewer is absent. Once it registers, frames retry the line for up to five seconds while it lays out. A new jump, scope change, hide, or disposal replaces or cancels the wait; closing Find also cancels a pending search jump.

The ported tests cover the original shortcut claims, focus nonce, highlight handoff and line arguments, delayed mounts, distinct location reveal, comparison and visibility cancellation, and Escape rules. The viewer probe replaces the DOM diff with a native test handle.
