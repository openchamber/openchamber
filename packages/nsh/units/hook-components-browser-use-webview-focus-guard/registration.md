# `useWebviewFocusGuard`

Use the port under `useHook` from `browser-pane`. Its host supplies the current window's focused target, focus changes and window blur events. Use stable target objects for the guest and host fields. `isAttached` guards focus restoration after a field unmounts. Supply stage bounds and visibility from layout and window events. A view clipped on either horizontal edge counts as hidden.

The hook returns the existing action wrapper and `HoldPageFocus` callback. The owner still supplies the guest focus mechanics and the action deadline. Direct DOM access and shadow-root traversal become the host's `activeTarget` lookup. `usePageDrawn` can use the exported `deepActiveElement` with the same host.

The existing native `browser-pane` does not attach an embedded guest. This hook needs the guest and native focus events before it can guard a rendered page.
