# Root scroll lock

`app`, `electron-mini-chat-app`, and `vs-code-app` should use a non-scrolling native root `View`; nested scroll views keep their own offsets. NSH has no document and body scroll offsets. If a host exposes an explicit native root `Scroll`, use this hook under `useHook` and attach its returned handler to that root's `onScroll`, passing the root ref and event offset. The stable `readOffset` callback provides the initial offset on attachment.

The ported assertions cover resetting both axes, doing nothing at zero, identifying the root, and ignoring a nested timeline. The React assertions for document and body aliases reduce to one native root identity.
