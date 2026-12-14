# Hunk action targets

`pierre-diff-viewer` should run this hook under `useHook`. Pass each native annotation marker, its vertical position, the column bounds (or the content grid bounds for wrapped split columns), and the preceding line bounds from native layout events. Use the same coordinate space for every measurement and pass the styled capsule height. Replace the snapshot on relayout and pass an empty snapshot when targets unmount.

Apply each returned offset to the matching native hunk action. Render only the targets that match the current `fileDiff` and anchor array. Row enter and leave events update the revealed hunk on either side. The original hook has no direct tests.
