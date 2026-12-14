# File preview virtualizer

`use-file-preview-rendering` runs `useFileViewVirtualizer` from
`src/ported/components/views/useFileViewVirtualizer.ts` under `useHook`.
It passes the read-only native `Editor` to `setScroller` when ready and
passes `null` when that preview is destroyed. `virtualizer.current` exposes
the mounted editor for native viewport operations and scroll restoration.

The editor owns the viewport and draws its visible lines. There is no
separate virtualizer provider, nested code scroller, or Pierre lifecycle
to connect. Keep the editor in a bounded preview viewport. No React test
directly exercises this hook.
