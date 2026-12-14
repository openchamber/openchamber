# Directory highlight alignment

`directory-explorer-dialog` runs `useHighlightAlignment` from
`src/ported/components/session/useHighlightAlignment.ts` under `useHook`.
The row ref map holds native `ViewRef` values. Their nearest-edge `reveal`
command replaces `scrollIntoView({ block: "nearest" })` without animation.
Only a changed highlight index scrolls. Mounting or replacing the rows
at the same index leaves the scroll position alone. If the picker uses
a virtualized list, its list owner must also handle unmounted rows.
No React test directly exercises this hook.
