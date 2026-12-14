# File preview scroll position

`use-file-preview-rendering` calls the hook under `useHook` and registers its native `PreviewScroller`. The adapter reads acknowledged offsets and the top visible line or block with its signed viewport offset. It returns the anchor's top in content coordinates, or `null` until that line or block is measured, and can pin a block while restoring it.

Call `restore` on layout, scroll acknowledgements, and post-render notifications, `remember` for settled scroll changes, and `cancelRestoration` before user input takes over. The caller keeps the runtime/file/mode/surface key, and passes `null` while loading an unrelated view. Pending restoration never replaces the stored position with a clamped offset. Delayed work checks that the same registration still owns the preview.
