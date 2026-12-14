# Keep the focused element in view

`src/ported/hooks/useKeepFocusedElementInView.ts` preserves the layout effect and its `[ref, enabled]` dependencies. The native view's `reveal` command applies nearest alignment on both axes after layout without animation.

`ViewRef` does not report which element has focus. Pass a stable ref object whose `current` is `{ view, isFocused }` while its view is mounted. Set the focus value from the button's `onFocus` and `onBlur` events; the callback reads that value when the effect runs, so changing focus alone does not trigger a scroll. Clear the ref on detach and run the hook under `useHook`.

The ported `turn-changed-file-pills` overflow button is the only consumer. It should enable the hook when the extra pills are collapsed. `ViewRef.reveal` walks native `Scroll` ancestors; a virtual `List` needs its own index-based scrolling policy. The React hook has no dedicated test.
